"""Xác thực: PIN vận hành, mã ghép nối ngắn hạn, token theo thiết bị/vai trò, thu hồi quyền."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time

from .db import Database, new_id, now
from .errors import AppError

ROLE_RANK = {"guest": 0, "operator": 1, "expert": 2}


def _h(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


class Principal:
    def __init__(self, device_id: str, role: str, name: str):
        self.device_id, self.role, self.name = device_id, role, name

    def allows(self, role: str) -> bool:
        return ROLE_RANK[self.role] >= ROLE_RANK[role]


class AuthService:
    PAIR_TTL = 300

    def __init__(self, db: Database, token_ttl_hours: int = 24):
        self.db, self.ttl = db, token_ttl_hours * 3600
        self._fails: dict[str, list[float]] = {}

    # --- PIN ---
    def set_pin(self, role: str, pin: str) -> None:
        salt = secrets.token_hex(8)
        self.db.kv_set(f"pin_{role}", salt + ":" + hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(),
                                                                         100_000).hex())

    def has_pin(self, role: str) -> bool:
        return self.db.kv_get(f"pin_{role}") is not None

    def _check_pin(self, role: str, pin: str) -> bool:
        v = self.db.kv_get(f"pin_{role}")
        if not v:
            return False
        salt, hx = v.split(":")
        return hmac.compare_digest(hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 100_000).hex(), hx)

    def _rate_limit(self, key: str, limit: int = 5, window: float = 60.0) -> None:
        t = now()
        lst = [x for x in self._fails.get(key, []) if t - x < window]
        self._fails[key] = lst
        if len(lst) >= limit:
            raise AppError("RATE_LIMITED", "Nhập sai quá nhiều lần", "Thử lại sau 1 phút", status=429)

    def login_pin(self, role: str, pin: str, device_name: str, client: str = "") -> dict:
        if role not in ("operator", "expert"):
            raise AppError("BAD_ROLE", "Vai trò không hợp lệ")
        self._rate_limit(client or "x")
        if not self._check_pin(role, pin):
            self._fails.setdefault(client or "x", []).append(now())
            raise AppError("BAD_PIN", "Mã PIN không đúng", status=401)
        return self._issue(role, device_name)

    def guest_token(self, device_name: str) -> dict:
        return self._issue("guest", device_name)

    # --- ghép nối thiết bị (iPad / iPhone) ---
    def create_pairing(self, role: str, created_by: str) -> dict:
        code = f"{secrets.randbelow(10**6):06d}"
        self.db.execute("INSERT INTO pairing_codes(code_hash,role,expires_at,created_by) VALUES(?,?,?,?)",
                        (_h(code), role, now() + self.PAIR_TTL, created_by))
        return {"code": code, "expires_in": self.PAIR_TTL, "role": role}

    def redeem_pairing(self, code: str, device_name: str, client: str = "") -> dict:
        self._rate_limit("pair:" + (client or "x"))
        r = self.db.one("SELECT * FROM pairing_codes WHERE code_hash=? AND used=0 AND expires_at>?", (_h(code), now()))
        if not r:
            self._fails.setdefault("pair:" + (client or "x"), []).append(now())
            raise AppError("BAD_PAIR_CODE", "Mã ghép nối không đúng hoặc đã hết hạn", status=401)
        self.db.execute("UPDATE pairing_codes SET used=1 WHERE code_hash=?", (r["code_hash"],))
        return self._issue(r["role"], device_name)

    def _issue(self, role: str, name: str) -> dict:
        token = secrets.token_urlsafe(32)
        did = new_id("dev")
        exp = now() + self.ttl
        self.db.execute("INSERT INTO devices(id,name,role,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)",
                        (did, name[:60] or "Thiết bị", role, _h(token), now(), exp))
        self.db.audit(did, "device.issued", {"role": role})
        return {"token": token, "device_id": did, "role": role, "expires_at": exp}

    def verify(self, token: str | None) -> Principal:
        if not token:
            raise AppError("UNAUTHENTICATED", "Chưa đăng nhập", status=401)
        r = self.db.one("SELECT * FROM devices WHERE token_hash=?", (_h(token),))
        if not r or r["revoked"] or r["expires_at"] < now():
            raise AppError("TOKEN_INVALID", "Phiên đăng nhập đã hết hạn hoặc bị thu hồi", status=401)
        self.db.execute("UPDATE devices SET last_seen=? WHERE id=?", (now(), r["id"]))
        return Principal(r["id"], r["role"], r["name"])

    def revoke(self, device_id: str) -> None:
        self.db.execute("UPDATE devices SET revoked=1 WHERE id=?", (device_id,))
        self.db.audit(None, "device.revoked", device_id)

    def list_devices(self) -> list[dict]:
        return [{"id": r["id"], "name": r["name"], "role": r["role"], "last_seen": r["last_seen"],
                 "expires_at": r["expires_at"], "revoked": bool(r["revoked"])}
                for r in self.db.all("SELECT * FROM devices ORDER BY created_at DESC LIMIT 100")]
