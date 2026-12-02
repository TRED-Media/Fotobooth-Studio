import { useEffect, useState } from "react";
import { api, withToken, type EventT, type Session } from "../api";
import { t } from "../i18n/vi";
import { Field, Icon, PageHead, Numpad, Sheet, fmtTime } from "../components/ui";
import { errText, useApp } from "../store";
import { uid } from "../api";

export default function Library() {
  const toast = useApp((s) => s.toast);
  const [events, setEvents] = useState<EventT[]>([]); const [ev, setEv] = useState(""); const [list, setList] = useState<Session[]>([]);
  const [open, setOpen] = useState<Session | null>(null); const [pinFor, setPinFor] = useState<Session | null>(null); const [pinErr, setPinErr] = useState("");
  const load = () => api(`/sessions${ev ? `?event_id=${ev}` : ""}`).then((r) => setList(r.sessions)).catch((e) => toast(errText(e), "err"));
  useEffect(() => { api("/events?include_archived=true").then((r) => setEvents(r.events)).catch(() => 0); }, []);
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [ev]);
  async function reprint(s: Session, pin?: string) {
    try { await api(`/sessions/${s.id}/print`, { body: { copies: 1, request_id: uid(), staff_pin: pin } }); toast(t.guest.printed, "ok"); setPinFor(null); load(); }
    catch (e: any) { if (e.code?.startsWith("QUOTA")) { setPinFor(s); setPinErr(""); } else if (e.code === "BAD_PIN") setPinErr(e.message); else toast(errText(e), "err"); }
  }
  return (
    <div className="page">
      <PageHead eyebrow="VẬN HÀNH SỰ KIỆN" title={t.library.title} sub="Ảnh và bản in của các phiên chụp" extra={
        <Field label={t.library.filter}><select className="input" value={ev} onChange={(e) => setEv(e.target.value)}><option value="">{t.library.allEvents}</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>} />
      {list.length === 0 && <div className="card muted">{t.library.empty}</div>}
      <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))" }}>
        {list.map((s) => {
          const first = s.captures.find((c) => c.preview_asset_id);
          return (
            <button key={s.id} className="card" style={{ padding: ".6rem", cursor: "pointer", textAlign: "left", display: "grid", gap: ".5rem" }} onClick={() => setOpen(s)}>
              {first ? <img className="thumb" alt="" loading="lazy" src={withToken(`/api/v1/assets/${first.preview_asset_id}`)} style={{ aspectRatio: "3/2" }} /> : <div className="thumb" style={{ aspectRatio: "3/2" }} />}
              <span className="small">{fmtTime(s.created_at)}</span>
              <span className="row"><span className={`badge ${s.status === "completed" ? "ok" : s.status === "error" ? "bad" : ""}`}>{(t.status as any)[s.status] ?? s.status}</span>{s.is_test && <span className="badge warn">{t.library.test}</span>}<span className="muted small">{s.shots_done} {t.library.photos}</span></span>
            </button>
          );
        })}
      </div>
      {open && (
        <Sheet title={`${t.library.sessionAt} ${fmtTime(open.created_at)}`} onClose={() => setOpen(null)}>
          {open.render_asset_id && <img alt={t.library.final} src={withToken(`/api/v1/assets/${open.render_asset_id}`)} style={{ maxHeight: "46vh", justifySelf: "center", borderRadius: 10, maxWidth: "100%" }} />}
          <div className="row">{open.captures.map((c) => c.asset_id && <a key={c.id} className="btn btn-sm" href={withToken(`/api/v1/assets/${c.asset_id}`)} target="_blank" rel="noreferrer"><Icon name="download" size={18} /> {t.library.originals} {c.shot_index + 1}</a>)}</div>
          {open.status === "completed" && <div className="row">
            <img alt="QR" width={120} height={120} style={{ background: "#fff", borderRadius: 8, padding: 4 }} src={withToken(`/api/v1/qr.png?data=${encodeURIComponent(open.gallery_url)}`)} />
            <div style={{ display: "grid", gap: ".3rem" }}><b>{t.library.qr}</b><a className="small" style={{ color: "var(--accent)", wordBreak: "break-all" }} href={open.gallery_url} target="_blank" rel="noreferrer">{open.gallery_url}</a></div></div>}
          {open.prints.length > 0 && <div><h3>{t.library.printsHeading}</h3>{open.prints.map((p) => <p key={p.id} className="small">{(t.print as any)[p.status] ?? p.status} · {p.copies} {t.common.copies}</p>)}</div>}
          {open.render_asset_id && <button className="btn btn-primary" onClick={() => reprint(open)}><Icon name="print" /> {t.library.reprint}</button>}
        </Sheet>
      )}
      {pinFor && <Sheet title={t.library.staffPin} onClose={() => setPinFor(null)}><Numpad length={6} error={pinErr} onSubmit={(p) => reprint(pinFor, p)} /></Sheet>}
    </div>
  );
}
