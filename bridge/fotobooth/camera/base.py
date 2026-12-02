"""Giao diện chung cho mọi máy ảnh (Canon EDSDK, Sony CrSDK, Simulator).

Nguyên tắc: ảnh trả về từ `capture()` phải là FILE GỐC do máy ảnh tạo ra, không phải khung live view.
Adapter nào không lấy được file gốc phải raise lỗi, không được âm thầm thay bằng live view.
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field


@dataclass
class CameraStatus:
    driver: str
    connected: bool
    model: str = ""
    simulated: bool = False
    battery: int | None = None          # %, None nếu SDK không đọc được
    shots_available: int | None = None
    liveview: bool = False
    error: str = ""
    hardware_verified: bool = False

    def to_dict(self) -> dict:
        return dict(self.__dict__)


@dataclass
class Capabilities:
    liveview: bool = True
    capture_still: bool = True
    autofocus: bool = True
    movie: bool = False
    props: dict = field(default_factory=dict)   # tên -> danh sách giá trị hợp lệ

    def to_dict(self) -> dict:
        return dict(self.__dict__)


@dataclass
class CaptureResult:
    data: bytes
    ext: str                 # ".jpg" / ".cr3" / ".arw"
    mime: str
    source: str              # "canon-edsdk" | "sony-crsdk" | "simulator"
    camera_filename: str = ""


class CameraAdapter(ABC):
    driver = "base"
    simulated = False

    @abstractmethod
    def connect(self) -> str: ...

    @abstractmethod
    def disconnect(self) -> None: ...

    @abstractmethod
    def status(self) -> CameraStatus: ...

    def capabilities(self) -> Capabilities:
        return Capabilities()

    @abstractmethod
    def liveview_jpeg(self) -> bytes | None: ...

    @abstractmethod
    def capture(self, timeout: float = 20.0) -> CaptureResult: ...

    def set_property(self, name: str, value) -> None:
        from ..errors import CameraError
        raise CameraError("CAMERA_PROP_UNSUPPORTED", f"Máy ảnh không hỗ trợ chỉnh {name}", status=400)
