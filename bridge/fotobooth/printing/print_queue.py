"""Hàng đợi in bền vững (SQLite). Quy tắc an toàn:
- Mỗi job có idempotency_key duy nhất → bấm nhiều lần không in trùng.
- Lỗi CHẮC CHẮN chưa in → 'error' (cho phép thử lại có kiểm soát). Lỗi KHÔNG RÕ → 'unknown' (cần nhân viên xác nhận).
- Sau khi restart: job đang 'spooling' sẽ thành 'unknown', không tự gửi lại.
- 'sent' = đã gửi cho Windows/driver; chỉ 'done' khi driver xác minh được in xong.
"""
from __future__ import annotations

import threading
import time

from ..db import Database, new_id, now
from ..errors import AppError, not_found
from ..storage import MediaStore
from .drivers import PrintError, PrinterDriver

ACTIVE = ("waiting", "rendering", "queued", "spooling")


class PrintQueue:
    def __init__(self, db: Database, store: MediaStore, driver: PrinterDriver, printer_name_fn, paper_fn):
        self.db, self.store, self.driver = db, store, driver
        self.printer_name_fn, self.paper_fn = printer_name_fn, paper_fn
        self.paused = False
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True, name="print-queue")
        self.recover()

    def recover(self) -> None:
        """Sau crash/restart: job đang spooling không rõ kết quả → unknown (không in lại tự động)."""
        self.db.execute("UPDATE print_jobs SET status='unknown', error=?, updated_at=? WHERE status='spooling'",
                        ("Hệ thống khởi động lại khi đang gửi lệnh in — cần kiểm tra bản in", now()))
        self.db.execute("UPDATE print_jobs SET status='queued', updated_at=? WHERE status='rendering'", (now(),))

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop.set()
        self._wake.set()

    def enqueue(self, *, session_id, event_id, asset_id, copies, idempotency_key, is_test=False) -> dict:
        existing = self.db.one("SELECT * FROM print_jobs WHERE idempotency_key=?", (idempotency_key,))
        if existing:
            return self.get(existing["id"])
        jid = new_id("pj")
        t = now()
        self.db.execute(
            "INSERT INTO print_jobs(id,session_id,event_id,asset_id,printer_name,copies,status,idempotency_key,"
            "is_test,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (jid, session_id, event_id, asset_id, self.printer_name_fn(), copies, "queued", idempotency_key,
             int(is_test), t, t))
        self._wake.set()
        return self.get(jid)

    def get(self, jid: str) -> dict:
        r = self.db.one("SELECT * FROM print_jobs WHERE id=?", (jid,))
        if not r:
            raise not_found("lệnh in")
        return self._row(r)

    @staticmethod
    def _row(r) -> dict:
        return {k: r[k] for k in r.keys()}

    def list(self, limit=100) -> list[dict]:
        return [self._row(r) for r in self.db.all("SELECT * FROM print_jobs ORDER BY created_at DESC LIMIT ?", (limit,))]

    def counts(self) -> dict:
        out = {}
        for r in self.db.all("SELECT status, COUNT(*) c FROM print_jobs GROUP BY status"):
            out[r["status"]] = r["c"]
        return out

    def cancel(self, jid: str) -> dict:
        j = self.get(jid)
        if j["status"] not in ("queued", "waiting", "error", "unknown"):
            raise AppError("PRINT_NOT_CANCELLABLE", "Không thể huỷ lệnh in ở trạng thái này", status=409)
        self.db.execute("UPDATE print_jobs SET status='cancelled', updated_at=? WHERE id=?", (now(), jid))
        return self.get(jid)

    def retry(self, jid: str, confirmed_by_staff: bool) -> dict:
        """Thử lại lệnh lỗi. Với 'unknown' phải có xác nhận của nhân viên (đã kiểm tra bản in) vì có thể in trùng."""
        j = self.get(jid)
        if j["status"] == "unknown" and not confirmed_by_staff:
            raise AppError("PRINT_NEEDS_CONFIRM", "Chưa rõ bản in đã ra hay chưa",
                           "Kiểm tra khay ra giấy rồi xác nhận in lại", status=409)
        if j["status"] not in ("error", "unknown"):
            raise AppError("PRINT_NOT_RETRYABLE", "Chỉ in lại được lệnh lỗi hoặc chưa rõ kết quả", status=409)
        self.db.execute("UPDATE print_jobs SET status='queued', error=NULL, updated_at=? WHERE id=?", (now(), jid))
        self._wake.set()
        return self.get(jid)

    def mark_resolved(self, jid: str, printed: bool) -> dict:
        """Nhân viên xác nhận job 'chưa rõ': đã in (→ done) hay chưa in (→ cancelled)."""
        j = self.get(jid)
        if j["status"] != "unknown":
            raise AppError("PRINT_NOT_UNKNOWN", "Lệnh in không ở trạng thái chưa rõ", status=409)
        self.db.execute("UPDATE print_jobs SET status=?, updated_at=? WHERE id=?",
                        ("done" if printed else "cancelled", now(), jid))
        return self.get(jid)

    def pause(self, on: bool):
        self.paused = on
        if not on:
            self._wake.set()

    # --- worker ---
    def _loop(self):
        while not self._stop.is_set():
            self._wake.wait(0.5)
            self._wake.clear()
            try:
                self._track_sent()
                if not self.paused:
                    self._process_one()
            except Exception:  # noqa: BLE001 — worker không được chết
                time.sleep(1)

    def _track_sent(self):
        for r in self.db.all("SELECT * FROM print_jobs WHERE status='sent' AND spooler_job_id IS NOT NULL"):
            st = self.driver.job_state(r["printer_name"], r["spooler_job_id"])
            if st == "done":
                self.db.execute("UPDATE print_jobs SET status='done', updated_at=? WHERE id=?", (now(), r["id"]))
            elif st == "error":
                self.db.execute("UPDATE print_jobs SET status='unknown', error=?, updated_at=? WHERE id=?",
                                ("Máy in báo lỗi sau khi nhận lệnh", now(), r["id"]))

    def process_pending(self):
        """Dùng cho test: chạy đồng bộ một vòng."""
        self._track_sent()
        while self._process_one():
            pass

    def _process_one(self) -> bool:
        r = self.db.one("SELECT * FROM print_jobs WHERE status='queued' ORDER BY created_at LIMIT 1")
        if not r:
            return False
        jid = r["id"]
        a = self.db.one("SELECT * FROM assets WHERE id=?", (r["asset_id"],))
        if not a:
            self.db.execute("UPDATE print_jobs SET status='error', error='Mất file ảnh in', updated_at=? WHERE id=?",
                            (now(), jid))
            return True
        w_in, h_in = self.paper_fn(r["event_id"])
        self.db.execute("UPDATE print_jobs SET status='spooling', attempts=attempts+1, updated_at=? WHERE id=?",
                        (now(), jid))
        try:
            sid = self.driver.submit(r["printer_name"], str(self.store.resolve(a["rel_path"])), r["copies"], w_in, h_in)
        except PrintError as e:
            self.db.execute("UPDATE print_jobs SET status=?, error=?, updated_at=? WHERE id=?",
                            ("error" if e.definite else "unknown", e.message + (f" — {e.hint}" if e.hint else ""),
                             now(), jid))
            return True
        # đã gửi cho Windows/driver. 'done' chỉ khi xác minh được; mặc định 'sent'
        self.db.execute("UPDATE print_jobs SET status='sent', spooler_job_id=?, updated_at=? WHERE id=?",
                        (sid, now(), jid))
        if self.driver.job_state(r["printer_name"], sid) == "done":
            self.db.execute("UPDATE print_jobs SET status='done', updated_at=? WHERE id=?", (now(), jid))
        return True
