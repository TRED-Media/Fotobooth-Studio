import { useCallback, useEffect, useRef, useState } from "react";
import { api, withToken, type CameraStatus, type EventT, type Frame, type Session } from "../api";
import { t } from "../i18n/vi";
import { Field, Icon, LiveView, PageHead, useInterval } from "../components/ui";
import { errText, useApp } from "../store";

interface Dash { event: EventT | null }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function CaptureStudio() {
  const role = useApp((s) => s.role); const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<CameraStatus | null>(null);
  const [ev, setEv] = useState<EventT | null>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [caps, setCaps] = useState<{ props: Record<string, (string | number)[]> } | null>(null);
  const [recent, setRecent] = useState<{ id: string; asset: string }[]>([]);
  const [mirror, setMirror] = useState(true);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0); const [flash, setFlash] = useState(0); const [stage, setStage] = useState("");
  const stripRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api<CameraStatus>("/camera/status").then(setSt).catch(() => 0);
    api<Dash>("/dashboard").then((d) => setEv(d.event)).catch(() => 0);
  }, []);
  const loadRecent = useCallback(() => api("/sessions").then((r) => {
    const out: { id: string; asset: string }[] = [];
    for (const s of r.sessions as Session[]) for (const c of s.captures) if (c.preview_asset_id) out.push({ id: c.id, asset: c.preview_asset_id });
    setRecent(out.slice(0, 24));
  }).catch(() => 0), []);
  useEffect(() => { load(); loadRecent(); api("/camera/capabilities").then(setCaps).catch(() => 0); api("/frames").then((r) => setFrames(r.frames)).catch(() => 0); }, [load, loadRecent]);
  useInterval(load, 4000);

  async function setProp(name: string, value: string | number) { try { await api("/camera/property", { body: { name, value } }); toast("Đã đặt " + name, "ok"); } catch (e) { toast(errText(e), "err"); } }
  async function release() { try { await api("/camera/release", { body: {} }); toast("Đã giải phóng máy ảnh", "ok"); load(); } catch (e) { toast(errText(e), "err"); } }
  async function reconnect() { try { await api("/camera/connect", { body: {} }); load(); } catch (e) { toast(errText(e), "err"); } }
  async function patchEvent(cfg: Record<string, unknown>) {
    if (!ev) return;
    try { const r = await api<EventT>(`/events/${ev.id}`, { method: "PATCH", body: { config: { ...ev.config, ...cfg } } }); setEv(r); toast("Đã lưu thiết lập", "ok"); }
    catch (e) { toast(errText(e), "err"); }
  }

  /** Chụp thật qua phiên chạy thử: đếm ngược → chụp từng ảnh → ghép khung → hoàn tất (không tính hạn mức in). */
  async function shoot() {
    if (!ev) { toast(t.home.noEventHint, "err"); return; }
    if (busy) return; setBusy(true);
    let sid = "";
    try {
      let s = await api<Session>("/sessions", { body: { event_id: ev.id, is_test: true } }); sid = s.id;
      for (let i = 0; i < s.config.shots_per_session; i++) {
        setStage(`Ảnh ${i + 1}/${s.config.shots_per_session}`);
        for (let c = s.config.countdown_s; c > 0; c--) { setCount(c); await sleep(1000); }
        setCount(0); setFlash((f) => f + 1);
        s = await api<Session>(`/sessions/${sid}/capture`, { body: { shot_index: i } });
      }
      setStage("Đang ghép khung…");
      await api(`/sessions/${sid}/render`, { body: {} }); await api(`/sessions/${sid}/finish`, { body: {} });
      toast("Đã chụp xong, ảnh nằm trong Thư viện (phiên chạy thử)", "ok");
    } catch (e) {
      toast(errText(e), "err");
      if (sid) api(`/sessions/${sid}/cancel`, { body: {} }).catch(() => 0);
    } finally { setBusy(false); setCount(0); setStage(""); load(); loadRecent(); }
  }

  const labels: Record<string, string> = { iso: t.capture.iso, aperture: t.capture.aperture, shutter: t.capture.shutter };
  const cfg = ev?.config;
  const sel = (label: string, icon: string, value: string | number | undefined, opts: [string | number, string][], onChange: (v: string) => void, disabled?: boolean) => (
    <label className="qs"><span className="row" style={{ gap: ".5rem", flexWrap: "nowrap" }}><Icon name={icon} size={22} /><span className="small muted">{label}</span></span>
      <select className="input" disabled={disabled || !ev} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
        {value === undefined && <option value="">—</option>}{opts.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}</select></label>
  );
  return (
    <div className="page">
      <PageHead eyebrow="VẬN HÀNH SỰ KIỆN" title={t.nav.capture} sub="Xem trực tiếp, chụp ảnh hoặc quay video cho sự kiện" />
      {st && !st.connected && <div className="banner err" role="alert">{st.error || t.common.disconnected}{st.hint ? ` — ${st.hint}` : ""} <button className="btn btn-sm" style={{ marginLeft: ".6rem" }} onClick={reconnect}>{t.common.retry}</button></div>}
      {(st as any)?.lease && <div className="banner">Máy ảnh đang được một phiên chụp giữ. <button className="btn btn-sm" style={{ marginLeft: ".6rem" }} onClick={release}>Giải phóng máy ảnh</button></div>}

      <section className="glass row" style={{ padding: "1rem 1.3rem", gap: "1rem" }}>
        <span className="ico-tile"><Icon name="calendar" /></span>
        <div style={{ flex: "1 1 240px", minWidth: 0 }}><div className="eyebrow" style={{ fontSize: ".7rem" }}>SỰ KIỆN ĐANG HOẠT ĐỘNG</div>
          <b style={{ fontSize: "1.3rem" }}>{ev?.name ?? t.home.noEvent}</b>{ev && <p className="muted small">{[ev.client, ev.venue, ev.event_date].filter(Boolean).join(" · ")}</p>}</div>
        <div style={{ flex: "0 1 320px", minWidth: 220 }}><div className="eyebrow" style={{ fontSize: ".7rem", marginBottom: ".3rem" }}>CHẾ ĐỘ GHI HÌNH</div>
          <div className="seg" style={{ width: "100%" }} role="group" aria-label="Chế độ ghi hình">
            <button aria-pressed="true" style={{ flex: 1 }}><Icon name="camera" size={20} /> Chụp ảnh</button>
            <button aria-pressed="false" disabled title={t.capture.videoNA} style={{ flex: 1, opacity: .5 }}><Icon name="video" size={20} /> Quay video</button></div></div>
      </section>

      <div className="cap-grid">
        <section className="glass" style={{ padding: ".6rem" }}>
          <div className={`lv ${mirror ? "mirror" : ""}`} style={{ aspectRatio: "3/2", height: "auto", borderRadius: 18 }}>
            {st?.connected ? <LiveView alt={t.capture.live} /> : <span className="muted">{t.capture.noLive}</span>}
            <span className="pill live"><i /> LIVE</span>
            {st?.simulated && <span className="pill" style={{ position: "absolute", top: 14, left: 96 }}>{t.common.sim}</span>}
            <button className="icon-btn" style={{ position: "absolute", top: 12, right: 12, width: 44, height: 44 }} aria-label="Lật gương" aria-pressed={mirror} onClick={() => setMirror(!mirror)}><Icon name="expand" size={20} /></button>
            {count > 0 && <div className="countdown" aria-live="assertive"><span key={count}>{count}</span></div>}
            {flash > 0 && <div key={flash} className="flash" />}
            {stage && <span className="pill" style={{ position: "absolute", bottom: 14, left: 14 }}>{stage}</span>}
          </div>
        </section>
        <aside style={{ display: "grid", gap: "1rem", alignContent: "start" }}>
          <section className="glass" style={{ display: "grid", gap: ".6rem" }}>
            <div className="row"><Icon name="camera" /><h2>Thiết bị máy ảnh</h2></div>
            <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}><div className="t" style={{ display: "grid", gap: ".3rem" }}>
              <b style={{ fontSize: "1.3rem" }}>{st?.model || t.common.disconnected}</b>
              <span className={`pill ${st?.connected ? "ok" : ""}`} style={{ justifySelf: "start" }}><span className={`dot ${st?.connected ? "ok" : "bad"}`} />{st?.connected ? "Sẵn sàng" : t.common.disconnected}</span></div></div>
            <div className="row small" style={{ gap: ".6rem" }}><Icon name="activity" size={18} /> Pin: {st?.battery != null ? st.battery + "%" : "—"}</div>
            <div className="row small" style={{ gap: ".6rem" }}><Icon name="wifi" size={18} /> Kết nối: {st?.driver ?? "—"}{st?.simulated ? " (mô phỏng)" : ""}</div>
            <div className="row small" style={{ gap: ".6rem" }}><Icon name="sliders" size={18} /> Còn lại: {st?.shots_available ?? "—"} ảnh</div>
          </section>
          <section className="glass" style={{ display: "grid", gap: ".7rem" }}>
            <div className="row"><Icon name="sliders" /><h2>Thiết lập nhanh</h2></div>
            <div className="qs-grid">
              {sel("Hẹn giờ", "timer", cfg?.countdown_s, Array.from({ length: 10 }, (_, i) => [i + 1, `${i + 1} giây`] as [number, string]), (v) => patchEvent({ countdown_s: Number(v) }))}
              {sel("Số ảnh", "layers", cfg?.shots_per_session, Array.from({ length: 8 }, (_, i) => [i + 1, `${i + 1} ảnh`] as [number, string]), (v) => patchEvent({ shots_per_session: Number(v) }))}
            </div>
            <div className="qs-grid3">
              {sel("Chọn mẫu", "frame", cfg?.frame_id ?? "", [["", "Mặc định"], ...frames.map((f) => [f.id, f.name] as [string, string])], (v) => patchEvent({ frame_id: v || null }))}
              {sel("Làm đẹp", "sparkle", "off", [["off", "Sắp có"]], () => 0, true)}
              {sel("Bộ lọc màu", "aperture", "off", [["off", "Sắp có"]], () => 0, true)}
            </div>
          </section>
        </aside>
      </div>

      <div className="row" style={{ justifyContent: "center", gap: "1rem" }}>
        <button className="btn" style={{ minHeight: 64 }} onClick={() => setAdv(!adv)} aria-expanded={adv}><Icon name="sliders" size={22} /> Cài đặt nâng cao</button>
        <button className="btn btn-primary" style={{ minHeight: 76, minWidth: 240, fontSize: "1.3rem" }} onClick={shoot} disabled={busy || !st?.connected || !ev}><Icon name="camera" size={28} /> {busy ? "Đang chụp…" : "Chụp ảnh"}</button>
        <button className="btn" style={{ minHeight: 76, minWidth: 220, fontSize: "1.2rem" }} disabled title={t.capture.videoNA}><Icon name="video" size={26} /> Quay video <small className="muted">· {t.common.soon}</small></button>
      </div>

      {adv && <section className="glass" style={{ display: "grid", gap: ".8rem" }}>
        <h2>{t.capture.props}</h2>
        {role !== "expert" && <p className="banner info">{t.capture.expertOnly}</p>}
        <p className="muted small">{t.capture.propsHint}</p>
        <div className="qs-grid3">
          {Object.entries(caps?.props ?? {}).map(([k, vals]) => (
            <Field key={k} label={labels[k] ?? k}><select className="input" disabled={role !== "expert"} onChange={(e) => setProp(k, e.target.value)} defaultValue="">
              <option value="" disabled>—</option>{vals.map((v) => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</select></Field>
          ))}
        </div>
      </section>}

      <section className="glass row" style={{ flexWrap: "nowrap", gap: "1rem" }} aria-label="Ảnh vừa chụp">
        <span className="ico-tile"><Icon name="images" /></span>
        <div style={{ flex: "none", maxWidth: 180 }}><b style={{ fontSize: "1.15rem" }}>Ảnh vừa chụp ({recent.length})</b><p className="muted small">Các ảnh gần nhất trong sự kiện</p></div>
        <div ref={stripRef} className="strip">
          {recent.length === 0 && <span className="muted small">Chưa có ảnh. Bấm “Chụp ảnh”.</span>}
          {recent.map((r, i) => <img key={r.id} className={i === 0 ? "first" : ""} alt={`Ảnh ${i + 1}`} loading="lazy" src={withToken(`/api/v1/assets/${r.asset}`)} />)}
        </div>
        <button className="icon-btn" aria-label="Cuộn" onClick={() => stripRef.current?.scrollBy({ left: 320, behavior: "smooth" })}><Icon name="chevronr" /></button>
      </section>
    </div>
  );
}
