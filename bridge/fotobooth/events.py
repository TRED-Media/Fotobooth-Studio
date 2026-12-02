"""Sự kiện + cấu hình (preset) có version. Session dùng snapshot cấu hình riêng."""
from __future__ import annotations

import copy
import json

from .db import Database, new_id, now
from .errors import AppError, not_found
from . import imaging

DEFAULT_CONFIG = {
    "shots_per_session": 2,
    "countdown_s": 3,
    "retakes_allowed": 2,
    "frame_id": None,
    "print_enabled": True,
    "auto_print": False,
    "default_copies": 1,
    "print_quota_event": 200,
    "print_quota_session": 2,
    "paper": {"width_in": 4.0, "height_in": 6.0},
    "idle_timeout_s": 120,
    "theme": "toi-sang",
    "welcome_text": "Chạm để bắt đầu",
    "mirror_liveview": True,
}
EXPORT_VERSION = 1


def merge_config(cfg: dict | None) -> dict:
    out = copy.deepcopy(DEFAULT_CONFIG)
    for k, v in (cfg or {}).items():
        if k in out:
            out[k] = v
    s = int(out["shots_per_session"])
    if not 1 <= s <= 8:
        raise AppError("CONFIG_INVALID", "Số ảnh mỗi phiên phải từ 1 đến 8")
    c = int(out["countdown_s"])
    if not 1 <= c <= 15:
        raise AppError("CONFIG_INVALID", "Đếm ngược phải từ 1 đến 15 giây")
    return out


