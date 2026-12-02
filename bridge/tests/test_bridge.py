import io
import json
import sqlite3
import threading
import time

from PIL import Image

from conftest import V


def H(t):
    return {"Authorization": f"Bearer {t}"}


def make_event(env, **cfg):
    r = env.client.post(f"{V}/events", headers=H(env.op), json={"name": "Đám cưới Hạnh & Tuấn", "config": cfg})
    assert r.status_code == 200, r.text
    ev = r.json()
    env.client.post(f"{V}/events/{ev['id']}/activate", headers=H(env.op))
    return ev


def start_session(env, ev, tok=None, test=False):
    r = env.client.post(f"{V}/sessions", headers=H(tok or env.guest), json={"event_id": ev["id"], "is_test": test})
    assert r.status_code == 200, r.text
    return r.json()


def full_session(env, shots=2, **cfg):
    ev = make_event(env, shots_per_session=shots, **cfg)
    s = start_session(env, ev)
    for i in range(shots):
        r = env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": i})
        assert r.status_code == 200, r.text
    return ev, r.json()


# ---------------- Auth & bảo mật ----------------
def test_unauthenticated_blocked(env):
    for path in ("/events", "/camera/status", "/sessions", "/dashboard", "/print-jobs", "/devices"):
        assert env.client.get(V + path).status_code == 401


def test_guest_cannot_use_admin_endpoints(env):
    assert env.client.get(f"{V}/dashboard", headers=H(env.guest)).status_code == 403
    assert env.client.post(f"{V}/events", headers=H(env.guest), json={"name": "x"}).status_code == 403
    assert env.client.get(f"{V}/devices", headers=H(env.guest)).status_code == 403
    assert env.client.post(f"{V}/camera/property", headers=H(env.op), json={"name": "iso", "value": 100}).status_code == 403


def test_guest_token_only_from_loopback(env):
    # TestClient không đến từ loopback → phải bị từ chối
    r = env.client.post(f"{V}/auth/guest")
    assert r.status_code == 401 and r.json()["error"]["code"] == "PAIR_REQUIRED"


def test_wrong_pin_and_rate_limit(env):
    codes = [env.client.post(f"{V}/auth/login", json={"role": "operator", "pin": "999999", "device_name": "x"}).status_code
             for _ in range(7)]
    assert codes[:5] == [401] * 5 and codes[5:] == [429, 429]


def test_pairing_flow_and_revoke(env):
    r = env.client.post(f"{V}/auth/pairing", headers=H(env.op), json={"role": "operator"})
    code = r.json()["code"]
    p = env.client.post(f"{V}/auth/pair", json={"code": code, "device_name": "iPad"})
    assert p.status_code == 200 and p.json()["role"] == "operator"
    tok, did = p.json()["token"], p.json()["device_id"]
    assert env.client.get(f"{V}/dashboard", headers=H(tok)).status_code == 200
    # mã dùng một lần
    assert env.client.post(f"{V}/auth/pair", json={"code": code, "device_name": "x"}).status_code == 401
    # thu hồi → token chết ngay
    assert env.client.delete(f"{V}/devices/{did}", headers=H(env.op)).status_code == 200
    assert env.client.get(f"{V}/dashboard", headers=H(tok)).status_code == 401


def test_expired_token_rejected(env):
    t = env.ctx.auth.guest_token("a")
    env.ctx.db.execute("UPDATE devices SET expires_at=? WHERE id=?", (time.time() - 1, t["device_id"]))
    assert env.client.get(f"{V}/camera/status", headers=H(t["token"])).status_code == 401


def test_pin_not_stored_plain(env):
    v = env.ctx.db.kv_get("pin_operator")
    assert "111111" not in v and ":" in v


def test_structured_error_has_correlation_id(env):
    r = env.client.get(f"{V}/events/khong-co", headers={**H(env.op), "X-Correlation-Id": "abc123"})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND" and r.headers["x-correlation-id"] == "abc123"


# ---------------- Sự kiện ----------------
def test_event_lifecycle_duplicate_export_import(env):
    ev = make_event(env, shots_per_session=3, countdown_s=5)
    assert ev["config"]["shots_per_session"] == 3
    d = env.client.post(f"{V}/events/{ev['id']}/duplicate", headers=H(env.op)).json()
    assert d["name"].endswith("(bản sao)") and d["status"] == "draft"
    exp = env.client.get(f"{V}/events/{ev['id']}/export", headers=H(env.op)).json()
    assert exp["format"] == "fotobooth-event" and exp["frame"]["slots"]
    imp = env.client.post(f"{V}/events/import", headers=H(env.op), json=exp)
    assert imp.status_code == 200 and imp.json()["config"]["shots_per_session"] == 3
    assert env.client.post(f"{V}/events/import", headers=H(env.op), json={"format": "x"}).status_code == 400
    act = env.client.get(f"{V}/events", headers=H(env.guest)).json()["active"]
    assert act["id"] == ev["id"]


