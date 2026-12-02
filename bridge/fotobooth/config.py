"""Cấu hình bridge. Đọc từ biến môi trường FB_* hoặc file data/settings.json."""
from __future__ import annotations

import json
import os
import secrets
from dataclasses import asdict, dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # bridge/


@dataclass
class Settings:
    data_dir: Path = field(default_factory=lambda: ROOT / "data")
    host: str = "0.0.0.0"
    port: int = 8080
    # simulator | canon | sony
    camera_driver: str = "simulator"
    canon_sdk_dir: str = ""          # thư mục chứa EDSDK.dll (x64)
    canon_model_hint: str = ""       # vd "R50", "R100", "R6 Mark II"
    sony_helper_path: str = ""       # đường dẫn fb_sony_helper.exe
    # simulator | windows
    printer_driver: str = "simulator"
    booth_name: str = "Booth 01"
    session_idle_timeout_s: int = 180
    token_ttl_hours: int = 24
    sim_print_seconds: float = 2.0
    print_worker: bool = True       # tắt trong test để chạy hàng đợi đồng bộ
    web_dist: Path = field(default_factory=lambda: ROOT.parent / "web" / "dist")
    public_base_url: str = ""        # vd http://192.168.1.20:8080 (QR); trống = tự dò IP LAN

    @property
    def db_path(self) -> Path:
        return self.data_dir / "fotobooth.db"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"


def load_settings(overrides: dict | None = None) -> Settings:
    s = Settings()
    data_dir = Path(os.environ.get("FB_DATA_DIR", s.data_dir))
    s.data_dir = data_dir
    f = data_dir / "settings.json"
    vals: dict = {}
    if f.exists():
        vals.update(json.loads(f.read_text(encoding="utf-8")))
    for k in asdict(Settings()).keys():
        env = os.environ.get("FB_" + k.upper())
        if env is not None:
            vals[k] = env
    vals.update(overrides or {})
    for k, v in vals.items():
        if not hasattr(s, k):
            continue
        cur = getattr(s, k)
        if isinstance(cur, Path):
            v = Path(v)
        elif isinstance(cur, bool):
            v = str(v).lower() in ("1", "true", "yes")
        elif isinstance(cur, int):
            v = int(v)
        elif isinstance(cur, float):
            v = float(v)
        setattr(s, k, v)
    s.data_dir.mkdir(parents=True, exist_ok=True)
    s.media_dir.mkdir(parents=True, exist_ok=True)
    return s


def ensure_operator_pin(settings: Settings) -> tuple[str, bool]:
    """PIN vận hành lưu dạng hash trong DB; lần đầu tạo PIN ngẫu nhiên 6 số và ghi ra file cho chủ máy.
    Trả về (pin_plain_or_empty, created)."""
    pin = os.environ.get("FB_OPERATOR_PIN", "")
    if pin:
        return pin, False
    return f"{secrets.randbelow(10**6):06d}", True
