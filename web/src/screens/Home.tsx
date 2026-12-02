import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type CameraStatus, type EventT } from "../api";
import { t } from "../i18n/vi";
import { Icon, SimBadge, StatusDot, useInterval } from "../components/ui";
import { errText, useApp } from "../store";

interface Dash {
  camera: CameraStatus; event: EventT | null; stats: { sessions: number; completed: number; photos: number; prints: number };
  print: { counts: Record<string, number>; paused: boolean; simulated: boolean; printer: string; printers: { name: string; status: string }[] };
  disk_free_gb: number; booth: string; base_url: string;
}

export default function Home({ go }: { go: (r: string) => void }) {
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  const toast = useApp((s) => s.toast);
  const load = useCallback(() => api<Dash>("/dashboard").then((x) => { setD(x); setErr(""); }).catch((e) => setErr(e instanceof ApiError ? e.message : t.errors.network)), []);
  useEffect(() => { load(); }, [load]);
  useInterval(load, 5000);
  const [diag, setDiag] = useState<{ id: string; name: string; ok: boolean; detail: string }[] | null>(null);

  async function startGuest() { if (!d?.event) { go("events"); return; } useApp.getState().enterKiosk(false); }
  async function runTest() { if (!d?.event) { toast(t.home.noEventHint, "err"); return; } useApp.getState().enterKiosk(true); }
  async function check() { try { setDiag((await api("/diagnostics")).checks); } catch (e) { toast(errText(e), "err"); } }

  const cam = d?.camera;
  const printerOk = d?.print.printers.some((p) => p.status === "ready");
  const unknown = d?.print.counts.unknown ?? 0;
  return (
    <div className="page">
      <div className="page-head"><div><h1>{t.home.title}</h1><p className="muted">{d?.booth}</p></div>
        <button className="btn btn-primary" style={{ minHeight: 64, fontSize: "1.15rem" }} onClick={startGuest}><Icon name="play" /> {t.start}</button></div>
      {err && <div className="banner err" role="alert">{err}</div>}
      {(cam?.simulated || d?.print.simulated) && <div className="banner info">{t.settings.sim}. {t.settings.simHint}</div>}
      {unknown > 0 && <button className="banner err" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => go("settings")}>{unknown} {t.home.unknownJobs} →</button>}
      <section className="card" aria-labelledby="ev"><h2 id="ev" style={{ marginBottom: ".6rem" }}>{t.home.currentEvent}</h2>
        {d?.event ? (
          <div className="row"><div><b style={{ fontSize: "1.2rem" }}>{d.event.name}</b><p className="muted small">{[d.event.client, d.event.venue, d.event.event_date].filter(Boolean).join(" · ")}</p></div>
            <span className="spacer" /><button className="btn" onClick={runTest}>{t.home.quickTest}</button><button className="btn" onClick={() => go("events")}>{t.common.edit}</button></div>
        ) : <div className="row"><div><b>{t.home.noEvent}</b><p className="muted">{t.home.noEventHint}</p></div><span className="spacer" /><button className="btn btn-primary" onClick={() => go("events")}>{t.events.new}</button></div>}
      </section>
      <section className="grid-auto" aria-label={t.home.status}>
        <div className="card stat"><span className="row"><StatusDot ok={!!cam?.connected} /> {t.home.camera}</span><b style={{ fontSize: "1.2rem" }}>{cam?.connected ? cam.model : t.common.disconnected}</b>
          <span><SimBadge show={!!cam?.simulated} /> {cam?.battery != null && `${t.capture.battery} ${cam.battery}%`}</span>{!cam?.connected && cam?.error && <span style={{ color: "var(--warn)" }}>{cam.error}{cam.hint ? ` — ${cam.hint}` : ""}</span>}</div>
        <div className="card stat"><span className="row"><StatusDot ok={!!printerOk} /> {t.home.printer}</span><b style={{ fontSize: "1.2rem" }}>{d?.print.printer || t.common.none}</b>
          <span><SimBadge show={!!d?.print.simulated} /> {d?.print.paused ? t.print.paused : ""}</span></div>
        <div className="card stat"><span className="row"><StatusDot ok={(d?.disk_free_gb ?? 0) > 5} warn /> {t.home.disk}</span><b>{d?.disk_free_gb ?? "–"} {t.home.gb}</b></div>
        <div className="card stat"><span>{t.home.sessions}</span><b>{d?.stats.sessions ?? 0}</b><span>{d?.stats.completed ?? 0} {t.status.completed.toLowerCase()}</span></div>
        <div className="card stat"><span>{t.home.photos}</span><b>{d?.stats.photos ?? 0}</b></div>
        <div className="card stat"><span>{t.home.prints}</span><b>{d?.stats.prints ?? 0}</b>{d?.event && <span>{t.home.quota}: {d.event.config.print_quota_event}</span>}</div>
      </section>
      <section className="card"><div className="row"><h2>{t.settings.diag}</h2><span className="spacer" /><button className="btn" onClick={check}><Icon name="refresh" /> {t.home.checkAll}</button></div>
        {diag && <ul style={{ listStyle: "none", padding: 0, margin: ".8rem 0 0", display: "grid", gap: ".5rem" }}>{diag.map((c) => <li key={c.id} className="row"><StatusDot ok={c.ok} /><b>{c.name}</b><span className="muted small">{c.detail}</span></li>)}</ul>}
      </section>
    </div>
  );
}
