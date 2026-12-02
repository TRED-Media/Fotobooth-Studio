"""SQLite: kết nối dùng chung có khoá, WAL, migration có version. Không xoá dữ liệu cũ khi migrate."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Iterable

MIGRATIONS: list[tuple[int, str]] = [
    (1, """
    CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE devices (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('guest','operator','expert')),
        token_hash TEXT NOT NULL UNIQUE, created_at REAL NOT NULL, expires_at REAL NOT NULL,
        last_seen REAL, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE pairing_codes (
        code_hash TEXT PRIMARY KEY, role TEXT NOT NULL, expires_at REAL NOT NULL, used INTEGER NOT NULL DEFAULT 0,
        created_by TEXT);
    CREATE TABLE events (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', venue TEXT NOT NULL DEFAULT '',
        event_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft','active','archived')),
        config_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
        created_at REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE TABLE frame_templates (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, builtin INTEGER NOT NULL DEFAULT 0,
        definition_json TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE TABLE sessions (
        id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), device_id TEXT,
        status TEXT NOT NULL, is_test INTEGER NOT NULL DEFAULT 0, config_json TEXT NOT NULL,
        gallery_token TEXT NOT NULL UNIQUE, render_asset_id TEXT, prints_used INTEGER NOT NULL DEFAULT 0,
        error TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL, completed_at REAL);
    CREATE INDEX ix_sessions_event ON sessions(event_id, created_at);
    CREATE TABLE assets (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), kind TEXT NOT NULL,
        rel_path TEXT NOT NULL, mime TEXT NOT NULL, width INTEGER, height INTEGER, bytes INTEGER,
        sha256 TEXT, meta_json TEXT NOT NULL DEFAULT '{}', created_at REAL NOT NULL);
    CREATE INDEX ix_assets_session ON assets(session_id);
    CREATE TABLE captures (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), shot_index INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending','done','failed','replaced')),
        asset_id TEXT REFERENCES assets(id), preview_asset_id TEXT REFERENCES assets(id),
        source TEXT NOT NULL DEFAULT '', error TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE UNIQUE INDEX ux_capture_active ON captures(session_id, shot_index) WHERE status IN ('pending','done');
    CREATE TABLE print_jobs (
        id TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions(id), event_id TEXT, asset_id TEXT NOT NULL,
        printer_name TEXT NOT NULL DEFAULT '', copies INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL CHECK (status IN ('waiting','rendering','queued','spooling','sent','done',
                                               'error','cancelled','unknown')),
        spooler_job_id INTEGER, idempotency_key TEXT NOT NULL UNIQUE, error TEXT,
        attempts INTEGER NOT NULL DEFAULT 0, is_test INTEGER NOT NULL DEFAULT 0,
        created_at REAL NOT NULL, updated_at REAL NOT NULL);
    CREATE INDEX ix_print_status ON print_jobs(status, created_at);
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, device_id TEXT,
        action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
    """),
]


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:20]}"


def now() -> float:
    return time.time()


class Database:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.migrate()

    def migrate(self) -> int:
        with self._lock:
            self.conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY,"
                              " applied_at REAL NOT NULL)")
            done = {r[0] for r in self.conn.execute("SELECT version FROM schema_migrations")}
            for ver, sql in MIGRATIONS:
                if ver in done:
                    continue
                self.conn.execute("BEGIN IMMEDIATE")
                try:
                    for stmt in [s for s in sql.split(";") if s.strip()]:
                        self.conn.execute(stmt)
                    self.conn.execute("INSERT INTO schema_migrations VALUES (?,?)", (ver, now()))
                    self.conn.execute("COMMIT")
                except Exception:
                    self.conn.execute("ROLLBACK")
                    raise
            return max([v for v, _ in MIGRATIONS])

    def schema_version(self) -> int:
        r = self.one("SELECT MAX(version) v FROM schema_migrations")
        return int(r["v"] or 0)

    # --- helpers ---
    def execute(self, sql: str, params: Iterable[Any] = ()) -> sqlite3.Cursor:
        with self._lock:
            return self.conn.execute(sql, tuple(params))

    def one(self, sql: str, params: Iterable[Any] = ()) -> sqlite3.Row | None:
        with self._lock:
            return self.conn.execute(sql, tuple(params)).fetchone()

    def all(self, sql: str, params: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self.conn.execute(sql, tuple(params)).fetchall()

    def tx(self):
        db = self

        class _Tx:
            def __enter__(self_inner):
                db._lock.acquire()
                db.conn.execute("BEGIN IMMEDIATE")
                return db.conn

            def __exit__(self_inner, exc_type, exc, tb):
                try:
                    db.conn.execute("ROLLBACK" if exc_type else "COMMIT")
                finally:
                    db._lock.release()
                return False
        return _Tx()

    def kv_get(self, key: str, default: str | None = None) -> str | None:
        r = self.one("SELECT value FROM kv WHERE key=?", (key,))
        return r["value"] if r else default

    def kv_set(self, key: str, value: str) -> None:
        self.execute("INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                     (key, value))

    def audit(self, device_id: str | None, action: str, detail: Any = "") -> None:
        if not isinstance(detail, str):
            detail = json.dumps(detail, ensure_ascii=False)
        self.execute("INSERT INTO audit_log(ts,device_id,action,detail) VALUES(?,?,?,?)",
                     (now(), device_id, action, detail[:2000]))

    def close(self) -> None:
        with self._lock:
            self.conn.close()
