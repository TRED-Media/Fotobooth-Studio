"""Lưu file media an toàn: ghi atomic (file tạm + fsync + rename), chặn path traversal."""
from __future__ import annotations

import hashlib
import os
import tempfile
from pathlib import Path


class MediaStore:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def resolve(self, rel: str) -> Path:
        p = (self.root / rel).resolve()
        if p != self.root and self.root not in p.parents:
            raise ValueError("Đường dẫn không hợp lệ")
        return p

    def write_atomic(self, rel: str, data: bytes) -> tuple[Path, str]:
        dst = self.resolve(rel)
        dst.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".tmp_", dir=str(dst.parent))
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, dst)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
        return dst, hashlib.sha256(data).hexdigest()

    def free_bytes(self) -> int:
        import shutil
        return shutil.disk_usage(self.root).free

    def cleanup_temp(self) -> int:
        """Xoá file tạm sót lại sau crash (không bao giờ đụng file media đã hoàn tất)."""
        n = 0
        for p in self.root.rglob(".tmp_*"):
            try:
                p.unlink()
                n += 1
            except OSError:
                pass
        return n