class EventService:
    def __init__(self, db: Database):
        self.db = db
        self.seed_frames()

    def seed_frames(self):
        if self.db.one("SELECT 1 FROM frame_templates WHERE builtin=1"):
            return
        for f in imaging.builtin_frames():
            t = now()
            self.db.execute("INSERT INTO frame_templates(id,name,builtin,definition_json,created_at,updated_at)"
                            " VALUES(?,?,?,?,?,?)", (new_id("frm"), f["name"], 1, json.dumps(f, ensure_ascii=False), t, t))

    # --- frames ---
    def list_frames(self) -> list[dict]:
        return [self._frame(r) for r in self.db.all("SELECT * FROM frame_templates ORDER BY builtin DESC, name")]

    def get_frame(self, fid: str) -> dict:
        r = self.db.one("SELECT * FROM frame_templates WHERE id=?", (fid,))
        if not r:
            raise not_found("khung ảnh")
        return self._frame(r)

    @staticmethod
    def _frame(r) -> dict:
        d = json.loads(r["definition_json"])
        return {"id": r["id"], "name": r["name"], "builtin": bool(r["builtin"]), "definition": d,
                "slots": len(d.get("slots", [])), "width_px": d["width_px"], "height_px": d["height_px"]}

    def save_frame(self, name: str, definition: dict, fid: str | None = None) -> dict:
        definition = imaging.validate_frame(definition)
        definition["name"] = name
        t = now()
        if fid:
            r = self.db.one("SELECT builtin FROM frame_templates WHERE id=?", (fid,))
            if not r:
                raise not_found("khung ảnh")
            if r["builtin"]:
                raise AppError("FRAME_BUILTIN", "Khung dựng sẵn không sửa được — hãy nhân bản", status=409)
            self.db.execute("UPDATE frame_templates SET name=?, definition_json=?, updated_at=? WHERE id=?",
                            (name, json.dumps(definition, ensure_ascii=False), t, fid))
            return self.get_frame(fid)
        fid = new_id("frm")
        self.db.execute("INSERT INTO frame_templates(id,name,builtin,definition_json,created_at,updated_at)"
                        " VALUES(?,?,?,?,?,?)", (fid, name, 0, json.dumps(definition, ensure_ascii=False), t, t))
        return self.get_frame(fid)

    # --- events ---
    def _row(self, r) -> dict:
        return {"id": r["id"], "name": r["name"], "client": r["client"], "venue": r["venue"],
                "event_date": r["event_date"], "status": r["status"], "version": r["version"],
                "config": json.loads(r["config_json"]), "updated_at": r["updated_at"]}

    def list(self, include_archived=False) -> list[dict]:
        q = "SELECT * FROM events" + ("" if include_archived else " WHERE status!='archived'") + " ORDER BY updated_at DESC"
        return [self._row(r) for r in self.db.all(q)]

    def get(self, eid: str) -> dict:
        r = self.db.one("SELECT * FROM events WHERE id=?", (eid,))
        if not r:
            raise not_found("sự kiện")
        return self._row(r)

    def active(self) -> dict | None:
        r = self.db.one("SELECT * FROM events WHERE status='active' ORDER BY updated_at DESC LIMIT 1")
        return self._row(r) if r else None

    def create(self, name: str, client="", venue="", event_date="", config: dict | None = None) -> dict:
        name = name.strip()
        if not name:
            raise AppError("EVENT_NAME_REQUIRED", "Vui lòng nhập tên sự kiện")
        cfg = merge_config(config)
        if not cfg["frame_id"]:
            fr = (self.db.one("SELECT id FROM frame_templates WHERE builtin=1 AND name='4×6 · 2 ảnh'")
                  or self.db.one("SELECT id FROM frame_templates WHERE builtin=1 ORDER BY name LIMIT 1"))
            cfg["frame_id"] = fr["id"] if fr else None
        eid, t = new_id("evt"), now()
        self.db.execute("INSERT INTO events(id,name,client,venue,event_date,status,config_json,created_at,updated_at)"
                        " VALUES(?,?,?,?,?,?,?,?,?)",
                        (eid, name, client, venue, event_date, "draft", json.dumps(cfg, ensure_ascii=False), t, t))
        return self.get(eid)

    def update(self, eid: str, **fields) -> dict:
        ev = self.get(eid)
        cfg = merge_config({**ev["config"], **(fields.pop("config", None) or {})})
        vals = {k: fields.get(k, ev[k]) for k in ("name", "client", "venue", "event_date")}
        if not str(vals["name"]).strip():
            raise AppError("EVENT_NAME_REQUIRED", "Vui lòng nhập tên sự kiện")
        self.db.execute("UPDATE events SET name=?,client=?,venue=?,event_date=?,config_json=?,version=version+1,"
                        "updated_at=? WHERE id=?",
                        (vals["name"], vals["client"], vals["venue"], vals["event_date"],
                         json.dumps(cfg, ensure_ascii=False), now(), eid))
        return self.get(eid)

    def duplicate(self, eid: str) -> dict:
        ev = self.get(eid)
        return self.create(ev["name"] + " (bản sao)", ev["client"], ev["venue"], ev["event_date"], ev["config"])

    def activate(self, eid: str) -> dict:
        self.get(eid)
        with self.db.tx() as c:
            c.execute("UPDATE events SET status='draft' WHERE status='active'")
            c.execute("UPDATE events SET status='active', updated_at=? WHERE id=?", (now(), eid))
        return self.get(eid)

    def archive(self, eid: str) -> dict:
        self.get(eid)
        self.db.execute("UPDATE events SET status='archived', updated_at=? WHERE id=?", (now(), eid))
        return self.get(eid)

    def export(self, eid: str) -> dict:
        ev = self.get(eid)
        frame = self.get_frame(ev["config"]["frame_id"]) if ev["config"].get("frame_id") else None
        return {"format": "fotobooth-event", "version": EXPORT_VERSION,
                "event": {k: ev[k] for k in ("name", "client", "venue", "event_date", "config")},
                "frame": frame["definition"] if frame else None}

    def import_(self, data: dict) -> dict:
        if data.get("format") != "fotobooth-event" or data.get("version", 0) > EXPORT_VERSION:
            raise AppError("IMPORT_INVALID", "File cấu hình không đúng định dạng hoặc phiên bản mới hơn")
        e = data["event"]
        cfg = dict(e.get("config") or {})
        if data.get("frame"):
            f = self.save_frame(data["frame"].get("name", "Khung nhập vào"), data["frame"])
            cfg["frame_id"] = f["id"]
        else:
            cfg["frame_id"] = None
        return self.create(e["name"] + " (nhập vào)", e.get("client", ""), e.get("venue", ""),
                           e.get("event_date", ""), cfg)