def test_event_validation(env):
    assert env.client.post(f"{V}/events", headers=H(env.op), json={"name": "  "}).status_code == 400
    r = env.client.post(f"{V}/events", headers=H(env.op), json={"name": "a", "config": {"countdown_s": 99}})
    assert r.status_code == 400 and "giây" in r.json()["error"]["message"]


# ---------------- Capture / session ----------------
def test_end_to_end_session_original_preserved(env):
    ev, s = full_session(env, shots=2)
    assert s["status"] == "reviewing" and s["shots_done"] == 2
    assert all(c["status"] == "done" and c["source"] == "simulator" for c in s["captures"])
    # file gốc nằm trên đĩa, checksum khớp, và là ảnh gốc (1200x800), không phải live view 960x640
    rows = env.ctx.db.all("SELECT * FROM assets WHERE kind='original'")
    assert len(rows) == 2
    import hashlib
    for a in rows:
        data = env.ctx.store.resolve(a["rel_path"]).read_bytes()
        assert hashlib.sha256(data).hexdigest() == a["sha256"]
        assert Image.open(io.BytesIO(data)).size == (1200, 800) and (a["width"], a["height"]) == (1200, 800)
    # render ghép khung
    r = env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    assert r.status_code == 200
    fin = env.ctx.db.one("SELECT * FROM assets WHERE id=?", (r.json()["render_asset_id"],))
    im = Image.open(env.ctx.store.resolve(fin["rel_path"]))
    assert im.size == (1200, 1800) and im.info["dpi"] == (300, 300) and fin["meta_json"]
    # ảnh gốc không đổi sau render
    for a in rows:
        assert hashlib.sha256(env.ctx.store.resolve(a["rel_path"]).read_bytes()).hexdigest() == a["sha256"]
    assert r.json()["status"] == "ready"
    f = env.client.post(f"{V}/sessions/{s['id']}/finish", headers=H(env.guest)).json()
    assert f["status"] == "completed"
    assert env.ctx.camera.lease_holder is None   # nhả quyền máy ảnh


def test_double_tap_does_not_duplicate_capture(env):
    ev = make_event(env, shots_per_session=2)
    s = start_session(env, ev)
    url = f"{V}/sessions/{s['id']}/capture"
    r1 = env.client.post(url, headers=H(env.guest), json={"shot_index": 0})
    r2 = env.client.post(url, headers=H(env.guest), json={"shot_index": 0})   # bấm lại cùng vị trí
    assert r1.status_code == r2.status_code == 200
    assert len(env.ctx.db.all("SELECT * FROM captures WHERE session_id=? AND status='done'", (s["id"],))) == 1
    assert env.cam._shots == 1   # chỉ chụp 1 lần thật


def test_parallel_capture_requests_only_one_shoots(env):
    ev = make_event(env, shots_per_session=3)
    s = start_session(env, ev)
    env.cam.capture_delay = 0.4
    results = []

    def go():
        results.append(env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest),
                                       json={"shot_index": 0}).status_code)
    ts = [threading.Thread(target=go) for _ in range(5)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert results.count(200) >= 1 and set(results) <= {200, 409}
    assert env.cam._shots == 1
    assert len(env.ctx.db.all("SELECT * FROM captures WHERE status IN ('pending','done')")) == 1


def test_retake_limit_and_original_kept(env):
    ev = make_event(env, shots_per_session=1, retakes_allowed=1)
    s = start_session(env, ev)
    url = f"{V}/sessions/{s['id']}/capture"
    env.client.post(url, headers=H(env.guest), json={"shot_index": 0})
    r = env.client.post(url, headers=H(env.guest), json={"shot_index": 0, "retake": True})
    assert r.status_code == 200
    r = env.client.post(url, headers=H(env.guest), json={"shot_index": 0, "retake": True})
    assert r.status_code == 409 and r.json()["error"]["code"] == "RETAKE_LIMIT"
    # ảnh chụp bị thay vẫn còn trên đĩa (không mất file gốc)
    assert len(env.ctx.db.all("SELECT * FROM assets WHERE kind='original'")) == 2
    assert env.ctx.db.one("SELECT COUNT(*) c FROM captures WHERE status='replaced'")["c"] == 1


def test_camera_failure_marks_failed_and_allows_retry(env):
    ev = make_event(env, shots_per_session=1)
    s = start_session(env, ev)
    env.cam.fail_next = 1
    r = env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0})
    assert r.status_code == 503 and r.json()["error"]["code"] == "CAMERA_AF_FAILED" and r.json()["error"]["hint"]
    r = env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0})
    assert r.status_code == 200 and r.json()["shots_done"] == 1


