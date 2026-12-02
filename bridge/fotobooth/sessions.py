"""Session: chụp → lưu ảnh gốc atomic → ghép khung → in/QR. Chống chụp trùng, khôi phục sau crash."""
from __future__ import annotations

import json
import secrets
import threading
import time
from datetime import datetime

from . import imaging
from .camera.manager import CameraManager
from .db import Database, new_id, now
from .errors import AppError, CameraError, not_found
from .events import EventService
from .printing.print_queue import PrintQueue
from .storage import MediaStore

# Máy trạng thái hợp lệ (phía server là nguồn sự thật)
TRANSITIONS = {
    "capturing": {"reviewing", "cancelled", "error"},
    "reviewing": {"capturing", "ready", "cancelled", "error"},
    "ready": {"reviewing", "completed", "cancelled"},
    "completed": set(), "cancelled": set(), "error": {"cancelled"},
}


class SessionService:
    def __init__(self, db: Database, store: MediaStore, events: EventService, cam: CameraManager, pq: PrintQueue):
        self.db, self.store, self.events, self.cam, self.pq = db, store, events, cam, pq
        self.base_url_fn = lambda: ""
        self._locks: dict[str, threading.Lock] = {}
        self._glock = threading.Lock()
        self.recover()

    def _lock(self, sid: str) -> threading.Lock:
        with self._glock:
            return self._locks.setdefault(sid, threading.Lock())

    def recover(self) -> int:
        """Sau crash: session dở dang chuyển 'error' có thể khôi phục; capture 'pending' chuyển 'failed'.
        Ảnh gốc đã ghi xong vẫn nguyên."""
        self.store.cleanup_temp()
        n = self.db.execute("UPDATE captures SET status='failed', error='Bị gián đoạn khi hệ thống khởi động lại',"
                            " updated_at=? WHERE status='pending'", (now(),)).rowcount
        self.db.execute("UPDATE sessions SET status='error', error='Phiên bị gián đoạn — có thể xem lại ảnh đã chụp',"
                        " updated_at=? WHERE status IN ('capturing')", (now(),))
        return n

    # ---- helpers ----
    def _get(self, sid: str):
        r = self.db.one("SELECT * FROM sessions WHERE id=?", (sid,))
        if not r:
            raise not_found("phiên chụp")
        return r

    def _set_status(self, sid: str, status: str, error: str | None = None):
        cur = self._get(sid)["status"]
        if status != cur and status not in TRANSITIONS.get(cur, set()):
            raise AppError("BAD_STATE", f"Không thể chuyển từ '{cur}' sang '{status}'", status=409)
        self.db.execute("UPDATE sessions SET status=?, error=?, updated_at=?, completed_at=? WHERE id=?",
                        (status, error, now(), now() if status in ("completed", "cancelled") else None, sid))
        if status in ("completed", "cancelled", "error"):
            self.cam.release(sid)

    def view(self, sid: str) -> dict:
        s = self._get(sid)
        caps = self.db.all("SELECT * FROM captures WHERE session_id=? AND status IN ('pending','done','failed') "
                           "ORDER BY shot_index", (sid,))
        cfg = json.loads(s["config_json"])
        out = {"id": s["id"], "event_id": s["event_id"], "status": s["status"], "is_test": bool(s["is_test"]),
               "config": cfg, "error": s["error"], "gallery_token": s["gallery_token"], "gallery_url": f"{self.base_url_fn()}/g/{s['gallery_token']}",
               "prints_used": s["prints_used"], "render_asset_id": s["render_asset_id"],
               "created_at": s["created_at"],
               "captures": [{"id": c["id"], "shot_index": c["shot_index"], "status": c["status"],
                             "asset_id": c["asset_id"], "preview_asset_id": c["preview_asset_id"],
                             "error": c["error"], "source": c["source"]} for c in caps]}
        out["retakes_used"] = self.db.one("SELECT COUNT(*) c FROM captures WHERE session_id=? AND status='replaced'", (sid,))["c"]
        out["shots_done"] = sum(1 for c in caps if c["status"] == "done")
        out["prints"] = [dict(p) for p in self.db.all("SELECT id,status,copies,error,created_at FROM print_jobs "
                                                       "WHERE session_id=? ORDER BY created_at", (sid,))]
        return out

    # ---- vòng đời ----
    def create(self, event_id: str, device_id: str, is_test=False) -> dict:
        ev = self.events.get(event_id)
        # Thiết bị này bắt đầu phiên mới → huỷ phiên dở dang cũ của chính nó (đóng trình duyệt, mất điện màn hình…)
        for old in self.db.all("SELECT id FROM sessions WHERE device_id=? AND status IN ('capturing','reviewing','ready')",
                               (device_id,)):
            self._set_status(old["id"], "cancelled")
            self.db.audit(device_id, "session.superseded", old["id"])
        sid = new_id("ses")
        self.cam.acquire(sid, ttl=300)   # 409 nếu phiên khác đang giữ máy ảnh
        try:
            t = now()
            self.db.execute(
                "INSERT INTO sessions(id,event_id,device_id,status,is_test,config_json,gallery_token,created_at,"
                "updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                (sid, event_id, device_id, "capturing", int(is_test), json.dumps(ev["config"], ensure_ascii=False),
                 secrets.token_urlsafe(18), t, t))
        except Exception:
            self.cam.release(sid)
            raise
        self.db.audit(device_id, "session.created", sid)
        return self.view(sid)

    def capture(self, sid: str, shot_index: int, retake: bool = False) -> dict:
        lock = self._lock(sid)
        if not lock.acquire(blocking=False):      # chống bấm chụp song song / double-tap
            raise AppError("CAPTURE_IN_PROGRESS", "Đang chụp, vui lòng chờ", status=409)
        try:
            s = self._get(sid)
            if s["status"] not in ("capturing", "reviewing"):
                raise AppError("BAD_STATE", "Phiên không ở trạng thái chụp", status=409)
            cfg = json.loads(s["config_json"])
            if not 0 <= shot_index < cfg["shots_per_session"]:
                raise AppError("BAD_SHOT", "Vị trí ảnh không hợp lệ")
            cur = self.db.one("SELECT * FROM captures WHERE session_id=? AND shot_index=? AND status IN "
                              "('pending','done')", (sid, shot_index))
            if cur and not retake:
                return self.view(sid)             # idempotent: đã có ảnh cho vị trí này, không chụp thêm
            if retake:
                used = self.db.one("SELECT COUNT(*) c FROM captures WHERE session_id=? AND status='replaced'", (sid,))["c"]
                if used >= cfg["retakes_allowed"]:
                    raise AppError("RETAKE_LIMIT", "Đã hết số lần chụp lại", status=409)
            self.cam.check_lease(sid)
            self.cam.renew(sid, 300)
            if s["status"] == "reviewing":
                self._set_status(sid, "capturing")
            cid, t = new_id("cap"), now()
            with self.db.tx() as c:
                if cur:
                    c.execute("UPDATE captures SET status='replaced', updated_at=? WHERE id=?", (t, cur["id"]))
                c.execute("INSERT INTO captures(id,session_id,shot_index,status,created_at,updated_at) "
                          "VALUES(?,?,?,?,?,?)", (cid, sid, shot_index, "pending", t, t))
            try:
                res = self.cam.capture(timeout=25)
                rel = f"sessions/{sid}/original_{shot_index + 1:02d}_{cid}{res.ext}"
                path, sha = self.store.write_atomic(rel, res.data)           # LƯU FILE GỐC NGAY
                w, h = imaging.image_size(res.data)
                aid = self._add_asset(sid, "original", rel, res.mime, w, h, len(res.data), sha,
                                      {"source": res.source, "camera_filename": res.camera_filename})
                th, _, _ = imaging.make_thumb(res.data)
                trel = f"sessions/{sid}/preview_{shot_index + 1:02d}_{cid}.jpg"
                _, tsha = self.store.write_atomic(trel, th)
                pid = self._add_asset(sid, "preview", trel, "image/jpeg", None, None, len(th), tsha, {})
                self.db.execute("UPDATE captures SET status='done', asset_id=?, preview_asset_id=?, source=?, "
                                "updated_at=? WHERE id=?", (aid, pid, res.source, now(), cid))
            except CameraError as e:
                self.db.execute("UPDATE captures SET status='failed', error=?, updated_at=? WHERE id=?",
                                (f"{e.code}: {e.message}", now(), cid))
                raise
            except Exception as e:  # noqa: BLE001
                self.db.execute("UPDATE captures SET status='failed', error=?, updated_at=? WHERE id=?",
                                (str(e)[:200], now(), cid))
                raise AppError("CAPTURE_FAILED", "Không lưu được ảnh vừa chụp", "Kiểm tra dung lượng ổ đĩa", status=500)
            done = self.view(sid)
            if done["shots_done"] >= cfg["shots_per_session"] and self._get(sid)["status"] == "capturing":
                self._set_status(sid, "reviewing")
                done = self.view(sid)
            return done
        finally:
            lock.release()

    def _add_asset(self, sid, kind, rel, mime, w, h, nbytes, sha, meta) -> str:
        aid = new_id("ast")
        self.db.execute("INSERT INTO assets(id,session_id,kind,rel_path,mime,width,height,bytes,sha256,meta_json,"
                        "created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                        (aid, sid, kind, rel, mime, w, h, nbytes, sha, json.dumps(meta), now()))
        return aid

    def render(self, sid: str, frame_id: str | None = None, capture_ids: list[str] | None = None) -> dict:
        with self._lock(sid):
            s = self._get(sid)
            if s["status"] not in ("reviewing", "ready"):
                raise AppError("BAD_STATE", "Cần chụp xong trước khi ghép khung", status=409)
            cfg = json.loads(s["config_json"])
            frame = self.events.get_frame(frame_id or cfg["frame_id"])
            q = self.db.all("SELECT * FROM captures WHERE session_id=? AND status='done' ORDER BY shot_index", (sid,))
            if capture_ids:
                by = {c["id"]: c for c in q}
                if any(i not in by for i in capture_ids):
                    raise AppError("BAD_CAPTURE", "Ảnh được chọn không thuộc phiên này")
                q = [by[i] for i in capture_ids]
            if not q:
                raise AppError("NO_PHOTOS", "Chưa có ảnh để ghép khung", status=409)
            need = frame["slots"]
            photos = []
            for c in q:
                a = self.db.one("SELECT rel_path FROM assets WHERE id=?", (c["asset_id"],))
                photos.append(self.store.resolve(a["rel_path"]).read_bytes())
            seq = [photos[i % len(photos)] for i in range(need)]   # ít ảnh hơn ô → lặp lại ảnh
            ev = self.events.get(s["event_id"])
            vars_ = {"event_name": ev["name"], "date": ev["event_date"] or datetime.fromtimestamp(s["created_at"]).strftime("%d/%m/%Y"),
                     "session_id": sid}
            t0 = time.time()
            data = imaging.render_frame(frame["definition"], seq, vars_)
            ms = int((time.time() - t0) * 1000)
            rel = f"sessions/{sid}/final_{int(time.time())}.jpg"
            _, sha = self.store.write_atomic(rel, data)
            aid = self._add_asset(sid, "final", rel, "image/jpeg", frame["width_px"], frame["height_px"], len(data), sha,
                                  {"frame_id": frame["id"], "frame_name": frame["name"], "render_ms": ms,
                                   "dpi": frame["definition"].get("dpi")})
            self.db.execute("UPDATE sessions SET render_asset_id=?, updated_at=? WHERE id=?", (aid, now(), sid))
            if s["status"] == "reviewing":
                self._set_status(sid, "ready")
            return self.view(sid)

    def print(self, sid: str, copies: int, request_id: str, staff_override: bool = False) -> dict:
        s = self._get(sid)
        cfg = json.loads(s["config_json"])
        if not cfg["print_enabled"]:
            raise AppError("PRINT_DISABLED", "Sự kiện này không bật in ảnh", status=409)
        if not s["render_asset_id"]:
            raise AppError("NOT_RENDERED", "Cần ghép khung trước khi in", status=409)
        if not 1 <= copies <= 10:
            raise AppError("BAD_COPIES", "Số bản in phải từ 1 đến 10")
        if not s["is_test"]:
            used_s = s["prints_used"]
            if used_s + copies > cfg["print_quota_session"] and not staff_override:
                raise AppError("QUOTA_SESSION", "Đã hết lượt in của phiên này",
                               "Nhân viên nhập PIN để in thêm", status=409)
            used_e = self.db.one("SELECT COALESCE(SUM(copies),0) c FROM print_jobs WHERE event_id=? AND is_test=0 AND "
                                 "status NOT IN ('cancelled','error')", (s["event_id"],))["c"]
            if used_e + copies > cfg["print_quota_event"] and not staff_override:
                raise AppError("QUOTA_EVENT", "Sự kiện đã hết hạn mức in", "Nhân viên nhập PIN để in thêm", status=409)
        job = self.pq.enqueue(session_id=sid, event_id=s["event_id"], asset_id=s["render_asset_id"], copies=copies,
                              idempotency_key=f"{sid}:{request_id}", is_test=bool(s["is_test"]))
        if job["created_at"] >= now() - 5 and job["status"] == "queued":
            pass
        # chỉ cộng quota khi job mới (idempotency: gọi lại cùng request_id không cộng thêm)
        if not self.db.one("SELECT 1 FROM audit_log WHERE action='print.counted' AND detail=?", (job["id"],)):
            self.db.execute("UPDATE sessions SET prints_used=prints_used+? WHERE id=?", (copies, sid))
            self.db.audit(None, "print.counted", job["id"])
        return job

    def finish(self, sid: str) -> dict:
        s = self._get(sid)
        if s["status"] == "completed":
            return self.view(sid)
        if s["status"] == "capturing":
            raise AppError("BAD_STATE", "Chưa chụp xong", status=409)
        if s["status"] == "reviewing" and not s["render_asset_id"]:
            self.render(sid)
        self._set_status(sid, "completed")
        return self.view(sid)

    def cancel(self, sid: str) -> dict:
        s = self._get(sid)
        if s["status"] in ("completed", "cancelled"):
            return self.view(sid)
        self._set_status(sid, "cancelled")
        return self.view(sid)

    def list(self, event_id: str | None = None, limit: int = 100) -> list[dict]:
        q, p = "SELECT id FROM sessions", []
        if event_id:
            q += " WHERE event_id=?"
            p.append(event_id)
        q += " ORDER BY created_at DESC LIMIT ?"
        p.append(limit)
        return [self.view(r["id"]) for r in self.db.all(q, p)]

    def stats(self, event_id: str | None = None) -> dict:
        w, p = ("WHERE event_id=?", [event_id]) if event_id else ("", [])
        sess = self.db.one(f"SELECT COUNT(*) n, SUM(status='completed') done FROM sessions {w}", p)
        shots = self.db.one(f"SELECT COUNT(*) n FROM captures c JOIN sessions s ON s.id=c.session_id "
                            f"{w.replace('event_id', 's.event_id')} {'AND' if w else 'WHERE'} c.status='done'", p)["n"]
        pw = ("WHERE event_id=? AND is_test=0", [event_id]) if event_id else ("WHERE is_test=0", [])
        prints = self.db.one(f"SELECT COALESCE(SUM(copies),0) n FROM print_jobs {pw[0]} AND status IN "
                             f"('sent','done')", pw[1])["n"]
        return {"sessions": sess["n"] or 0, "completed": sess["done"] or 0, "photos": shots, "prints": prints}
