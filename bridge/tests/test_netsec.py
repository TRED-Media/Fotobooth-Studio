import ssl
import subprocess
import sys
import threading
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from fotobooth.app import create_app
from fotobooth.camera.simulator import SimulatorCamera
from fotobooth.config import load_settings
from fotobooth.netsec import is_private_host, origin_allowed, parse_origins
from fotobooth.printing.drivers import SimulatedPrinter

V = "/api/v1"
VERCEL = "https://fotobooth-lac.vercel.app"


def test_private_host_classification():
    for h in ("127.0.0.1", "::1", "192.168.1.5", "10.0.0.7", "172.16.4.2", "169.254.1.1", "100.100.1.1", "::ffff:192.168.0.9", "fe80::1%eth0", "fd12::1"):
        assert is_private_host(h), h
    for h in ("8.8.8.8", "172.32.0.1", "2001:4860:4860::8888", "example.com", "", "testclient"):
        assert not is_private_host(h), h


def test_origin_matching():
    allowed = parse_origins("https://fotobooth-lac.vercel.app/, https://*.vercel.app ,http://localhost:5173")
    assert origin_allowed(VERCEL, allowed)
    assert origin_allowed("https://fotobooth-git-x.vercel.app", allowed)
    assert not origin_allowed("https://vercel.app", allowed)          # wildcard không khớp apex
    assert not origin_allowed("http://fotobooth-lac.vercel.app", allowed)  # sai scheme
    assert not origin_allowed("https://evil.com", allowed)
    assert not origin_allowed("null", allowed)
    assert not origin_allowed("https://x.com", ["*"])                  # '*' bị từ chối có chủ đích
    assert origin_allowed("http://192.168.1.9:8080", [], host_header="192.168.1.9:8080")  # cùng nguồn


def test_preflight_allows_vercel_and_private_network(env):
    r = env.client.options(f"{V}/auth/login", headers={
        "Origin": VERCEL, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type", "Access-Control-Request-Private-Network": "true"})
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == VERCEL
    assert r.headers["access-control-allow-private-network"] == "true"
    assert "authorization" in r.headers["access-control-allow-headers"].lower()
    assert "Origin" in r.headers["vary"]


def test_preflight_rejects_unknown_origin(env):
    r = env.client.options(f"{V}/health", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert r.status_code == 403
    assert "access-control-allow-origin" not in r.headers


def test_cors_header_on_real_response_only_for_allowed(env):
    ok = env.client.get(f"{V}/health", headers={"Origin": VERCEL})
    assert ok.headers["access-control-allow-origin"] == VERCEL
    bad = env.client.get(f"{V}/health", headers={"Origin": "https://evil.example"})
    assert bad.status_code == 200 and "access-control-allow-origin" not in bad.headers


def test_cors_headers_also_on_error_responses(env):
    r = env.client.get(f"{V}/auth/me", headers={"Origin": VERCEL})
    assert r.status_code == 401 and r.headers["access-control-allow-origin"] == VERCEL


def test_lan_only_blocks_public_clients(tmp_path):
    def mk(sub):
        s = load_settings({"data_dir": str(tmp_path / sub), "web_dist": str(tmp_path / "x"), "print_worker": False, "lan_only": True})
        return create_app(s, SimulatorCamera(), SimulatedPrinter(seconds=0))
    with TestClient(mk("a"), client=("8.8.8.8", 5000)) as pub:
        assert pub.get(f"{V}/health").status_code == 403
    with TestClient(mk("b"), client=("192.168.1.50", 5000)) as lan:
        assert lan.get(f"{V}/health").status_code == 200


def test_websocket_requires_token_and_streams_status(env):
    with pytest.raises(WebSocketDisconnect):
        with env.client.websocket_connect(f"{V}/ws"):
            pass
    with env.client.websocket_connect(f"{V}/ws?t={env.op}", headers={"origin": VERCEL}) as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello" and hello["role"] == "operator"
        st = ws.receive_json()
        assert st["type"] == "status" and "camera" in st and "print" in st
        ws.send_text("ping")
        assert ws.receive_json()["type"] in ("pong", "status")


def test_websocket_rejects_foreign_origin(env):
    with pytest.raises(WebSocketDisconnect):
        with env.client.websocket_connect(f"{V}/ws?t={env.op}", headers={"origin": "https://evil.example"}):
            pass


def test_net_info(env):
    j = env.client.get(f"{V}/net").json()
    assert j["tls"] is False and j["ws"] == f"{V}/ws" and j["base_url"].startswith("http://")


def test_make_cert_and_real_https_server(tmp_path):
    """Tạo CA + chứng chỉ, chạy uvicorn thật với TLS, gọi HTTPS và WSS bằng CA vừa tạo."""
    from fotobooth.tools.make_cert import make
    import socket
    import uvicorn
    r = make(tmp_path / "tls", ["192.168.77.5", "booth.local"])
    assert "192.168.77.5" in r["sans"] and "booth.local" in r["sans"]
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    st = load_settings({"data_dir": str(tmp_path / "d"), "web_dist": str(tmp_path / "x"), "print_worker": False,
                        "tls_cert": str(r["cert"]), "tls_key": str(r["key"]), "port": port, "host": "127.0.0.1"})
    app = create_app(st, SimulatorCamera(), SimulatedPrinter(seconds=0))
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, ssl_certfile=st.tls_cert, ssl_keyfile=st.tls_key, log_level="error"))
    th = threading.Thread(target=server.run, daemon=True); th.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.1)
        assert server.started
        resp = httpx.get(f"https://127.0.0.1:{port}/api/v1/health", verify=ssl.create_default_context(cafile=str(r["ca"])))
        assert resp.status_code == 200
        with pytest.raises(Exception):  # không có CA → bị từ chối (đúng với thiết bị chưa cài chứng chỉ)
            httpx.get(f"https://127.0.0.1:{port}/api/v1/health")
        info = httpx.get(f"https://127.0.0.1:{port}/api/v1/net", verify=ssl.create_default_context(cafile=str(r["ca"]))).json()
        assert info["tls"] is True and info["base_url"].startswith("https://")
        import websockets.sync.client as wsc
        ctx = ssl.create_default_context(cafile=str(r["ca"]))
        tok = app.state.ctx.auth.guest_token("t")["token"]
        with wsc.connect(f"wss://127.0.0.1:{port}/api/v1/ws?t={tok}", ssl=ctx, origin="https://fotobooth-lac.vercel.app") as w:
            import json
            assert json.loads(w.recv(timeout=5))["type"] == "hello"
    finally:
        server.should_exit = True
        th.join(timeout=5)


def test_dotenv_loader_does_not_override_real_env(tmp_path, monkeypatch):
    from fotobooth.config import load_dotenv
    f = tmp_path / ".env"
    f.write_text('# comment\nFB_BOOTH_NAME="Booth Env"\nFB_PORT=9999\nOTHER=1\n', encoding="utf-8")
    monkeypatch.delenv("FB_BOOTH_NAME", raising=False)
    monkeypatch.setenv("FB_PORT", "7777")
    monkeypatch.delenv("OTHER", raising=False)
    assert load_dotenv(f) == [f]
    import os
    assert os.environ["FB_BOOTH_NAME"] == "Booth Env"   # nạp từ file
    assert os.environ["FB_PORT"] == "7777"              # biến môi trường thật thắng file
    assert "OTHER" not in os.environ                    # chỉ nhận FB_*
    monkeypatch.delenv("FB_BOOTH_NAME", raising=False)
