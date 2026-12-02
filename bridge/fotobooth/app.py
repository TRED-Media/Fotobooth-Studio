"""FastAPI app của Local Hardware Bridge. API versioned /api/v1, lỗi có cấu trúc, correlation ID."""
from __future__ import annotations

import asyncio
import io
import json
import shutil
import socket
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import qrcode
from fastapi import Depends, FastAPI, Header, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import API_VERSION, __version__
from .auth import AuthService, Principal
from .camera.manager import CameraManager, build_adapter
from .config import Settings, load_settings
from .db import Database
from .errors import AppError, CameraError, forbidden, not_found
from .events import EventService
from .netsec import NetworkGuard, parse_origins
from .printing.drivers import SimulatedPrinter, WindowsPrinter
from .printing.print_queue import PrintQueue
from .sessions import SessionService
from .storage import MediaStore


# ---------- schemas ----------
class LoginIn(BaseModel):
    role: str
    pin: str = Field(min_length=4, max_length=12)
    device_name: str = "Thiết bị"


class PairIn(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    device_name: str = "Thiết bị"


class PairCreateIn(BaseModel):
    role: str = "operator"


class EventIn(BaseModel):
    name: str
    client: str = ""
    venue: str = ""
    event_date: str = ""
    config: dict | None = None


class EventPatch(BaseModel):
    name: str | None = None
    client: str | None = None
    venue: str | None = None
    event_date: str | None = None
    config: dict | None = None


class SessionIn(BaseModel):
    event_id: str
    is_test: bool = False


class CaptureIn(BaseModel):
    shot_index: int = Field(ge=0, le=7)
    retake: bool = False


class RenderIn(BaseModel):
    frame_id: str | None = None
    capture_ids: list[str] | None = None


class PrintIn(BaseModel):
    copies: int = Field(default=1, ge=1, le=10)
    request_id: str = Field(min_length=8, max_length=64)
    staff_pin: str | None = None


class FrameIn(BaseModel):
    name: str
    definition: dict


class PropIn(BaseModel):
    name: str
    value: str | float | int


class RetryIn(BaseModel):
    confirmed: bool = False


class ResolveIn(BaseModel):
    printed: bool


def lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


class Ctx:
    """Các service dùng chung, tạo một lần khi khởi động."""

    def __init__(self, settings: Settings, camera_override=None, printer_override=None):
        self.settings = settings
        self.db = Database(settings.db_path)
        self.store = MediaStore(settings.media_dir)
        self.auth = AuthService(self.db, settings.token_ttl_hours)
        self.events = EventService(self.db)
        self.started = time.time()
        init_err = None
        adapter = camera_override
        if adapter is None:
            try:
                adapter = build_adapter(settings)
            except CameraError as e:
                adapter, init_err = None, e
        self.camera = CameraManager(adapter, init_err)
        driver = printer_override or (WindowsPrinter() if settings.printer_driver == "windows"
                                      else SimulatedPrinter(settings.sim_print_seconds))
        self.printer = driver
        self.pq = PrintQueue(self.db, self.store, driver, self._printer_name, self._paper)
        self.sessions = SessionService(self.db, self.store, self.events, self.camera, self.pq)
        self.sessions.base_url_fn = self.base_url

    def _printer_name(self) -> str:
        name = self.db.kv_get("printer_name")
        if name:
            return name
        ps = self.printer.list_printers()
        return next((p.name for p in ps if p.default), ps[0].name if ps else "")

    def _paper(self, event_id: str | None) -> tuple[float, float]:
        try:
            p = self.events.get(event_id)["config"]["paper"]
            return float(p["width_in"]), float(p["height_in"])
        except Exception:  # noqa: BLE001
            return 4.0, 6.0

    def base_url(self, request: Request | None = None) -> str:
        if self.settings.public_base_url:
            return self.settings.public_base_url.rstrip("/")
        scheme = "https" if self.settings.tls_cert and self.settings.tls_key else "http"
        return f"{scheme}://{lan_ip()}:{self.settings.port}"


def create_app(settings: Settings | None = None, camera=None, printer=None) -> FastAPI:
    settings = settings or load_settings()
    ctx = Ctx(settings, camera, printer)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if ctx.camera.adapter:
            try:
                ctx.camera.connect()
            except CameraError as e:
                ctx.camera.last_error = e.message
            ctx.camera.start_watchdog()
        if settings.print_worker:
            ctx.pq.start()
        # PIN lần đầu
        pin_file = settings.data_dir / "FIRST_RUN_PINS.txt"
        if not ctx.auth.has_pin("operator"):
            import secrets as _s
            op, ex = f"{_s.randbelow(10**6):06d}", f"{_s.randbelow(10**6):06d}"
            ctx.auth.set_pin("operator", op)
            ctx.auth.set_pin("expert", ex)
            pin_file.write_text(f"PIN Vận hành: {op}\nPIN Chuyên gia: {ex}\n"
                                "Đổi PIN trong Cài đặt & Thiết bị rồi xoá file này.\n", encoding="utf-8")
        yield
        ctx.pq.stop()
        ctx.camera.stop()
        ctx.camera.disconnect()
        ctx.db.close()

    app = FastAPI(title="Fotobooth Studio Bridge", version=__version__, lifespan=lifespan, docs_url=None,
                  redoc_url=None, openapi_url=f"/api/{API_VERSION}/openapi.json")
    app.state.ctx = ctx

    # ---------- middleware ----------
    @app.middleware("http")
    async def mw(request: Request, call_next):
        cid = request.headers.get("x-correlation-id") or uuid.uuid4().hex[:12]
        request.state.cid = cid
        resp = await call_next(request)
        resp.headers["X-Correlation-Id"] = cid
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    app.add_middleware(NetworkGuard, lan_only=settings.lan_only, allowed_origins=parse_origins(settings.cors_origins))

    @app.exception_handler(AppError)
    async def app_err(request: Request, e: AppError):
        return JSONResponse(e.to_dict(getattr(request.state, "cid", "")), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def val_err(request: Request, e: RequestValidationError):
        err = AppError("VALIDATION", "Dữ liệu gửi lên không hợp lệ", "; ".join(
            f"{'.'.join(map(str, x['loc'][1:]))}: {x['msg']}" for x in e.errors()[:3]), status=422)
        return JSONResponse(err.to_dict(getattr(request.state, "cid", "")), status_code=422)

    # ---------- auth deps ----------
    def principal(request: Request, authorization: str | None = Header(default=None), t: str | None = Query(default=None)) -> Principal:
        tok = None
        if authorization and authorization.lower().startswith("bearer "):
            tok = authorization[7:].strip()
        tok = tok or t       # ?t= cho thẻ <img>/<video> không gắn được header
        return ctx.auth.verify(tok)

    def need(role: str):
        def dep(p: Principal = Depends(principal)) -> Principal:
            if not p.allows(role):
                raise forbidden()
            return p
        return dep

    api = f"/api/{API_VERSION}"

    # ---------- public ----------
    @app.get(f"{api}/health")
    def health():
        return {"ok": True, "version": __version__, "api": API_VERSION, "time": time.time(), "uptime_s": int(time.time() - ctx.started),
                "schema": ctx.db.schema_version()}

    @app.get(f"{api}/net")
    def net_info(request: Request):
        """Thông tin kết nối để giao diện hướng dẫn người dùng (không bí mật)."""
        return {"base_url": ctx.base_url(), "tls": bool(settings.tls_cert and settings.tls_key), "lan_only": settings.lan_only,
                "ws": f"{api}/ws", "booth": settings.booth_name}

    @app.websocket(f"{api}/ws")
    async def ws_status(ws: WebSocket, t: str | None = None):
        """Luồng trạng thái thời gian thực (WSS khi bật TLS). Xác thực bằng ?t=<token>; Origin do NetworkGuard kiểm tra."""
        try:
            pr = ctx.auth.verify(t)
        except AppError:
            await ws.close(code=4401)
            return
        await ws.accept()
        try:
            await ws.send_json({"type": "hello", "role": pr.role, "version": __version__, "booth": settings.booth_name})
            while True:
                await ws.send_json({"type": "status", "time": time.time(), "camera": ctx.camera.status(),
                                    "print": ctx.pq.counts()})
                try:
                    msg = await asyncio.wait_for(ws.receive_text(), timeout=2.0)
                    if msg == "ping":
                        await ws.send_json({"type": "pong", "time": time.time()})
                except asyncio.TimeoutError:
                    pass
        except (WebSocketDisconnect, RuntimeError):
            return

    @app.post(f"{api}/auth/guest")
    def guest(body: PairCreateIn | None = None, request: Request = None):
        """Màn hình khách trên chính máy host (loopback) được cấp token khách; thiết bị khác phải ghép nối."""
        host = request.client.host if request.client else ""
        if host not in ("127.0.0.1", "::1", "localhost"):
            raise AppError("PAIR_REQUIRED", "Thiết bị này cần ghép nối với máy chủ", "Nhập mã ghép nối từ máy vận hành", status=401)
        return ctx.auth.guest_token("Màn hình khách (máy chủ)")

    @app.post(f"{api}/auth/login")
    def login(body: LoginIn, request: Request):
        return ctx.auth.login_pin(body.role, body.pin, body.device_name, request.client.host if request.client else "")

    @app.post(f"{api}/auth/pair")
    def pair(body: PairIn, request: Request):
        return ctx.auth.redeem_pairing(body.code, body.device_name, request.client.host if request.client else "")

    @app.get(f"{api}/auth/me")
    def me(p: Principal = Depends(principal)):
        return {"device_id": p.device_id, "role": p.role, "name": p.name}

    @app.post(f"{api}/auth/pairing")
    def pairing(body: PairCreateIn, p: Principal = Depends(need("operator"))):
        if body.role not in ("guest", "operator"):
            raise forbidden("Chỉ tạo mã ghép nối cho màn hình khách hoặc vận hành")
        r = ctx.auth.create_pairing(body.role, p.device_id)
        r["url"] = ctx.base_url()
        return r

    @app.get(f"{api}/devices")
    def devices(p: Principal = Depends(need("operator"))):
        return {"devices": ctx.auth.list_devices()}

    @app.delete(f"{api}/devices/{{did}}")
    def revoke(did: str, p: Principal = Depends(need("operator"))):
        ctx.auth.revoke(did)
        return {"ok": True}

    # ---------- camera ----------
    @app.get(f"{api}/camera/status")
    def cam_status(p: Principal = Depends(principal)):
        return ctx.camera.status()

    @app.get(f"{api}/camera/capabilities")
    def cam_caps(p: Principal = Depends(need("operator"))):
        return ctx.camera.adapter.capabilities().to_dict() if ctx.camera.adapter else {}

    @app.post(f"{api}/camera/connect")
    def cam_connect(p: Principal = Depends(need("operator"))):
        return {"model": ctx.camera.connect()}

    @app.post(f"{api}/camera/release")
    def cam_release(p: Principal = Depends(need("operator"))):
        """Nhân viên giải phóng máy ảnh khi một phiên chụp bị bỏ dở (khách đi mất, thiết bị tắt)."""
        holder = ctx.camera.lease_holder
        if holder:
            ctx.sessions.cancel(holder)
            ctx.camera.release(holder)
            ctx.db.audit(p.device_id, "camera.release", holder)
        return {"released": holder}

    @app.post(f"{api}/camera/property")
    def cam_prop(body: PropIn, p: Principal = Depends(need("expert"))):
        ctx.camera.adapter.set_property(body.name, body.value)
        return {"ok": True}

    @app.get(f"{api}/camera/liveview.mjpg")
    async def liveview(request: Request, p: Principal = Depends(principal)):
        if not ctx.camera.adapter:
            raise ctx.camera.init_error or CameraError("CAMERA_NONE", "Chưa cấu hình máy ảnh")

        async def gen():
            while not await request.is_disconnected():
                frame = await asyncio.to_thread(ctx.camera.liveview)
                if frame:
                    yield b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + str(len(frame)).encode() + b"\r\n\r\n" + frame + b"\r\n"
                await asyncio.sleep(0.04)
        return StreamingResponse(gen(), media_type="multipart/x-mixed-replace; boundary=frame")

    @app.get(f"{api}/camera/liveview.jpg")
    async def liveview_one(p: Principal = Depends(principal)):
        frame = await asyncio.to_thread(ctx.camera.liveview, 0.0)
        if not frame:
            raise CameraError("LIVEVIEW_UNAVAILABLE", "Chưa có hình xem trực tiếp", "Kiểm tra kết nối máy ảnh")
        return Response(frame, media_type="image/jpeg")

    # ---------- frames ----------
    @app.get(f"{api}/frames")
    def frames(p: Principal = Depends(principal)):
        return {"frames": ctx.events.list_frames()}

    @app.post(f"{api}/frames")
    def frame_new(body: FrameIn, p: Principal = Depends(need("expert"))):
        return ctx.events.save_frame(body.name, body.definition)

    @app.put(f"{api}/frames/{{fid}}")
    def frame_save(fid: str, body: FrameIn, p: Principal = Depends(need("expert"))):
        return ctx.events.save_frame(body.name, body.definition, fid)

    # ---------- events ----------
    @app.get(f"{api}/events")
    def events(include_archived: bool = False, p: Principal = Depends(principal)):
        return {"events": ctx.events.list(include_archived), "active": ctx.events.active()}

    @app.post(f"{api}/events")
    def event_new(body: EventIn, p: Principal = Depends(need("operator"))):
        return ctx.events.create(body.name, body.client, body.venue, body.event_date, body.config)

    @app.get(f"{api}/events/{{eid}}")
    def event_get(eid: str, p: Principal = Depends(principal)):
        return ctx.events.get(eid)

    @app.patch(f"{api}/events/{{eid}}")
    def event_patch(eid: str, body: EventPatch, p: Principal = Depends(need("operator"))):
        return ctx.events.update(eid, **body.model_dump(exclude_none=True))

    @app.post(f"{api}/events/{{eid}}/duplicate")
    def event_dup(eid: str, p: Principal = Depends(need("operator"))):
        return ctx.events.duplicate(eid)

    @app.post(f"{api}/events/{{eid}}/activate")
    def event_act(eid: str, p: Principal = Depends(need("operator"))):
        ctx.db.audit(p.device_id, "event.activate", eid)
        return ctx.events.activate(eid)

    @app.post(f"{api}/events/{{eid}}/archive")
    def event_arch(eid: str, p: Principal = Depends(need("operator"))):
        return ctx.events.archive(eid)

    @app.get(f"{api}/events/{{eid}}/export")
    def event_export(eid: str, p: Principal = Depends(need("operator"))):
        return ctx.events.export(eid)

    @app.post(f"{api}/events/import")
    def event_import(data: dict, p: Principal = Depends(need("operator"))):
        return ctx.events.import_(data)

    # ---------- sessions ----------
    @app.post(f"{api}/sessions")
    def s_create(body: SessionIn, p: Principal = Depends(principal)):
        if body.is_test and not p.allows("operator"):
            raise forbidden("Chỉ nhân viên vận hành được chạy thử")
        ev = ctx.events.get(body.event_id)
        if ev["status"] == "archived":
            raise AppError("EVENT_ARCHIVED", "Sự kiện đã lưu trữ", status=409)
        return ctx.sessions.create(body.event_id, p.device_id, body.is_test)

    @app.get(f"{api}/sessions")
    def s_list(event_id: str | None = None, p: Principal = Depends(need("operator"))):
        return {"sessions": ctx.sessions.list(event_id)}

    @app.get(f"{api}/sessions/{{sid}}")
    def s_get(sid: str, p: Principal = Depends(principal)):
        return ctx.sessions.view(sid)

    @app.post(f"{api}/sessions/{{sid}}/capture")
    async def s_capture(sid: str, body: CaptureIn, p: Principal = Depends(principal)):
        return await asyncio.to_thread(ctx.sessions.capture, sid, body.shot_index, body.retake)

    @app.post(f"{api}/sessions/{{sid}}/render")
    async def s_render(sid: str, body: RenderIn, p: Principal = Depends(principal)):
        return await asyncio.to_thread(ctx.sessions.render, sid, body.frame_id, body.capture_ids)

    @app.post(f"{api}/sessions/{{sid}}/print")
    def s_print(sid: str, body: PrintIn, p: Principal = Depends(principal)):
        override = False
        if body.staff_pin:
            ctx.auth._rate_limit("staffpin")
            if not ctx.auth._check_pin("operator", body.staff_pin):
                ctx.auth._fails.setdefault("staffpin", []).append(time.time())
                raise AppError("BAD_PIN", "Mã PIN không đúng", status=401)
            override = True
        job = ctx.sessions.print(sid, body.copies, body.request_id, override)
        if override:
            ctx.db.audit(p.device_id, "print.override", sid)
        return job

    @app.post(f"{api}/sessions/{{sid}}/finish")
    def s_finish(sid: str, p: Principal = Depends(principal)):
        return ctx.sessions.finish(sid)

    @app.post(f"{api}/sessions/{{sid}}/cancel")
    def s_cancel(sid: str, p: Principal = Depends(principal)):
        return ctx.sessions.cancel(sid)

    # ---------- assets (kiểm tra quyền ở backend) ----------
    @app.get(f"{api}/assets/{{aid}}")
    def asset(aid: str, p: Principal = Depends(principal)):
        a = ctx.db.one("SELECT * FROM assets WHERE id=?", (aid,))
        if not a:
            raise not_found("tệp")
        if a["kind"] == "original" and not p.allows("operator"):
            raise forbidden("Chỉ nhân viên xem được ảnh gốc")
        return FileResponse(ctx.store.resolve(a["rel_path"]), media_type=a["mime"],
                            headers={"Cache-Control": "private, max-age=300"})

    # ---------- print ----------
    @app.get(f"{api}/printers")
    def printers(p: Principal = Depends(need("operator"))):
        return {"printers": [x.__dict__ for x in ctx.printer.list_printers()], "selected": ctx._printer_name(),
                "driver": ctx.printer.name, "simulated": ctx.printer.simulated}

    @app.put(f"{api}/printers/selected")
    def printer_select(body: dict, p: Principal = Depends(need("operator"))):
        ctx.db.kv_set("printer_name", str(body.get("name", "")))
        return {"ok": True}

    @app.get(f"{api}/print-jobs")
    def pj_list(p: Principal = Depends(need("operator"))):
        return {"jobs": ctx.pq.list(), "paused": ctx.pq.paused, "counts": ctx.pq.counts()}

    @app.get(f"{api}/print-jobs/{{jid}}")
    def pj_get(jid: str, p: Principal = Depends(principal)):
        return ctx.pq.get(jid)

    @app.post(f"{api}/print-jobs/{{jid}}/cancel")
    def pj_cancel(jid: str, p: Principal = Depends(need("operator"))):
        return ctx.pq.cancel(jid)

    @app.post(f"{api}/print-jobs/{{jid}}/retry")
    def pj_retry(jid: str, body: RetryIn, p: Principal = Depends(need("operator"))):
        ctx.db.audit(p.device_id, "print.retry", {"job": jid, "confirmed": body.confirmed})
        return ctx.pq.retry(jid, body.confirmed)

    @app.post(f"{api}/print-jobs/{{jid}}/resolve")
    def pj_resolve(jid: str, body: ResolveIn, p: Principal = Depends(need("operator"))):
        ctx.db.audit(p.device_id, "print.resolve", {"job": jid, "printed": body.printed})
        return ctx.pq.mark_resolved(jid, body.printed)

    @app.post(f"{api}/print-queue/pause")
    def pq_pause(body: dict, p: Principal = Depends(need("operator"))):
        ctx.pq.pause(bool(body.get("paused", True)))
        return {"paused": ctx.pq.paused}

    # ---------- dashboard / diagnostics ----------
    @app.get(f"{api}/dashboard")
    def dashboard(p: Principal = Depends(need("operator"))):
        ev = ctx.events.active()
        return {"camera": ctx.camera.status(), "event": ev, "stats": ctx.sessions.stats(ev["id"] if ev else None),
                "print": {"counts": ctx.pq.counts(), "paused": ctx.pq.paused, "driver": ctx.printer.name,
                          "simulated": ctx.printer.simulated, "printer": ctx._printer_name(),
                          "printers": [x.__dict__ for x in ctx.printer.list_printers()]},
                "disk_free_gb": round(ctx.store.free_bytes() / 1e9, 1), "uptime_s": int(time.time() - ctx.started),
                "booth": settings.booth_name, "base_url": ctx.base_url()}

    @app.get(f"{api}/diagnostics")
    def diagnostics(p: Principal = Depends(need("operator"))):
        free = ctx.store.free_bytes()
        checks = [
            {"id": "camera", "name": "Máy ảnh", "ok": bool(ctx.camera.status().get("connected")),
             "detail": ctx.camera.status().get("model") or ctx.camera.status().get("error", "")},
            {"id": "printer", "name": "Máy in", "ok": any(x.status == "ready" for x in ctx.printer.list_printers()),
             "detail": ctx.printer.name},
            {"id": "disk", "name": "Dung lượng ổ đĩa", "ok": free > 5e9, "detail": f"{free / 1e9:.1f} GB trống"},
            {"id": "db", "name": "Cơ sở dữ liệu", "ok": True, "detail": f"schema v{ctx.db.schema_version()}"},
            {"id": "queue", "name": "Hàng đợi in", "ok": not ctx.pq.paused, "detail": json.dumps(ctx.pq.counts())},
        ]
        return {"checks": checks, "simulated": {"camera": bool(getattr(ctx.camera.adapter, "simulated", False)),
                                                "printer": ctx.printer.simulated}}

    # ---------- QR + gallery (token ngẫu nhiên, không cần đăng nhập, chỉ thấy file được phép) ----------
    @app.get(f"{api}/qr.png")
    def qr(data: str = Query(max_length=500), p: Principal = Depends(principal)):
        img = qrcode.make(data, box_size=10, border=2)
        buf = io.BytesIO()
        img.save(buf, "PNG")
        return Response(buf.getvalue(), media_type="image/png")

    def _gallery(token: str):
        s = ctx.db.one("SELECT * FROM sessions WHERE gallery_token=?", (token,))
        if not s or s["status"] != "completed":
            raise not_found("bộ ảnh")
        return s

    @app.get("/g/{token}", response_class=HTMLResponse)
    def gallery_page(token: str):
        s = _gallery(token)
        ev = ctx.events.get(s["event_id"])
        finals = ctx.db.all("SELECT id FROM assets WHERE session_id=? AND kind='final' ORDER BY created_at DESC LIMIT 1",
                            (s["id"],))
        prevs = ctx.db.all("SELECT id FROM assets WHERE session_id=? AND kind='preview' ORDER BY created_at",
                           (s["id"],))
        esc = lambda x: (x or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")  # noqa: E731
        main = "".join(f'<figure><img src="/g/{token}/a/{r["id"]}" alt="Ảnh đã ghép khung"><a class="dl" '
                       f'href="/g/{token}/a/{r["id"]}?dl=1" download>Tải ảnh về</a></figure>' for r in finals)
        raw = "".join(f'<img class="th" src="/g/{token}/a/{r["id"]}" alt="Ảnh chụp">' for r in prevs)
        return HTMLResponse(f"""<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Ảnh của bạn · {esc(ev['name'])}</title>
<style>@font-face{{font-family:BV;src:url(/fonts/BeVietnamPro-700.ttf);font-weight:700}}
body{{margin:0;font-family:BV,system-ui,sans-serif;background:#14141a;color:#f5f1ea;padding:max(16px,env(safe-area-inset-top)) 16px 32px}}
h1{{font-size:22px;margin:8px 0 4px}}p{{color:#b9b4ab;margin:0 0 20px}}figure{{margin:0 0 16px}}
img{{max-width:100%;border-radius:12px;display:block}}.dl{{display:block;margin-top:12px;padding:16px;text-align:center;
background:#ffd166;color:#1b1b1f;border-radius:14px;font-weight:700;text-decoration:none;min-height:24px}}
.row{{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-top:20px}}</style></head><body>
<h1>{esc(ev['name'])}</h1><p>Cảm ơn bạn đã chụp ảnh cùng chúng tôi!</p>{main}<div class="row">{raw}</div></body></html>""")

    @app.get("/g/{token}/a/{aid}")
    def gallery_asset(token: str, aid: str, dl: int = 0):
        s = _gallery(token)
        a = ctx.db.one("SELECT * FROM assets WHERE id=? AND session_id=? AND kind IN ('final','preview')", (aid, s["id"]))
        if not a:
            raise not_found("tệp")
        h = {"Cache-Control": "private, max-age=600"}
        if dl:
            h["Content-Disposition"] = 'attachment; filename="fotobooth-anh.jpg"'
        return FileResponse(ctx.store.resolve(a["rel_path"]), media_type=a["mime"], headers=h)

    # ---------- static ----------
    fonts = Path(__file__).parent / "assets" / "fonts"
    app.mount("/fonts", StaticFiles(directory=str(fonts)), name="fonts")
    dist = settings.web_dist
    if dist.exists():
        app.mount("/assets", StaticFiles(directory=str(dist / "assets")), name="webassets")

        @app.get("/{path:path}")
        def spa(path: str):
            if path.startswith("api/"):
                raise not_found("đường dẫn")
            f = (dist / path).resolve()
            if path and dist.resolve() in f.parents and f.is_file():
                return FileResponse(f)
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
    return app
