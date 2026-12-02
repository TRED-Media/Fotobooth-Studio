# PyInstaller: pyinstaller packaging/fotobooth_bridge.spec  (chạy từ thư mục gốc repo, sau khi `npm run build` trong web/)
# Không đóng gói SDK Canon/Sony (giấy phép): đặt EDSDK / fb_sony_helper.exe riêng và chỉ trong .env.
from pathlib import Path

ROOT = Path(SPECPATH).resolve().parent
web_dist = ROOT / "web" / "dist"
assert (web_dist / "index.html").exists(), "Chưa build web: cd web && npm ci && npm run build"

a = Analysis(
    [str(ROOT / "packaging" / "run_bridge.py")],
    pathex=[str(ROOT / "bridge")],
    datas=[(str(web_dist), "web_dist"), (str(ROOT / "bridge" / "fotobooth" / "assets"), "fotobooth/assets")],
    hiddenimports=[
        "uvicorn.logging", "uvicorn.loops.auto", "uvicorn.loops.asyncio", "uvicorn.protocols.http.auto",
        "uvicorn.protocols.http.h11_impl", "uvicorn.protocols.websockets.auto", "uvicorn.protocols.websockets.websockets_impl",
        "uvicorn.lifespan.on", "websockets", "websockets.legacy", "websockets.legacy.server",
        "fotobooth.tools.make_cert",
    ],
    excludes=["tkinter", "pytest"],
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="FotoboothBridge", console=True, icon=None)
coll = COLLECT(exe, a.binaries, a.datas, name="FotoboothBridge")
