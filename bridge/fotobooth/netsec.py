"""Bảo mật mạng của bridge: chỉ cho thiết bị trong LAN, CORS theo danh sách cho phép,
Private Network Access (Chrome), kiểm tra Origin cho WebSocket.

Token đăng nhập nằm ở header Authorization (không dùng cookie) nên CORS không phải là
lớp xác thực; nó chỉ quyết định trình duyệt nào được đọc phản hồi. Xác thực vẫn do auth.py.
"""
from __future__ import annotations

import ipaddress
from urllib.parse import urlsplit

from starlette.responses import PlainTextResponse, Response

_CGNAT = ipaddress.ip_network("100.64.0.0/10")  # Tailscale/CGNAT: coi như mạng riêng


def is_private_host(host: str) -> bool:
    """True nếu host là loopback / RFC1918 / link-local / ULA / CGNAT. Host không phải IP → False."""
    host = (host or "").strip().strip("[]")
    if "%" in host:  # zone id của IPv6 link-local
        host = host.split("%", 1)[0]
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return ip.is_loopback or ip.is_private or ip.is_link_local or ip in _CGNAT


def parse_origins(raw: str) -> list[str]:
    out = []
    for o in (raw or "").replace(";", ",").split(","):
        o = o.strip().rstrip("/")
        if o:
            out.append(o.lower())
    return out


def origin_allowed(origin: str, allowed: list[str], host_header: str = "") -> bool:
    """Origin hợp lệ nếu: cùng nguồn với Host (giao diện do bridge phục vụ) hoặc nằm trong danh sách.
    Hỗ trợ ký tự đại diện dạng https://*.vercel.app cho bản preview."""
    o = (origin or "").strip().rstrip("/").lower()
    if not o or o == "null":
        return False
    parts = urlsplit(o)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return False
    if host_header and parts.netloc == host_header.lower():
        return True
    for a in allowed:
        if a == "*":
            return False  # cố ý không hỗ trợ: bridge điều khiển phần cứng
        if "*" in a:
            scheme, _, hostpat = a.partition("://")
            if parts.scheme == scheme and hostpat.startswith("*.") and parts.hostname \
                    and parts.hostname.endswith(hostpat[1:]) and parts.hostname != hostpat[2:]:
                return True
        elif o == a:
            return True
    return False


class NetworkGuard:
    """ASGI middleware ngoài cùng: (1) chặn client ngoài LAN, (2) CORS + preflight + PNA."""

    def __init__(self, app, *, lan_only: bool, allowed_origins: list[str]):
        self.app = app
        self.lan_only = lan_only
        self.allowed = allowed_origins

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)

        client = (scope.get("client") or ("", 0))[0]
        if self.lan_only and not is_private_host(client):
            if scope["type"] == "websocket":
                return await send({"type": "websocket.close", "code": 1008})
            resp = PlainTextResponse("Fotobooth bridge chỉ nhận kết nối từ mạng nội bộ (LAN).", status_code=403)
            return await resp(scope, receive, send)

        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        origin = headers.get("origin", "")

        if scope["type"] == "websocket":
            # Trình duyệt không áp CORS cho WebSocket → phải tự kiểm tra Origin (chống CSWSH).
            if origin and not origin_allowed(origin, self.allowed, headers.get("host", "")):
                return await send({"type": "websocket.close", "code": 1008})
            return await self.app(scope, receive, send)

        if not origin:
            return await self.app(scope, receive, send)

        ok = origin_allowed(origin, self.allowed, headers.get("host", ""))
        cors = {
            "Access-Control-Allow-Origin": origin,
            "Vary": "Origin",
            "Access-Control-Expose-Headers": "X-Correlation-Id, Retry-After",
        }
        if scope["method"] == "OPTIONS" and "access-control-request-method" in headers:
            if not ok:
                return await PlainTextResponse("Origin không được phép", status_code=403)(scope, receive, send)
            cors.update({
                "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
                "Access-Control-Allow-Headers": headers.get("access-control-request-headers") or "Authorization, Content-Type",
                "Access-Control-Max-Age": "600",
                "Vary": "Origin, Access-Control-Request-Headers, Access-Control-Request-Private-Network",
            })
            if headers.get("access-control-request-private-network", "").lower() == "true":
                cors["Access-Control-Allow-Private-Network"] = "true"
            return await Response(status_code=204, headers=cors)(scope, receive, send)

        if not ok:
            return await self.app(scope, receive, send)  # xử lý bình thường nhưng không có header CORS

        async def send_cors(message):
            if message["type"] == "http.response.start":
                hdrs = list(message.get("headers", []))
                for k, v in cors.items():
                    hdrs.append((k.lower().encode(), v.encode()))
                message = {**message, "headers": hdrs}
            await send(message)

        await self.app(scope, receive, send_cors)
