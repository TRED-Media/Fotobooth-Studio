import { useState } from "react";
import { api, ApiError } from "../api";
import { useApp, type Role } from "../store";
import { t } from "../i18n/vi";
import { Icon, Numpad } from "../components/ui";
import { DEMO_PIN } from "../demo";
import BridgeAddress from "../components/BridgeAddress";

const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

export default function Login() {
  const login = useApp((s) => s.loginWithToken);
  const demo = useApp((s) => s.demo);
  const isHost = isLocal || demo;
  const [mode, setMode] = useState<"choose" | "operator" | "expert" | "pair">("choose");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const deviceName = () => (/iPad/.test(navigator.userAgent) ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Trình duyệt");

  async function guest() {
    setBusy(true); setErr("");
    try { const r = await api("/auth/guest", { method: "POST", body: {} }); login(r.token, "guest"); }
    catch (e) { setErr(e instanceof ApiError ? e.message : t.errors.network); setMode("pair"); } finally { setBusy(false); }
  }
  async function pin(role: Role, v: string) {
    setBusy(true); setErr("");
    try { const r = await api("/auth/login", { method: "POST", body: { role, pin: v, device_name: deviceName() } }); login(r.token, role); location.hash = "/home"; }
    catch (e) { setErr(e instanceof ApiError ? e.message : t.errors.network); } finally { setBusy(false); }
  }
  async function pair(code: string) {
    setBusy(true); setErr("");
    try { const r = await api("/auth/pair", { method: "POST", body: { code, device_name: deviceName() } }); login(r.token, r.role); location.hash = "/home"; }
    catch (e) { setErr(e instanceof ApiError ? e.message : t.errors.network); } finally { setBusy(false); }
  }

  return (
    <main style={{ minHeight: "100%", display: "grid", placeItems: "center", padding: "calc(1.5rem + var(--safe-t)) 1.25rem calc(1.5rem + var(--safe-b))" }}>
      <div style={{ width: "min(460px,100%)", display: "grid", gap: "1.5rem" }}>
        <header style={{ textAlign: "center", display: "grid", gap: ".4rem", justifyItems: "center" }}>
          <img src="/icon.svg" width={72} height={72} alt="" />
          <h1>{t.app.name}</h1><p className="muted">{t.app.tagline}</p>
          {demo && <div className="banner info" style={{ textAlign: "left" }}><b>Bản trình diễn trên trình duyệt.</b> Không có máy ảnh/máy in thật, dữ liệu chỉ nằm trong tab này. PIN Vận hành và Chuyên gia: <b>{DEMO_PIN}</b>.</div>}
        </header>
        {mode === "choose" && (
          <div className="card" style={{ display: "grid", gap: ".8rem" }}>
            <h2>{t.login.chooseRole}</h2>
            {isHost && <button className="btn btn-primary" style={{ minHeight: 68 }} onClick={guest} disabled={busy}><Icon name="play" /> {t.login.hostGuest}</button>}
            <button className="btn" style={{ minHeight: 64 }} onClick={() => { setErr(""); setMode("operator"); }}><Icon name="gear" /> {t.login.operatorMode}</button>
            <button className="btn" style={{ minHeight: 64 }} onClick={() => { setErr(""); setMode("expert"); }}><Icon name="lock" /> {t.login.expertMode}</button>
            <button className="btn" style={{ minHeight: 64 }} onClick={() => { setErr(""); setMode("pair"); }}><Icon name="tablet" /> {t.login.pairTitle}</button>
            {err && <div className="banner err" role="alert">{err}</div>}
          </div>
        )}
        {(mode === "operator" || mode === "expert") && (
          <div className="card" style={{ display: "grid", gap: "1rem" }}>
            <div className="row"><button className="btn btn-ghost" onClick={() => setMode("choose")} aria-label={t.common.back}><Icon name="back" /></button><h2>{t.login.enterPin} · {mode === "operator" ? t.login.operatorMode : t.login.expertMode}</h2></div>
            <Numpad length={6} busy={busy} error={err} onSubmit={(v) => pin(mode, v)} />
          </div>
        )}
        {mode === "choose" && (
          <details open={demo || undefined} style={{ display: "grid", gap: ".6rem" }}>
            <summary className="muted" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Kết nối Bridge · đổi địa chỉ máy chủ</summary>
            <BridgeAddress demo={demo} />
          </details>
        )}
        {mode === "pair" && (
          <div className="card" style={{ display: "grid", gap: "1rem" }}>
            <div className="row"><button className="btn btn-ghost" onClick={() => setMode("choose")} aria-label={t.common.back}><Icon name="back" /></button><h2>{t.login.pairTitle}</h2></div>
            <p className="muted">{t.login.pairHint}</p>
            <Numpad length={6} busy={busy} error={err} onSubmit={pair} />
          </div>
        )}
      </div>
    </main>
  );
}
