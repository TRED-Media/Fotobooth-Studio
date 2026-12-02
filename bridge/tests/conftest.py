import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fotobooth.app import create_app  # noqa: E402
from fotobooth.camera.simulator import SimulatorCamera  # noqa: E402
from fotobooth.config import load_settings  # noqa: E402
from fotobooth.printing.drivers import SimulatedPrinter  # noqa: E402

V = "/api/v1"


class Env:
    pass


@pytest.fixture()
def env(tmp_path):
    s = load_settings({"data_dir": str(tmp_path), "web_dist": str(tmp_path / "nodist"), "print_worker": False, "lan_only": False})
    cam, prn = SimulatorCamera(capture_size=(1200, 800)), SimulatedPrinter(seconds=0)
    cam.capture_delay = 0.02
    app = create_app(s, cam, prn)
    with TestClient(app) as c:
        e = Env()
        e.client, e.app, e.cam, e.prn, e.ctx, e.settings = c, app, cam, prn, app.state.ctx, s
        e.ctx.auth.set_pin("operator", "111111")
        e.ctx.auth.set_pin("expert", "222222")
        e.op = e.login("operator", "111111")
        e.expert = e.login("expert", "222222")
        e.guest = e.ctx.auth.guest_token("khach")["token"]
        yield e


def _login(self, role, pin):
    r = self.client.post(f"{V}/auth/login", json={"role": role, "pin": pin, "device_name": "test"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


Env.login = _login
Env.h = lambda self, tok: {"Authorization": f"Bearer {tok}"}
