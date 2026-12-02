import { useState } from "react";
import { api, ApiError } from "../api";
import { useApp, type Role } from "../store";
import { t } from "../i18n/vi";
import { BrandMark, Icon, Numpad } from "../components/ui";
import { DEMO_PIN } from "../demo";
import BridgeAddress from "../components/BridgeAddress";

const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
type Mode = "choose" | "operator" | "expert" | "pair";

function ModeCard({ icon, title, body, onClick, primary, cta, disabled }: { icon: string; title: string; body: string; onClick: () => void; primary?: boolean; cta?: string; disabled?: boolean }) {
  return (
    <button className={`mode-card ${primary ? "primary" : ""}`} onClick={onClick} disabled={disabled}>
      <span className="ico-tile" style={{ width: 84, height: 84, borderRadius: 22 }}><Icon name={icon} size={42} /></span>
      <b style={{ fontSize: "1.35rem", lineHeight: 1.25 }}>{title}</b>
      <span className="muted">{body}</span>
      {cta && <span className="btn btn-primary" style={{ marginTop: "auto", alignSelf: "stretch" }}><Icon name="play" size={20} /> {cta}</span>}
    </button>
  );
}

export default function Login() {
  const login = useApp((s) => s.loginWithToken);
  const demo = useApp((s) => s.demo);
  const toast = useApp((s) => s.toast);
  const isHost = isLocal || demo;
  const [mode, setMode] = useState<Mode>("choose");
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
  const go = (m: Mode) => { setErr(""); setMode(m); };

  return (
    <main style={{ minHeight: "100%", display: "grid", justifyItems: "center", alignContent: "start", padding: "calc(2rem + var(--safe-t)) 1.25rem calc(2rem + var(--safe-b))", overflowY: "auto", height: "100%" }}>
      <div style={{ width: "min(1120px,100%)", display: "grid", gap: "1.6rem" }}>
        <header style={{ textAlign: "center", display: "grid", gap: ".5rem", justifyItems: "center" }}>
          <BrandMark size={88} />
          <h1 style={{ fontSize: "clamp(2.2rem,5vw,3.2rem)" }}>{t.app.name}</h1><p className="muted" style={{ fontSize: "1.1rem" }}>{t.app.tagline}</p>
        </header>
        {demo && <section className="hero-banner" style={{ maxWidth: 900, width: "100%", justifySelf: "center" }}>
          <span className="ico-tile"><Icon name="layers" /></span>
          <div style={{ flex: 1, minWidth: 0, maxWidth: 640 }}><b style={{ fontSize: "1.2rem" }}>Đây là chế độ demo trên trình duyệt</b>
            <p className="muted small">Bạn đang dùng bản mô phỏng (simulation) để trải nghiệm giao diện và luồng vận hành Fotobooth Studio. Không có máy ảnh/máy in thật; dữ liệu chỉ nằm trong tab này.</p></div>
        </section>}

        {mode === "choose" && <>
          <div style={{ textAlign: "center" }}><h2 style={{ fontSize: "1.9rem" }}>{t.login.chooseRole}</h2><p className="muted">Lựa chọn cách sử dụng phù hợp với nhu cầu của bạn.</p></div>
          <div className="mode-grid">
            {isHost && <ModeCard primary icon="play" title={t.login.hostGuest} body="Hiển thị màn hình chụp ảnh cho khách ngay trên thiết bị này." cta={busy ? "Đang mở…" : "Bắt đầu ngay"} onClick={guest} disabled={busy} />}
            <ModeCard icon="clapper" title={t.login.operatorMode} body="Chế độ sử dụng phổ thông, đầy đủ tính năng để vận hành một sự kiện." onClick={() => go("operator")} />
            <ModeCard icon="star" title={t.login.expertMode} body="Dành cho người dùng có kinh nghiệm, tùy chỉnh nâng cao và kiểm soát toàn diện." onClick={() => go("expert")} />
            <ModeCard icon="link" title={t.login.pairTitle} body="Kết nối và đồng bộ với các thiết bị khác trong hệ thống Fotobooth (ví dụ: máy ảnh, máy in, màn hình)." onClick={() => go("pair")} />
          </div>
          {err && <div className="banner err" role="alert" style={{ justifySelf: "center" }}>{err}</div>}
          {demo && <div className="glass row" style={{ justifySelf: "center", padding: ".7rem 1rem", gap: "1rem" }}>
            <Icon name="lock" /><b>Mã PIN vận hành (demo)</b>
            <span className="pill" style={{ fontSize: "1.3rem", letterSpacing: ".3em", padding: ".3rem 1.2rem" }}>{DEMO_PIN}</span>
            <button className="btn btn-sm" onClick={() => { navigator.clipboard?.writeText(DEMO_PIN).then(() => toast("Đã sao chép PIN", "ok")).catch(() => toast("Không sao chép được", "err")); }}><Icon name="copy" size={18} /> Sao chép</button>
          </div>}
          <details open={demo || undefined} style={{ width: "min(760px,100%)", justifySelf: "center" }}>
            <summary className="muted" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", gap: ".5rem" }}><Icon name="wifi" size={18} /> Kết nối Bridge · đổi địa chỉ máy chủ</summary>
            <BridgeAddress demo={demo} />
          </details>
        </>}
        {(mode === "operator" || mode === "expert") && (
          <div className="glass" style={{ display: "grid", gap: "1rem", width: "min(460px,100%)", justifySelf: "center" }}>
            <div className="row"><button className="btn btn-ghost" onClick={() => go("choose")} aria-label={t.common.back}><Icon name="back" /></button><h2>{t.login.enterPin} · {mode === "operator" ? t.login.operatorMode : t.login.expertMode}</h2></div>
            <Numpad length={6} busy={busy} error={err} onSubmit={(v) => pin(mode, v)} />
          </div>
        )}
        {mode === "pair" && (
          <div className="glass" style={{ display: "grid", gap: "1rem", width: "min(460px,100%)", justifySelf: "center" }}>
            <div className="row"><button className="btn btn-ghost" onClick={() => go("choose")} aria-label={t.common.back}><Icon name="back" /></button><h2>{t.login.pairTitle}</h2></div>
            <p className="muted">{t.login.pairHint}</p>
            <Numpad length={6} busy={busy} error={err} onSubmit={pair} />
          </div>
        )}
      </div>
    </main>
  );
}
