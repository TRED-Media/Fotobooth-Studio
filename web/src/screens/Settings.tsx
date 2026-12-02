import { useCallback, useEffect, useState } from "react";
import { api, withToken, isDemo, type CameraStatus } from "../api";
import { apiBase, getBridgeOrigin } from "../bridge";
import { t } from "../i18n/vi";
import { Icon, PageHead, StatusDot, fmtTime, useInterval } from "../components/ui";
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
  const [cam, setCam] = useState<CameraStatus | null>(null);
  const [health, setHealth] = useState<{ version: string; uptime_s?: number } | null>(null);
  const [net, setNet] = useState<{ base_url: string; tls: boolean } | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const refreshLink = useCallback(() => {
    api<CameraStatus>("/camera/status").then(setCam).catch(() => setCam(null));
    if (isDemo) { setHealth({ version: "demo" }); setOnline(true); return; }
    fetch(apiBase() + "/api/v1/health").then((r) => r.json()).then((j) => { setHealth(j); setOnline(true); }).catch(() => setOnline(false));
    fetch(apiBase() + "/api/v1/net").then((r) => r.json()).then(setNet).catch(() => 0);
  }, []);
  useEffect(() => { refreshLink(); }, [refreshLink]);
  useInterval(refreshLink, 10000);
  const uptime = (sec?: number) => { if (sec == null) return "—"; const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60); return d ? `${d} ngày ${h} giờ` : h ? `${h} giờ ${m} phút` : `${m} phút`; };
  const bridgeUrl = getBridgeOrigin() || net?.base_url || location.origin;
  const printerSel = pr?.printers.find((p) => p.name === pr.selected) ?? pr?.printers[0];
  const copyUrl = () => { navigator.clipboard?.writeText(bridgeUrl).then(() => toast("Đã sao chép địa chỉ", "ok")).catch(() => toast("Không sao chép được", "err")); };
  const check = async (kind: "camera" | "printer" | "all") => {
    try {
      if (kind === "camera" && !isDemo) await api("/camera/connect", { body: {} }).catch(() => 0);
      const r = await api("/diagnostics"); setDiag(r.checks);
      const pick = kind === "all" ? r.checks : r.checks.filter((c: { id: string }) => c.id === kind);
      toast(pick.every((c: { ok: boolean }) => c.ok) ? "Kiểm tra xong: bình thường" : "Có mục chưa đạt, xem bảng chẩn đoán", pick.every((c: { ok: boolean }) => c.ok) ? "ok" : "err"); refreshLink();
    } catch (e) { toast(errText(e), "err"); }
  };
  useInterval(() => { api("/print-jobs").then(setJobs).catch(() => 0); }, 3000);
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); load(); } catch (e) { toast(errText(e), "err"); } };

  return (
    <div className="page">
      <PageHead eyebrow="CÀI ĐẶT & THIẾT BỊ" title="Kết nối Bridge" sub="Kết nối và quản lý thiết bị chụp, in và mạng thông qua Fotobooth Bridge" />

      <section className="hero-banner" aria-label="Trạng thái Bridge" style={{ flexWrap: "wrap" }}>
        <span className="ico-tile"><Icon name="layers" /></span>
        <div style={{ flex: "1 1 280px", position: "relative", zIndex: 1 }}>
          <div className="row" style={{ gap: ".8rem" }}><h2 style={{ fontSize: "1.6rem" }}>Trạng thái Bridge</h2>
            <span className={`pill ${online ? "ok" : ""}`} style={online === false ? { color: "var(--danger)", borderColor: "#ff6b6b55" } : undefined}><span className={`dot ${online ? "ok" : "bad"}`} />{online == null ? "Đang kiểm tra…" : online ? (isDemo ? "Trình diễn" : "Đã kết nối") : "Mất kết nối"}</span></div>
          <p className="muted">{online ? (isDemo ? "Bridge mô phỏng chạy ngay trong trình duyệt" : "Bridge đang hoạt động") : "Không liên lạc được với Bridge"}{pr?.simulated ? " · Chế độ mô phỏng" : " · Sẵn sàng cho sự kiện"}</p>
        </div>
        <div className="row" style={{ gap: "2rem", position: "relative", zIndex: 1, paddingRight: 130 }}>
          <div><div className="muted small">Phiên bản</div><b>{health ? (health.version === "demo" ? "demo" : "v" + health.version) : "—"}</b></div>
          <div><div className="muted small">Hoạt động</div><b>{isDemo ? "—" : uptime(health?.uptime_s)}</b></div>
          <div><div className="muted small">Chế độ</div><b>{isDemo ? "Trình diễn" : net?.tls ? "HTTPS/WSS" : "HTTP · LAN"}</b></div>
        </div>
      </section>

      <section className="grid-4" aria-label="Thiết bị">
        <div className="glass dev-card"><span className="ico-tile"><Icon name="camera" /></span><div className="t"><b>Máy ảnh</b>
          <span className="small" style={{ color: cam?.connected ? "var(--ok)" : "var(--danger)" }}><span className={`dot ${cam?.connected ? "ok" : "bad"}`} style={{ display: "inline-block", marginRight: 6 }} />{cam?.connected ? "Đã kết nối" : "Mất kết nối"}</span>
          <span className="small muted">{cam?.model || "—"}</span><span className="small muted">{cam ? (cam.simulated ? "Mô phỏng" : cam.driver) : ""}{cam?.connected ? " · Sẵn sàng chụp" : ""}</span></div></div>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="print" /></span><div className="t"><b>Máy in</b>
          <span className="small" style={{ color: printerSel?.status === "ready" ? "var(--ok)" : "var(--danger)" }}><span className={`dot ${printerSel?.status === "ready" ? "ok" : "bad"}`} style={{ display: "inline-block", marginRight: 6 }} />{printerSel?.status === "ready" ? "Đã kết nối" : "Chưa sẵn sàng"}</span>
          <span className="small muted">{printerSel?.name || t.common.none}</span><span className="small muted">{pr?.simulated ? "Mô phỏng" : pr ? "Windows" : ""}</span></div></div>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="wifi" /></span><div className="t"><b>Mạng nội bộ</b>
          <span className="small" style={{ color: online ? "var(--ok)" : "var(--danger)" }}><span className={`dot ${online ? "ok" : "bad"}`} style={{ display: "inline-block", marginRight: 6 }} />{online ? "Đã kết nối" : "Mất kết nối"}</span>
          <span className="small muted">{isDemo ? "Trình duyệt (demo)" : location.hostname}</span><span className="small muted">{isDemo ? "Không dùng mạng" : net ? new URL(net.base_url).host : ""}</span></div></div>
        <div className="glass dev-card"><span className="ico-tile"><Icon name="link" /></span><div className="t" style={{ flex: 1 }}><b>Địa chỉ Bridge</b>
          <div className="row" style={{ flexWrap: "nowrap", gap: ".4rem", border: "1px solid var(--line-strong)", borderRadius: 12, padding: ".25rem .25rem .25rem .7rem", background: "#0d0a07" }}>
            <span className="small" style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isDemo ? "Chưa kết nối (demo)" : bridgeUrl}</span>
            <button className="btn btn-ghost btn-sm" style={{ minWidth: 44, padding: 0 }} aria-label="Sao chép địa chỉ" onClick={copyUrl} disabled={isDemo}><Icon name="copy" size={18} /></button></div>
          <span className="small" style={{ color: "var(--ok)" }}>{isDemo ? "" : "● Đang sử dụng"}</span></div></div>
      </section>

      <div style={{ display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", alignItems: "stretch" }}>
        <BridgeAddress demo={useApp.getState().demo} />
        <section className="glass" style={{ display: "grid", gap: ".4rem", alignContent: "start" }}>
          <div className="row"><span className="ico-tile" style={{ width: 44, height: 44 }}><Icon name="info" /></span><h2>Hướng dẫn kết nối Bridge</h2></div>
          <ul className="guide">
            <li><Icon name="lock" /><div><b>Cách chắc nhất: mở thẳng từ Bridge</b><p className="muted small">Mở <code>http://IP-máy-Windows:8080</code> trên iPad/iPhone/laptop: chạy được cả khi mất Internet, không cần chứng chỉ.</p></div></li>
            <li><Icon name="wifi" /><div><b>Trong cùng mạng LAN</b><p className="muted small">Thiết bị chạy Bridge và máy tính/iPad/iPhone phải cùng một mạng nội bộ (ví dụ 192.168.1.x).</p></div></li>
            <li><Icon name="tablet" /><div><b>Dùng bản web trên Vercel (HTTPS)</b><p className="muted small">Cần Bridge bật HTTPS (cổng 8443, chạy Enable-HTTPS.bat) và thiết bị đã tin cậy chứng chỉ; địa chỉ phải bắt đầu bằng https://.</p></div></li>
          </ul>
        </section>
      </div>

      <section className="glass row" style={{ gap: "1rem" }}>
        <span className="ico-tile"><Icon name="activity" /></span>
        <div style={{ flex: "1 1 240px" }}><h2>Chẩn đoán & Kiểm tra thiết bị</h2><p className="muted small">Kiểm tra nhanh kết nối và tình trạng hoạt động của thiết bị.</p></div>
        <button className="btn" onClick={() => check("camera")}><Icon name="camera" size={20} /> Kiểm tra máy ảnh</button>
        <button className="btn" onClick={() => check("printer")}><Icon name="print" size={20} /> Kiểm tra máy in</button>
        <button className="btn" onClick={() => check("all")}><Icon name="steth" size={20} /> Chạy chẩn đoán</button>
      </section>
      {diag.length > 0 && <section className="glass" style={{ display: "grid", gap: ".6rem" }}>
        {diag.map((c) => <div key={c.id} className="row"><StatusDot ok={c.ok} /><b>{c.name}</b><span className="muted small">{c.detail}</span></div>)}</section>}

      <h2 style={{ marginTop: ".6rem" }}>Máy in & hàng đợi in</h2>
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
    </div>
  );
}