def test_camera_disconnect_error_then_auto_reconnect(env):
    ev = make_event(env, shots_per_session=1)
    s = start_session(env, ev)
    env.cam.disconnect()
    r = env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0})
    assert r.status_code == 503 and r.json()["error"]["code"] == "CAMERA_DISCONNECTED"
    env.ctx.camera.connect()   # watchdog làm việc này tự động
    assert env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0}).status_code == 200


def test_second_session_blocked_while_camera_leased(env):
    ev = make_event(env)
    start_session(env, ev)
    r = env.client.post(f"{V}/sessions", headers=H(env.op), json={"event_id": ev["id"]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "CAMERA_LEASED"


def test_new_session_from_same_device_supersedes_abandoned(env):
    ev = make_event(env)
    s1 = start_session(env, ev)
    s2 = start_session(env, ev)     # cùng thiết bị khách: phiên cũ bị bỏ dở → tự huỷ, không kẹt máy ảnh
    assert env.ctx.sessions.view(s1["id"])["status"] == "cancelled" and s2["status"] == "capturing"


def test_operator_can_release_abandoned_lease(env):
    ev = make_event(env)
    s1 = start_session(env, ev)
    assert env.client.post(f"{V}/sessions", headers=H(env.op), json={"event_id": ev["id"]}).status_code == 409
    assert env.client.post(f"{V}/camera/release", headers=H(env.guest)).status_code == 403
    assert env.client.post(f"{V}/camera/release", headers=H(env.op)).json()["released"] == s1["id"]
    assert env.client.post(f"{V}/sessions", headers=H(env.op), json={"event_id": ev["id"]}).status_code == 200


def test_state_machine_rejects_invalid_transitions(env):
    ev = make_event(env, shots_per_session=2)
    s = start_session(env, ev)
    assert env.client.post(f"{V}/sessions/{s['id']}/finish", headers=H(env.guest)).status_code == 409   # chưa chụp
    assert env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={}).status_code == 409
    assert env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 5}).status_code == 400
    env.client.post(f"{V}/sessions/{s['id']}/cancel", headers=H(env.guest))
    assert env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0}).status_code == 409


def test_session_uses_config_snapshot(env):
    ev = make_event(env, shots_per_session=2)
    s = start_session(env, ev)
    env.client.patch(f"{V}/events/{ev['id']}", headers=H(env.op), json={"config": {"shots_per_session": 5}})
    got = env.client.get(f"{V}/sessions/{s['id']}", headers=H(env.guest)).json()
    assert got["config"]["shots_per_session"] == 2


def test_crash_recovery_keeps_originals(env, tmp_path):
    ev = make_event(env, shots_per_session=2)
    s = start_session(env, ev)
    env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.guest), json={"shot_index": 0})
    # giả lập crash giữa lúc chụp ảnh 2 + file tạm sót lại
    env.ctx.db.execute("INSERT INTO captures(id,session_id,shot_index,status,created_at,updated_at) VALUES"
                       "('cap_x',?,1,'pending',0,0)", (s["id"],))
    tmp = env.ctx.store.root / "sessions" / s["id"] / ".tmp_abc"
    tmp.write_bytes(b"partial")
    env.ctx.sessions.recover()
    assert not tmp.exists()
    v = env.ctx.sessions.view(s["id"])
    assert v["status"] == "error" and v["shots_done"] == 1
    assert env.ctx.db.one("SELECT status FROM captures WHERE id='cap_x'")["status"] == "failed"


# ---------------- Ảnh ----------------
def test_frame_validation_rejects_bad_slots(env):
    bad = {"name": "x", "definition": {"width_px": 600, "height_px": 600, "slots": [{"x": 500, "y": 0, "w": 400, "h": 100}]}}
    assert env.client.post(f"{V}/frames", headers=H(env.expert), json=bad).status_code == 400
    assert env.client.post(f"{V}/frames", headers=H(env.op), json=bad).status_code == 403


def test_all_builtin_frames_render_exact_pixels(env):
    ev, s = full_session(env, shots=2)
    for f in env.client.get(f"{V}/frames", headers=H(env.op)).json()["frames"]:
        r = env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={"frame_id": f["id"]})
        assert r.status_code == 200, f["name"]
        fin = env.ctx.db.one("SELECT * FROM assets WHERE id=?", (r.json()["render_asset_id"],))
        assert Image.open(env.ctx.store.resolve(fin["rel_path"])).size == (f["width_px"], f["height_px"]), f["name"]


