"""Quản lý máy ảnh: chọn adapter, tự kết nối lại, khoá lệnh, quyền điều khiển (lease) theo phiên chụp."""
from __future__ import annotations

import threading
import time

from .base import CameraAdapter, CameraStatus
from ..errors import CameraError


def build_adapter(settings) -> CameraAdapter:
    drv = settings.camera_driver
    if drv == "canon":
        from .canon import CanonCamera
        return CanonCamera(settings.canon_sdk_dir, settings.canon_model_hint)
    if drv == "sony":
        from .sony import SonyCamera
        return SonyCamera(settings.sony_helper_path)
    from .simulator import SimulatorCamera
    return SimulatorCamera()


class CameraManager:
    def __init__(self, adapter: CameraAdapter | None, init_error: CameraError | None = None):
        self.adapter = adapter
        self.init_error = init_error
        self._cmd_lock = threading.Lock()
        self._lease_lock = threading.Lock()
        self.lease_holder: str | None = None
        self.lease_expires = 0.0
        self._stop = threading.Event()
        self._last_lv = (0.0, None)
        self._lv_lock = threading.Lock()
        self.last_error = ""

    # ---- kết nối ----
    def connect(self) -> str:
        if not self.adapter:
            raise self.init_error or CameraError("CAMERA_NONE", "Chưa cấu hình máy ảnh")
        with self._cmd_lock:
            model = self.adapter.connect()
            self.last_error = ""
            return model

    def disconnect(self) -> None:
        if self.adapter:
            with self._cmd_lock:
                self.adapter.disconnect()

    def status(self) -> dict:
        if not self.adapter:
            e = self.init_error
            return CameraStatus(driver="none", connected=False,
                                error=e.message if e else "Chưa cấu hình máy ảnh").to_dict() | {
                "error_code": e.code if e else "CAMERA_NONE", "hint": e.hint if e else ""}
        st = self.adapter.status().to_dict()
        st["error"] = st.get("error") or self.last_error
        st["lease"] = self.lease_holder
        return st

    def start_watchdog(self, interval: float = 3.0) -> None:
        """Tự kết nối lại khi rút/cắm lại USB, không cần khởi động lại app."""
        def loop():
            while not self._stop.wait(interval):
                if not self.adapter:
                    continue
                try:
                    if not self.adapter.status().connected:
                        self.connect()
                except CameraError as e:
                    self.last_error = e.message
                except Exception as e:  # noqa: BLE001
                    self.last_error = str(e)
        threading.Thread(target=loop, daemon=True, name="camera-watchdog").start()

    def stop(self) -> None:
        self._stop.set()

    # ---- lease: một phiên điều khiển máy ảnh tại một thời điểm ----
    def acquire(self, holder: str, ttl: float = 300) -> None:
        with self._lease_lock:
            now = time.time()
            if self.lease_holder and self.lease_holder != holder and now < self.lease_expires:
                raise CameraError("CAMERA_LEASED", "Máy ảnh đang được phiên khác sử dụng",
                                  "Hoàn tất hoặc huỷ phiên đang chạy trước", status=409)
            self.lease_holder, self.lease_expires = holder, now + ttl

    def renew(self, holder: str, ttl: float = 300) -> None:
        with self._lease_lock:
            if self.lease_holder == holder:
                self.lease_expires = time.time() + ttl

    def release(self, holder: str) -> None:
        with self._lease_lock:
            if self.lease_holder == holder:
                self.lease_holder, self.lease_expires = None, 0.0

    def check_lease(self, holder: str) -> None:
        with self._lease_lock:
            if self.lease_holder != holder or time.time() > self.lease_expires:
                raise CameraError("CAMERA_LEASE_LOST", "Phiên chụp đã hết quyền điều khiển máy ảnh",
                                  "Bắt đầu lại phiên chụp", status=409)

    # ---- lệnh ----
    def capture(self, timeout: float = 20.0):
        if not self.adapter:
            raise self.init_error or CameraError("CAMERA_NONE", "Chưa cấu hình máy ảnh")
        with self._cmd_lock:
            return self.adapter.capture(timeout)

    def liveview(self, max_age: float = 0.03) -> bytes | None:
        """Gộp yêu cầu live view từ nhiều client: tối đa ~30 lần lấy/giây từ máy ảnh."""
        if not self.adapter:
            return None
        with self._lv_lock:
            t, frame = self._last_lv
            if time.time() - t < max_age and frame:
                return frame
            if not self._cmd_lock.acquire(timeout=0.5):
                return frame   # đang chụp: trả khung cũ
            try:
                frame = self.adapter.liveview_jpeg()
            finally:
                self._cmd_lock.release()
            if frame:
                self._last_lv = (time.time(), frame)
            return frame
