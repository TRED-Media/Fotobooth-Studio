import sys
from pathlib import Path

import uvicorn

from . import __version__
from .app import create_app
from .config import load_settings


def main() -> None:
    s = load_settings()
    kw: dict = {}
    if s.tls_cert and s.tls_key:
        if not (Path(s.tls_cert).is_file() and Path(s.tls_key).is_file()):
            print(f"[LỖI] Không thấy chứng chỉ TLS: {s.tls_cert} / {s.tls_key}. Chạy: python -m fotobooth.tools.make_cert", file=sys.stderr)
            sys.exit(2)
        kw = {"ssl_certfile": s.tls_cert, "ssl_keyfile": s.tls_key}
    app = create_app(s)
    scheme = "https" if kw else "http"
    lan = app.state.ctx.base_url()
    print("=" * 64, flush=True)
    print(f" Fotobooth Studio Bridge v{__version__} · {s.booth_name}", flush=True)
    print(f"  Trên máy này : {scheme}://{'localhost' if kw else '127.0.0.1'}:{s.port}", flush=True)
    print(f"  iPad/iPhone/laptop trong LAN mở: {lan}", flush=True)
    print(f"  Thư mục dữ liệu: {s.data_dir}", flush=True)
    print(f"  Camera: {s.camera_driver} · Máy in: {s.printer_driver} · Chỉ LAN: {s.lan_only}", flush=True)
    print(" Đóng cửa sổ này để dừng Bridge.", flush=True)
    print("=" * 64, flush=True)
    uvicorn.run(app, host=s.host, port=s.port, log_level="info", **kw)


if __name__ == "__main__":
    if "--make-cert" in sys.argv:  # dùng trong bản cài (không có Python): FotoboothBridge.exe --make-cert [--out DIR]
        sys.argv.remove("--make-cert")
        from .tools.make_cert import main as make_cert
        make_cert()
    else:
        main()