# ---------------- In ----------------
def test_print_flow_idempotent_and_quota(env):
    ev, s = full_session(env, shots=1, print_quota_session=2)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    body = {"copies": 1, "request_id": "req-0001-abc"}
    j1 = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json=body).json()
    j2 = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json=body).json()   # bấm lại
    assert j1["id"] == j2["id"]
    env.ctx.pq.process_pending()
    assert len(env.prn.printed) == 1                       # chỉ gửi 1 lần
    assert env.ctx.db.one("SELECT prints_used FROM sessions WHERE id=?", (s["id"],))["prints_used"] == 1
    j = env.client.get(f"{V}/print-jobs/{j1['id']}", headers=H(env.guest)).json()
    assert j["status"] == "done"
    r = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json={"copies": 2, "request_id": "req-0002-abc"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "QUOTA_SESSION"
    r = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest),
                        json={"copies": 2, "request_id": "req-0003-abc", "staff_pin": "000000"})
    assert r.status_code == 401
    r = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest),
                        json={"copies": 2, "request_id": "req-0004-abc", "staff_pin": "111111"})
    assert r.status_code == 200


def test_print_failure_definite_is_error_and_retryable(env):
    ev, s = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    env.prn.online = False
    j = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json={"copies": 1, "request_id": "r-12345678"}).json()
    env.ctx.pq.process_pending()
    j = env.ctx.pq.get(j["id"])
    assert j["status"] == "error" and "offline" in j["error"]
    # booth vẫn trả ảnh digital: session hoàn tất được dù máy in lỗi
    assert env.client.post(f"{V}/sessions/{s['id']}/finish", headers=H(env.guest)).json()["status"] == "completed"
    env.prn.online = True
    assert env.client.post(f"{V}/print-jobs/{j['id']}/retry", headers=H(env.op), json={}).status_code == 200
    env.ctx.pq.process_pending()
    assert env.ctx.pq.get(j["id"])["status"] == "done" and len(env.prn.printed) == 1


def test_unknown_print_result_never_auto_retried(env):
    ev, s = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    env.prn.unknown_next = 1
    j = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json={"copies": 1, "request_id": "r-87654321"}).json()
    env.ctx.pq.process_pending()
    env.ctx.pq.process_pending()
    assert env.ctx.pq.get(j["id"])["status"] == "unknown" and env.prn.printed == []
    r = env.client.post(f"{V}/print-jobs/{j['id']}/retry", headers=H(env.op), json={"confirmed": False})
    assert r.status_code == 409 and r.json()["error"]["code"] == "PRINT_NEEDS_CONFIRM"
    assert env.client.post(f"{V}/print-jobs/{j['id']}/retry", headers=H(env.op), json={"confirmed": True}).status_code == 200


def test_restart_turns_spooling_into_unknown(env):
    ev, s = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    j = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json={"copies": 1, "request_id": "r-restart01"}).json()
    env.ctx.db.execute("UPDATE print_jobs SET status='spooling' WHERE id=?", (j["id"],))
    env.ctx.pq.recover()
    assert env.ctx.pq.get(j["id"])["status"] == "unknown"
    env.ctx.pq.process_pending()
    assert env.prn.printed == []     # không tự in lại


def test_pause_resume_queue_and_cancel(env):
    ev, s = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    env.ctx.pq.start()    # worker thật chạy ở test này
    env.client.post(f"{V}/print-queue/pause", headers=H(env.op), json={"paused": True})
    j = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.guest), json={"copies": 1, "request_id": "r-pause0001"}).json()
    time.sleep(0.8)
    assert env.ctx.pq.get(j["id"])["status"] == "queued" and env.prn.printed == []
    assert env.client.post(f"{V}/print-jobs/{j['id']}/cancel", headers=H(env.op)).json()["status"] == "cancelled"


def test_test_session_does_not_count_quota(env):
    ev = make_event(env, shots_per_session=1, print_quota_session=0, print_quota_event=0)
    s = start_session(env, ev, tok=env.op, test=True)
    env.client.post(f"{V}/sessions/{s['id']}/capture", headers=H(env.op), json={"shot_index": 0})
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.op), json={})
    r = env.client.post(f"{V}/sessions/{s['id']}/print", headers=H(env.op), json={"copies": 1, "request_id": "r-testrun1"})
    assert r.status_code == 200 and r.json()["is_test"] == 1
    assert env.client.post(f"{V}/sessions", headers=H(env.guest), json={"event_id": ev["id"], "is_test": True}).status_code in (403, 409)


