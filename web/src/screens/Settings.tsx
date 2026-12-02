import { useCallback, useEffect, useState } from "react";
import { api, withToken } from "../api";
import { t } from "../i18n/vi";
import { Icon, SimBadge, StatusDot, fmtTime, useInterval } from "../components/ui";
import { errText, useApp } from "../store";
import BridgeAddress from "../components/BridgeAddress";

interface Job { id: string; status: string; copies: number; error: string | null; created_at: number; printer_name: string; is_test: number }

export default function Settings() {
  const toast = useApp((s) => s.toast);
  const [pr, setPr] = useState<{ printers: { name: string; status: string; default: boolean }[]; selected: string; simulated: boolean } | null>(null);
  const [jobs, setJobs] = useState<{ jobs: Job[]; paused: boolean } | null>(null);
  const [devs, setDevs] = useState<{ id: string; name: string; role: string; last_seen: number | null; revoked: boolean }[]>([]);
  const [code, setCode] = useState<{ code: string; expires_in: number; url: string; role: string } | null>(null);
  const [role, setRole] = useState("operator");
  const [diag, setDiag] = useState<{ id: string; name: string; ok: boolean; detail: string }[]>([]);
  const load = useCallback(() => {
    api("/printers").then(setPr).catch(() => 0); api("/print-jobs").then(setJobs).catch(() => 0);
    api("/devices").then((r) => setDevs(r.devices)).catch(() => 0); api("/diagnostics").then((r) => setDiag(r.checks)).catch(() => 0);
  }, []);
  useEffect(() => { load(); }, [load]);
  useInterval(() => { api("/print-jobs").then(setJobs).catch(() => 0); }, 3000);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); load(); } catch (e) { toast(errText(e), "err"); } };

  return (
    <div className="page">
      <div className="page-head"><h1>{t.settings.title}</h1><SimBadge show={!!pr?.simulated} /></div>
      {pr?.simulated && <div className="banner info">{t.settings.sim}. {t.settings.simHint}</div>}

      <section className="card" style={{ display: "grid", gap: ".8rem" }}>
        <div className="row"><h2>{t.library.printsHeading}</h2><span className="spacer" />
          <button className="btn btn-sm" onClick={() => run(() => api("/print-queue/pause", { body: { paused: !jobs?.paused } }))}><Icon name="pause" size={18} /> {jobs?.paused ? t.print.resume : t.print.pause}</button></div>
        {jobs?.paused && <div className="banner">{t.print.paused}</div>}
        <p className="muted small">{t.print.sentHint}</p>
        <div className="tbl-wrap"><table className="table"><thead><tr><th>Thời gian</th><th>{t.library.status}</th><th>{t.common.copies}</th><th /></tr></thead><tbody>
          {jobs?.jobs.slice(0, 20).map((j) => (
            <tr key={j.id}><td className="small">{fmtTime(j.created_at)}{j.is_test ? ` · ${t.library.test}` : ""}</td>
              <td><span className={`badge ${j.status === "done" ? "ok" : j.status === "error" ? "bad" : j.status === "unknown" ? "warn" : ""}`}>{(t.print as any)[j.status] ?? j.status}</span>{j.error && <div className="small muted">{j.error}</div>}</td>
              <td>{j.copies}</td>
              <td><div className="row">
                {["queued", "error", "unknown"].includes(j.status) && <button className="btn btn-sm btn-danger" onClick={() => run(() => api(`/print-jobs/${j.id}/cancel`, { body: {} }))}>{t.print.cancel}</button>}
                {j.status === "error" && <button className="btn btn-sm" onClick={() => run(() => api(`/print-jobs/${j.id}/retry`, { body: {} }))}>{t.print.retry}</button>}
                {j.status === "unknown" && <><span className="small">{t.print.unknownAsk}</span>
                  <button className="btn btn-sm" onClick={() => run(() => api(`/print-jobs/${j.id}/resolve`, { body: { printed: true } }))}>{t.print.printedYes}</button>
                  <button className="btn btn-sm" onClick={() => run(() => api(`/print-jobs/${j.id}/retry`, { body: { confirmed: true } }))}>{t.print.confirmRetry}</button></>}
              </div></td></tr>))}
          {jobs && jobs.jobs.length === 0 && <tr><td colSpan={4} className="muted">{t.common.none}</td></tr>}
        </tbody></table></div>
      </section>

      <section className="card" style={{ display: "grid", gap: ".6rem" }}><h2>{t.settings.printers}</h2>
        {pr?.printers.map((p) => <div key={p.name} className="row"><StatusDot ok={p.status === "ready"} /><b>{p.name}</b><span className="muted small">{p.status}</span><span className="spacer" />
          {pr.selected === p.name ? <span className="badge ok">{t.settings.selected}</span> : <button className="btn btn-sm" onClick={() => run(() => api("/printers/selected", { method: "PUT", body: { name: p.name } }))}>{t.settings.pick}</button>}</div>)}
        {pr && pr.printers.length === 0 && <p className="muted">{t.common.none}</p>}
      </section>

      <section className="card" style={{ display: "grid", gap: ".8rem" }}><h2>{t.settings.pairing}</h2><p className="muted">{t.settings.pairHint}</p>
        <div className="row"><div className="seg" role="group" aria-label={t.settings.pairRole}>{["operator", "guest"].map((r) => <button key={r} aria-pressed={role === r} onClick={() => setRole(r)}>{(t.settings.role as any)[r]}</button>)}</div>
          <button className="btn btn-primary" onClick={() => run(async () => setCode(await api("/auth/pairing", { body: { role } })))}>{t.settings.makeCode}</button></div>
        {code && <div className="card" style={{ background: "var(--surface-2)", display: "grid", gap: ".4rem", justifyItems: "center" }}>
          <b style={{ fontSize: "2.6rem", letterSpacing: ".3em" }}>{code.code}</b><span className="muted small">{t.settings.open}: {code.url}</span>
          <img alt="QR" width={140} height={140} style={{ background: "#fff", borderRadius: 8, padding: 6 }} src={withToken(`/api/v1/qr.png?data=${encodeURIComponent(code.url)}`)} /></div>}
        <h3>{t.settings.devices}</h3>
        {devs.map((d) => <div key={d.id} className="row"><b>{d.name}</b><span className="badge">{(t.settings.role as any)[d.role]}</span>{d.revoked && <span className="badge bad">{t.settings.revoked}</span>}
          <span className="muted small">{t.settings.lastSeen}: {d.last_seen ? fmtTime(d.last_seen) : "—"}</span><span className="spacer" />
          {!d.revoked && <button className="btn btn-sm btn-danger" onClick={() => run(() => api(`/devices/${d.id}`, { method: "DELETE" }))}>{t.settings.revoke}</button>}</div>)}
      </section>

      <BridgeAddress demo={useApp.getState().demo} />

      <section className="card" style={{ display: "grid", gap: ".6rem" }}><div className="row"><h2>{t.settings.diag}</h2><span className="spacer" /><button className="btn btn-sm" onClick={load}><Icon name="refresh" size={18} /> {t.settings.runDiag}</button></div>
        {diag.map((c) => <div key={c.id} className="row"><StatusDot ok={c.ok} /><b>{c.name}</b><span className="muted small">{c.detail}</span></div>)}</section>
    </div>
  );
}
