"""Máy ảnh mô phỏng — luôn gắn nhãn "CHẾ ĐỘ MÔ PHỎNG" trên khung hình và trong trạng thái."""
from __future__ import annotations

import io
import math
import threading
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from .base import CameraAdapter, CameraStatus, Capabilities, CaptureResult
from ..errors import CameraError

FONT = Path(__file__).resolve().parent.parent / "assets" / "fonts" / "BeVietnamPro-700.ttf"


def _font(size: int):
    return ImageFont.truetype(str(FONT), size)


def _scene(w: int, h: int, t: float, label: str) -> Image.Image:
    """Cảnh tổng hợp: nền chuyển màu, 'người' dạng hình học di chuyển nhẹ, nhãn mô phỏng."""
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(0, h, 4):
        k = y / h
        c = (int(40 + 60 * k), int(44 + 30 * k), int(70 + 50 * (1 - k)))
        d.rectangle([0, y, w, y + 4], fill=c)
    cx = w / 2 + math.sin(t * 0.8) * w * 0.08
    for i, dx in enumerate((-0.18, 0.0, 0.18)):
        x = cx + dx * w
        r = h * 0.11
        tone = [(224, 180, 150), (196, 150, 120), (150, 105, 80)][i]
        d.ellipse([x - r, h * 0.30 - r, x + r, h * 0.30 + r], fill=tone)
        d.rounded_rectangle([x - r * 1.5, h * 0.42, x + r * 1.5, h * 0.95], radius=int(r * 0.6),
                            fill=[(230, 90, 90), (80, 140, 220), (240, 200, 80)][i])
    fs = max(14, w // 28)
    d.rectangle([0, 0, w, fs * 2], fill=(0, 0, 0))
    d.text((fs // 2, fs // 2), label, font=_font(fs), fill=(255, 200, 0))
    return img


class SimulatorCamera(CameraAdapter):
    driver = "simulator"
    simulated = True

    def __init__(self, capture_size=(3000, 2000), fail_next: int = 0):
        self._connected = False
        self._lock = threading.Lock()
        self.capture_size = capture_size
        self.fail_next = fail_next     # dùng trong test: số lần chụp kế tiếp sẽ lỗi
        self.capture_delay = 0.15
        self._shots = 0

    def connect(self) -> str:
        self._connected = True
        return "Máy ảnh mô phỏng"

    def disconnect(self) -> None:
        self._connected = False

    def status(self) -> CameraStatus:
        return CameraStatus(driver=self.driver, connected=self._connected, model="Máy ảnh mô phỏng",
                            simulated=True, battery=100, shots_available=9999, liveview=self._connected)

    def capabilities(self) -> Capabilities:
        return Capabilities(liveview=True, capture_still=True, autofocus=False, movie=False,
                            props={"iso": ["Auto", 100, 200, 400, 800], "aperture": [2.8, 4.0, 5.6, 8.0]})

    def liveview_jpeg(self) -> bytes | None:
        if not self._connected:
            return None
        img = _scene(960, 640, time.time(), "CHẾ ĐỘ MÔ PHỎNG · Xem trực tiếp")
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=70)
        return buf.getvalue()

    def capture(self, timeout: float = 20.0) -> CaptureResult:
        with self._lock:
            if not self._connected:
                raise CameraError("CAMERA_DISCONNECTED", "Máy ảnh đã mất kết nối",
                                  "Kiểm tra cáp USB và bật lại máy ảnh")
            if self.fail_next > 0:
                self.fail_next -= 1
                raise CameraError("CAMERA_AF_FAILED", "Máy ảnh không lấy nét được",
                                  "Đứng gần hơn hoặc tăng ánh sáng rồi chụp lại", retryable=True)
            time.sleep(self.capture_delay)
            self._shots += 1
            w, h = self.capture_size
            img = _scene(w, h, time.time(), f"CHẾ ĐỘ MÔ PHỎNG · Ảnh #{self._shots}")
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=92)
            return CaptureResult(buf.getvalue(), ".jpg", "image/jpeg", "simulator", f"SIM_{self._shots:05d}.JPG")
