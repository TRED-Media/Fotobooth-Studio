"""Điểm vào cho PyInstaller (FotoboothBridge.exe)."""
import multiprocessing
import sys

from fotobooth.__main__ import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    if "--make-cert" in sys.argv:
        sys.argv.remove("--make-cert")
        from fotobooth.tools.make_cert import main as make_cert
        make_cert()
    else:
        main()