# ---------------- Gallery / QR / file ----------------
def test_gallery_token_access_and_isolation(env):
    ev, s = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s['id']}/render", headers=H(env.guest), json={})
    tok = s["gallery_token"]
    assert env.client.get(f"/g/{tok}").status_code == 404           # chưa hoàn tất → chưa lộ
    env.client.post(f"{V}/sessions/{s['id']}/finish", headers=H(env.guest))
    page = env.client.get(f"/g/{tok}")
    assert page.status_code == 200 and "Tải ảnh về" in page.text and "Cảm ơn" in page.text
    fin = env.ctx.db.one("SELECT id FROM assets WHERE kind='final'")["id"]
    assert env.client.get(f"/g/{tok}/a/{fin}?dl=1").headers["content-disposition"].startswith("attachment")
    orig = env.ctx.db.one("SELECT id FROM assets WHERE kind='original'")["id"]
    assert env.client.get(f"/g/{tok}/a/{orig}").status_code == 404   # ảnh gốc không công khai
    assert env.client.get("/g/token-sai").status_code == 404
    # session khác không xem được asset của session này
    ev2, s2 = full_session(env, shots=1)
    env.client.post(f"{V}/sessions/{s2['id']}/finish", headers=H(env.guest))
    assert env.client.get(f"/g/{s2['gallery_token']}/a/{fin}").status_code == 404


def test_original_asset_requires_operator(env):
    ev, s = full_session(env, shots=1)
    orig = env.ctx.db.one("SELECT id FROM assets WHERE kind='original'")["id"]
    assert env.client.get(f"{V}/assets/{orig}", headers=H(env.guest)).status_code == 403
    assert env.client.get(f"{V}/assets/{orig}", headers=H(env.op)).status_code == 200
    assert env.client.get(f"{V}/assets/{orig}").status_code == 401
    assert env.client.get(f"{V}/assets/{orig}?t={env.op}").status_code == 200     # cho thẻ <img>


def test_path_traversal_blocked(env):
    import pytest
    with pytest.raises(ValueError):
        env.ctx.store.resolve("../../etc/passwd")
    assert env.client.get("/fonts/../../etc/passwd").status_code in (404, 400)
    assert env.client.get(f"{V}/assets/..%2f..%2fetc%2fpasswd", headers=H(env.op)).status_code == 404


def test_qr_png(env):
    r = env.client.get(f"{V}/qr.png", params={"data": "http://x/g/abc"}, headers=H(env.guest))
    assert r.status_code == 200 and r.content[:4] == b"\x89PNG"


# ---------------- Hạ tầng ----------------
def test_liveview_and_status_labeled_simulator(env):
    st = env.client.get(f"{V}/camera/status", headers=H(env.guest)).json()
    assert st["simulated"] is True and st["connected"] is True
    r = env.client.get(f"{V}/camera/liveview.jpg", headers=H(env.guest))
    assert r.status_code == 200 and Image.open(io.BytesIO(r.content)).size == (960, 640)


def test_diagnostics_and_dashboard(env):
    d = env.client.get(f"{V}/diagnostics", headers=H(env.op)).json()
    assert d["simulated"] == {"camera": True, "printer": True} and {c["id"] for c in d["checks"]} >= {"camera", "printer", "disk"}
    full_session(env, shots=1)
    db = env.client.get(f"{V}/dashboard", headers=H(env.op)).json()
    assert db["stats"]["sessions"] == 1 and db["stats"]["photos"] == 1


def test_schema_migration_idempotent(env):
    from fotobooth.db import Database
    v = env.ctx.db.schema_version()
    db2 = Database(env.settings.db_path)
    assert db2.schema_version() == v == 1
    db2.close()


def test_unique_active_capture_constraint(env):
    import pytest
    ev = make_event(env)
    s = start_session(env, ev)
    env.ctx.db.execute("INSERT INTO captures(id,session_id,shot_index,status,created_at,updated_at) VALUES('a',?,0,'pending',0,0)", (s["id"],))
    with pytest.raises(sqlite3.IntegrityError):
        env.ctx.db.execute("INSERT INTO captures(id,session_id,shot_index,status,created_at,updated_at) VALUES('b',?,0,'done',0,0)", (s["id"],))


def test_no_secrets_in_responses(env):
    t = json.dumps(env.client.get(f"{V}/devices", headers=H(env.op)).json())
    assert "token" not in t.lower() or "token_hash" not in t
    assert "pin" not in t.lower()
