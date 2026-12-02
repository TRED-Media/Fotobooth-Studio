"""Cấu hình bridge. Đọc từ biến môi trường FB_* hoặc file data/settings.json."""
from __future__ import annotations

import json
import os
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

FROZEN = bool(getattr(sys, "frozen", False))  # chạy từ bản đóng gói PyInstaller
ROOT = Path(getattr(sys, "_MEIPASS", "")) if FROZEN else Path(__file__).resolve().parent.parent  # bridge/ hoặc thư mục giải nén
APP_DIR = Path(sys.executable).resolve().parent if FROZEN else ROOT  # nơi đặt .env / chứng chỉ cạnh chương trình


def default_data_dir() -> Path:
    if FROZEN:  # bản cài: dữ liệu nằm ngoài thư mục cài đặt để nâng cấp không mất ảnh
        base = os.environ.get("LOCALAPPDATA") or str(Path.home())
        return Path(base) / "FotoboothStudio" / "data"
    return ROOT / "data"


def load_dotenv(*files: Path) -> list[Path]:
    """Đọc file .env (KEY=VALUE, # chú thích). Biến môi trường đã có thì giữ nguyên (ưu tiên hơn file)."""
    loaded = []
    for f in files:
        if not f.is_file():
            continue
        for line in f.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k.startswith("FB_") and k not in os.environ:
                os.environ[k] = v
        loaded.append(f)
    return loaded


@dataclass
class Settings:
    data_dir: Path = field(default_factory=default_data_dir)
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
    web_dist: Path = field(default_factory=lambda: ROOT / "web_dist" if FROZEN else ROOT.parent / "web" / "dist")
    public_base_url: str = ""        # vd http://192.168.1.20:8080 (QR); trống = tự dò IP LAN
    # --- mạng / bảo mật ---
    lan_only: bool = True            # chỉ nhận kết nối từ IP riêng (LAN/loopback); đặt 0 chỉ khi có VPN/reverse proxy tin cậy
    cors_origins: str = "https://fotobooth-lac.vercel.app,http://localhost:5173,http://127.0.0.1:5173"
    # Origin được phép gọi API từ trình duyệt (phân tách bằng dấu phẩy; hỗ trợ https://*.vercel.app). Cùng nguồn luôn được phép.
    tls_cert: str = ""               # đường dẫn server.crt (PEM) → bật HTTPS/WSS
    tls_key: str = ""                # đường dẫn server.key (PEM)

    @property
    def db_path(self) -> Path:
        return self.data_dir / "fotobooth.db"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"


def load_settings(overrides: dict | None = None) -> Settings:
    if overrides is None:  # chạy thật (không phải test): nạp .env cạnh chương trình
        load_dotenv(Path(os.environ["FB_ENV_FILE"]) if os.environ.get("FB_ENV_FILE") else APP_DIR / ".env")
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
