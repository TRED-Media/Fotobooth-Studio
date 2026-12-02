import { useEffect, useState } from "react";
import { api, withToken, type CameraStatus } from "../api";
import { t } from "../i18n/vi";
import { Field, SimBadge, StatusDot, useInterval } from "../components/ui";
import { errText, useApp } from "../store";

export default function CaptureStudio() {
  const role = useApp((s) => s.role); const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<CameraStatus | null>(null);
  const [caps, setCaps] = useState<{ props: Record<string, (string | number)[]> } | null>(null);
  const [mirror, setMirror] = useState(true);
  const load = () => api<CameraStatus>("/camera/status").then(setSt).catch(() => 0);
  useEffect(() => { load(); api("/camera/capabilities").then(setCaps).catch(() => 0); }, []);
  useInterval(load, 4000);
  async function setProp(name: string, value: string | number) { try { await api("/camera/property", { body: { name, value } }); toast("Đã đặt " + name, "ok"); } catch (e) { toast(errText(e), "err"); } }
  async function release() { try { await api("/camera/release", { body: {} }); toast("Đã giải phóng máy ảnh", "ok"); load(); } catch (e) { toast(errText(e), "err"); } }
  async function reconnect() { try { await api("/camera/connect", { body: {} }); load(); } catch (e) { toast(errText(e), "err"); } }
  const labels: Record<string, string> = { iso: t.capture.iso, aperture: t.capture.aperture, shutter: t.capture.shutter };
  return (
    <div className="page">
      <div className="page-head"><h1>{t.capture.title}</h1><div className="row"><SimBadge show={!!st?.simulated} /><span className="badge"><StatusDot ok={!!st?.connected} /> {st?.connected ? t.common.connected : t.common.disconnected}</span></div></div>
      {st && !st.connected && <div className="banner err" role="alert">{st.error || t.common.disconnected}{st.hint ? ` — ${st.hint}` : ""} <button className="btn btn-sm" style={{ marginLeft: ".6rem" }} onClick={reconnect}>{t.common.retry}</button></div>}
      {(st as any)?.lease && <div className="banner">Máy ảnh đang được một phiên chụp giữ. <button className="btn btn-sm" style={{ marginLeft: ".6rem" }} onClick={release}>Giải phóng máy ảnh</button></div>}
      <div style={{ display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", alignItems: "start" }}>
        <section className="card" style={{ display: "grid", gap: ".8rem" }}>
          <div className="row"><h2>{t.capture.live}</h2><span className="spacer" /><button className="btn btn-sm" onClick={() => setMirror(!mirror)} aria-pressed={mirror}>{t.events.mirror}</button></div>
          <div className={`lv ${mirror ? "mirror" : ""}`} style={{ aspectRatio: "3/2", height: "auto" }}>{st?.connected ? <img src={withToken("/api/v1/camera/liveview.mjpg")} alt={t.capture.live} /> : <span className="muted">{t.capture.noLive}</span>}</div>
          <p className="muted small">{t.capture.videoNA}</p>
        </section>
        <section className="card" style={{ display: "grid", gap: ".8rem" }}>
          <h2>{t.capture.props}</h2>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: ".3rem 1rem", margin: 0 }}>
            <dt className="muted">{t.capture.driver}</dt><dd style={{ margin: 0 }}>{st?.driver}</dd><dt className="muted">{t.capture.model}</dt><dd style={{ margin: 0 }}>{st?.model || "—"}</dd>
            <dt className="muted">{t.capture.battery}</dt><dd style={{ margin: 0 }}>{st?.battery != null ? st.battery + "%" : "—"}</dd><dt className="muted">{t.capture.shots}</dt><dd style={{ margin: 0 }}>{st?.shots_available ?? "—"}</dd>
          </dl>
          {role !== "expert" && <p className="banner info">{t.capture.expertOnly}</p>}
          <p className="muted small">{t.capture.propsHint}</p>
          {Object.entries(caps?.props ?? {}).map(([k, vals]) => (
            <Field key={k} label={labels[k] ?? k}><select className="input" disabled={role !== "expert"} onChange={(e) => setProp(k, e.target.value)} defaultValue="">
              <option value="" disabled>—</option>{vals.map((v) => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</select></Field>
          ))}
        </section>
      </div>
    </div>
  );
}
