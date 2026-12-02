import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type CameraStatus, type EventT } from "../api";
import { t } from "../i18n/vi";
import { Icon, PageHead, useInterval } from "../components/ui";
import { useApp } from "../store";

interface Dash {
  camera: CameraStatus; event: EventT | null; stats: { sessions: number; completed: number; photos: number; prints: number };
  print: { counts: Record<string, number>; paused: boolean; simulated: boolean; printer: string; printers: { name: string; status: string }[] };
  disk_free_gb: number; booth: string; base_url: string;
}
const State = ({ ok, text }: { ok: boolean; text: string }) => <span className="state" style={{ color: ok ? "var(--ok)" : "var(--danger)" }}><span className={`dot ${ok ? "ok" : "bad"}`} />{text}</span>;

export default function Home({ go }: { go: (r: string) => void }) {
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  const toast = useApp((s) => s.toast);
  const load = useCallback(() => api<Dash>("/dashboard").then((x) => { setD(x); setErr(""); }).catch((e) => setErr(e instanceof ApiError ? e.message : t.errors.network)), []);
  useEffect(() => { load(); }, [load]);
  useInterval(load, 5000);

  const startGuest = () => { if (!d?.event) { go("events"); return; } useApp.getState().enterKiosk(false); };
  const runTest = () => { if (!d?.event) { toast(t.home.noEventHint, "err"); return; } useApp.getState().enterKiosk(true); };

  const cam = d?.camera;
  const printerOk = !!d?.print.printers.some((p) => p.status === "ready");
  const unknown = d?.print.counts.unknown ?? 0;
  const sim = !!(cam?.simulated || d?.print.simulated);
  const ev = d?.event;
  return (
    <div className="page">
      <PageHead eyebrow="VẬN HÀNH SỰ KIỆN" title={t.home.title} sub="Điều khiển và giám sát hệ thống Fotobooth" />
      {err && <div className="banner err" role="alert">{err}</div>}
      <section className="glass row" style={{ flexWrap: "wrap", gap: "1rem", padding: "1.1rem 1.3rem" }} aria-label={t.home.currentEvent}>
        <span className="ico-tile"><Icon name="calendar" /></span>
        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div className="eyebrow" style={{ fontSize: ".7rem" }}>SỰ KIỆN HIỆN TẠI</div>
          {ev ? <><b style={{ fontSize: "1.5rem" }}>{ev.name}</b><p className="muted small">{[ev.client, ev.venue, ev.event_date].filter(Boolean).join(" · ")}</p></>
            : <><b style={{ fontSize: "1.3rem" }}>{t.home.noEvent}</b><p className="muted small">{t.home.noEventHint}</p></>}
        </div>
        {ev ? <>
          <button className="btn" onClick={runTest}><Icon name="camera" size={20} /> {t.home.quickTest}</button>
          <button className="btn" onClick={() => go("events/edit:" + ev.id)}><Icon name="edit" size={20} /> {t.common.edit}</button>
          <button className="btn btn-primary" style={{ minHeight: 64, fontSize: "1.2rem", padding: "0 1.8rem" }} onClick={startGuest}><Icon name="play" /> {t.start}</button>
        </> : <button className="btn btn-primary" style={{ minHeight: 60 }} onClick={() => go("events")}><Icon name="plus" /> {t.events.new}</button>}
      </section>
      {unknown > 0 && <button className="banner err" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => go("settings")}>{unknown} {t.home.unknownJobs} →</button>}
      {sim && <section className="hero-banner" aria-label={t.common.sim}>
        <span className="ico-tile"><Icon name="layers" /></span>
        <div style={{ flex: 1, minWidth: 0, maxWidth: 640 }}><h2 style={{ fontSize: "1.5rem" }}>{t.common.sim}</h2>
          <p className="muted small">Đang dùng chế độ mô phỏng. Chế độ này không cần thiết bị thật; cấu hình máy ảnh/máy in thật được hướng dẫn trong DEPLOYMENT.md.</p></div>
        <span className="pill" style={{ position: "relative", zIndex: 1 }}><Icon name="gamepad" size={20} /> {t.common.sim} <Icon name="check" size={16} /></span>
      </section>}
      <section className="grid-3" aria-label={t.home.status}>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="camera" /></span>
          <div className="t" style={{ flex: 1 }}><div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><span className="muted">{t.home.camera}</span><State ok={!!cam?.connected} text={cam?.connected ? "Sẵn sàng" : t.common.disconnected} /></div>
            <b>{cam?.connected ? cam.model : t.common.disconnected}</b>
            <div className="row small" style={{ gap: ".5rem" }}>{cam?.simulated && <span className="pill">{t.common.sim}</span>}{cam?.battery != null && <span className="muted">{t.capture.battery} {cam.battery}%</span>}</div>
            {!cam?.connected && cam?.error && <span style={{ color: "var(--warn)" }} className="small">{cam.error}{cam.hint ? ` — ${cam.hint}` : ""}</span>}</div></div>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="print" /></span>
          <div className="t" style={{ flex: 1 }}><div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><span className="muted">{t.home.printer}</span><State ok={printerOk} text={printerOk ? "Sẵn sàng" : t.common.disconnected} /></div>
            <b>{d?.print.printer || t.common.none}</b>
            <div className="row small" style={{ gap: ".5rem" }}>{d?.print.simulated && <span className="pill">{t.common.sim}</span>}{d?.print.paused && <span className="badge warn">{t.print.paused}</span>}</div></div></div>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="disk" /></span>
          <div className="t" style={{ flex: 1 }}><div className="row" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}><span className="muted">{t.home.disk}</span><State ok={(d?.disk_free_gb ?? 0) > 5} text={(d?.disk_free_gb ?? 0) > 5 ? "Sẵn sàng" : "Sắp đầy"} /></div>
            <b style={{ fontSize: "2.2rem" }}>{d?.disk_free_gb ?? "–"} {t.home.gb}</b></div></div>
      </section>
      <section className="grid-3">
        <div className="glass stat-card"><span className="ico-tile"><Icon name="aperture" /></span><div><div className="lbl">{t.home.sessions}</div><div className="num">{d?.stats.sessions ?? 0}</div><div className="muted small">{d?.stats.completed ?? 0} {t.status.completed.toLowerCase()}</div></div></div>
        <div className="glass stat-card"><span className="ico-tile"><Icon name="images" /></span><div><div className="lbl">{t.home.photos}</div><div className="num">{d?.stats.photos ?? 0}</div></div></div>
        <div className="glass stat-card"><span className="ico-tile"><Icon name="print" /></span><div><div className="lbl">{t.home.prints}</div><div className="num">{d?.stats.prints ?? 0}</div>{ev && <div className="muted small">{t.home.quota}: {ev.config.print_quota_event}</div>}</div></div>
      </section>
    </div>
  );
}
