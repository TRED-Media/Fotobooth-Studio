"""Sony Camera Remote SDK adapter.

CrSDK là thư viện C++ (Cr_Core.dll) nên không gọi trực tiếp từ Python được. Bridge chạy tiến trình phụ
`fb_sony_helper.exe` (mã nguồn: native/sony_helper, build bằng CMake + Visual Studio 2022) và trao đổi
qua stdin/stdout, mỗi dòng một lệnh / một phản hồi JSON:
  list | connect <index> | lv | shoot <thư mục> | status | disconnect | quit
Trạng thái: Implemented — Pending Build & Hardware Verification.
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path

from .base import CameraAdapter, CameraStatus, Capabilities, CaptureResult
from ..errors import CameraError


class SonyCamera(CameraAdapter):
    driver = "sony"

    def __init__(self, helper_path: str, argv_prefix: list[str] | None = None):
        if not argv_prefix and not (helper_path and os.path.isfile(helper_path)):
            raise CameraError("SONY_HELPER_MISSING", "Chưa có chương trình điều khiển Sony (fb_sony_helper.exe)",
                              "Build native/sony_helper theo DEPLOYMENT.md rồi khai báo sony_helper_path")
        self.argv = (argv_prefix or []) + [helper_path]
        self._lock = threading.Lock()
        self._proc: subprocess.Popen | None = None
        self.model, self.error, self._connected = "", "", False
        self.dl_dir = Path(tempfile.gettempdir()) / "fotobooth_sony"
        self.dl_dir.mkdir(parents=True, exist_ok=True)

    def _ensure(self):
        if self._proc and self._proc.poll() is None:
            return
        cwd = os.path.dirname(self.argv[-1]) or None
        self._proc = subprocess.Popen(self.argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL, cwd=cwd, text=True, encoding="utf-8", bufsize=1)
        ready = self._read(10)
        if not ready.get("ok"):
            raise CameraError("SONY_SDK_INIT", "Khởi động Sony SDK thất bại", ready.get("error", ""))

    def _read(self, timeout: float) -> dict:
        box: list = []
        t = threading.Thread(target=lambda: box.append(self._proc.stdout.readline()), daemon=True)
        t.start()
        t.join(timeout)
        if not box:
            self._kill()
            raise CameraError("SONY_TIMEOUT", "Máy ảnh Sony không phản hồi", "Tắt/bật lại máy ảnh, kiểm tra cáp USB")
        line = box[0].strip()
        if not line:
            self._kill()
            raise CameraError("SONY_HELPER_EXITED", "Chương trình điều khiển Sony đã dừng")
        try:
            return json.loads(line)
        except json.JSONDecodeError:
            return {"ok": False, "error": line[:200]}

    def _kill(self):
        if self._proc:
            try:
                self._proc.kill()
            except OSError:
                pass
        self._proc, self._connected = None, False

    def _cmd(self, line: str, timeout: float = 10) -> dict:
        with self._lock:
            self._ensure()
            self._proc.stdin.write(line + "\n")
            self._proc.stdin.flush()
            return self._read(timeout)

    def connect(self) -> str:
        r = self._cmd("list", 15)
        if not r.get("ok") or not r.get("cameras"):
            raise CameraError("CAMERA_NOT_FOUND", "Không tìm thấy máy ảnh Sony",
                              "Bật máy, chọn kết nối USB 'PC Remote' trên máy ảnh rồi thử lại")
        r = self._cmd("connect 0", 20)
        if not r.get("ok"):
            raise CameraError("CAMERA_OPEN_FAILED", "Kết nối máy ảnh Sony thất bại", r.get("error", ""))
        self.model, self._connected = r.get("model", "Sony"), True
        return self.model

    def disconnect(self) -> None:
        try:
            self._cmd("disconnect", 5)
            self._cmd("quit", 3)
        except CameraError:
            pass
        self._kill()

    def status(self) -> CameraStatus:
        bat = None
        if self._connected:
            try:
                r = self._cmd("status", 5)
                self._connected = bool(r.get("connected"))
                bat = r.get("battery")
            except CameraError as e:
                self.error = e.message
        return CameraStatus(driver=self.driver, connected=self._connected, model=self.model, battery=bat,
                            liveview=self._connected, error=self.error)

    def capabilities(self) -> Capabilities:
        return Capabilities(liveview=self._connected, capture_still=self._connected, autofocus=True)

    def liveview_jpeg(self) -> bytes | None:
        if not self._connected:
            return None
        try:
            r = self._cmd("lv", 3)
        except CameraError:
            return None
        return base64.b64decode(r["jpeg_b64"]) if r.get("ok") and r.get("jpeg_b64") else None

    def capture(self, timeout: float = 20.0) -> CaptureResult:
        if not self._connected:
            raise CameraError("CAMERA_DISCONNECTED", "Máy ảnh đã mất kết nối", "Kiểm tra cáp USB và bật lại máy ảnh")
        r = self._cmd(f"shoot {self.dl_dir}", timeout + 5)
        if not r.get("ok"):
            code = r.get("code", "CAMERA_CAPTURE_FAILED")
            msg = {"AF": "Máy ảnh không lấy nét được", "TRANSFER_TIMEOUT": "Chưa nhận được file ảnh từ máy ảnh"}
            raise CameraError(f"SONY_{code}", msg.get(code, "Chụp ảnh thất bại"), r.get("error", ""),
                              retryable=code == "AF")
        files = r.get("files", [])
        jpg = next((f for f in files if f.lower().endswith((".jpg", ".jpeg"))), None)
        if not jpg:
            raise CameraError("CAMERA_NO_JPEG", "Máy ảnh chỉ gửi file RAW", "Đặt định dạng ảnh JPEG hoặc RAW+JPEG")
        p = Path(jpg)
        data = p.read_bytes()
        for f in files:   # file tạm của helper; bản gốc được bridge lưu lại atomic
            try:
                Path(f).unlink()
            except OSError:
                pass
        return CaptureResult(data, ".jpg", "image/jpeg", "sony-crsdk", p.name)
