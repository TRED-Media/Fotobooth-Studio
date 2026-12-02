import { useCallback, useEffect, useState } from "react";
import { api, type EventConfig, type EventT, type Frame } from "../api";
import { t } from "../i18n/vi";
import { Field, PageHead, FramePreview, Icon, Num, Sheet, StatusDot, Toggle } from "../components/ui";
import { errText, useApp } from "../store";

export default function Events({ go, sub }: { go: (r: string) => void; sub?: string }) {
  const [list, setList] = useState<EventT[]>([]); const [loaded, setLoaded] = useState(false);
  const toast = useApp((s) => s.toast);
  const load = useCallback(async () => { try { setList((await api("/events")).events); } catch (e) { toast(errText(e), "err"); } setLoaded(true); }, [toast]);
  useEffect(() => { load(); }, [load]);

  if (sub === "new" || (sub && sub.startsWith("edit:"))) return <Wizard id={sub.startsWith("edit:") ? sub.slice(5) : undefined} done={() => { load(); go("events"); }} />;

  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg, "ok"); load(); } catch (e) { toast(errText(e), "err"); } };
  async function importFile(f: File) { try { const data = JSON.parse(await f.text()); await api("/events/import", { body: data }); toast(t.events.saved, "ok"); load(); } catch (e) { toast(errText(e), "err"); } }
  async function exportEv(ev: EventT) {
    const data = await api(`/events/${ev.id}/export`); const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); a.download = `${ev.name.replace(/[^\p{L}\p{N}]+/gu, "_")}.fotobooth.json`; a.click(); URL.revokeObjectURL(a.href);
  }
  return (
    <div className="page">
      <PageHead eyebrow="VẬN HÀNH SỰ KIỆN" title={t.events.title} sub="Tạo, kích hoạt và quản lý sự kiện" extra={
        <div className="row">
          <label className="btn" style={{ cursor: "pointer" }}><Icon name="download" /> {t.events.import}<input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} /></label>
          <button className="btn btn-primary" onClick={() => go("events/new")}><Icon name="plus" /> {t.events.new}</button></div>} />
      {loaded && list.length === 0 && <div className="card"><p className="muted">{t.events.empty}</p></div>}
      <div className="grid-auto">
        {list.map((ev) => (
          <article key={ev.id} className="card" style={{ display: "grid", gap: ".8rem", borderColor: ev.status === "active" ? "var(--accent)" : undefined }}>
            <div className="row"><h3>{ev.name}</h3><span className="spacer" />
              <span className={`badge ${ev.status === "active" ? "ok" : ""}`}><StatusDot ok={ev.status === "active"} /> {t.events[ev.status]}</span></div>
            <p className="muted small">{[ev.client, ev.venue, ev.event_date].filter(Boolean).join(" · ") || "—"}</p>
            <p className="small">{ev.config.shots_per_session} ảnh · đếm ngược {ev.config.countdown_s} {t.common.seconds} · {ev.config.print_enabled ? `in tối đa ${ev.config.print_quota_event}` : "không in"}</p>
            <div className="row">
              {ev.status !== "active" && <button className="btn btn-primary btn-sm" onClick={() => act(() => api(`/events/${ev.id}/activate`, { body: {} }), t.events.activated)}>{t.events.activate}</button>}
              <button className="btn btn-sm" onClick={() => go(`events/edit:${ev.id}`)}>{t.common.edit}</button>
              <button className="btn btn-sm" onClick={() => act(() => api(`/events/${ev.id}/duplicate`, { body: {} }), t.events.saved)}><Icon name="copy" size={18} /> {t.common.duplicate}</button>
              <button className="btn btn-sm" onClick={() => exportEv(ev)}>{t.events.export}</button>
              {ev.status !== "archived" && <button className="btn btn-sm btn-ghost" onClick={() => act(() => api(`/events/${ev.id}/archive`, { body: {} }), t.events.archived)}>{t.events.archive}</button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

const STEPS = [t.events.basic, t.events.capture, t.events.frameStep, t.events.print, t.events.preflight];

/** Thiết lập nhanh 5 bước: thông tin → chụp → khung → in → chụp thử & kích hoạt. Lưu nháp ở mỗi bước, bỏ qua/quay lại tự do. */
function Wizard({ id: initialId, done }: { id?: string; done: () => void }) {
  const toast = useApp((s) => s.toast);
  const [id, setId] = useState(initialId);
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ name: "", client: "", venue: "", event_date: "" });
  const [cfg, setCfg] = useState<EventConfig | null>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [saving, setSaving] = useState(false);
  const [diag, setDiag] = useState<{ id: string; name: string; ok: boolean; detail: string }[]>([]);

  useEffect(() => {
    api("/frames").then((r) => setFrames(r.frames)).catch(() => 0);
    if (initialId) api<EventT>(`/events/${initialId}`).then((e) => { setF({ name: e.name, client: e.client, venue: e.venue, event_date: e.event_date }); setCfg(e.config); }).catch((e) => toast(errText(e), "err"));
    else api<EventT>("/events").then(() => 0).catch(() => 0);
  }, [initialId, toast]);
  // cấu hình mặc định cho sự kiện mới lấy từ server khi lưu lần đầu
  const c = cfg ?? ({ shots_per_session: 2, countdown_s: 3, retakes_allowed: 2, frame_id: null, print_enabled: true, auto_print: false, default_copies: 1, print_quota_event: 200, print_quota_session: 2, paper: { width_in: 4, height_in: 6 }, idle_timeout_s: 120, welcome_text: t.guest.welcome, mirror_liveview: true } as EventConfig);
  const set = (p: Partial<EventConfig>) => setCfg({ ...c, ...p });

  async function save(): Promise<string | undefined> {
    if (!f.name.trim()) { toast("Vui lòng nhập tên sự kiện", "err"); setStep(0); return; }
    setSaving(true);
    try {
      const body = { ...f, config: c };
      const ev = id ? await api<EventT>(`/events/${id}`, { method: "PATCH", body }) : await api<EventT>("/events", { body });
      setId(ev.id); if (!cfg) setCfg(ev.config); return ev.id;
    } catch (e) { toast(errText(e), "err"); } finally { setSaving(false); }
  }
  async function next() { if (await save()) { if (step === 3) api("/diagnostics").then((r) => setDiag(r.checks)).catch(() => 0); setStep(step + 1); } }
  async function finish(start: boolean) {
    const eid = await save(); if (!eid) return;
    try { await api(`/events/${eid}/activate`, { body: {} }); toast(t.events.activated, "ok"); if (start) { useApp.getState().enterKiosk(false); } done(); } catch (e) { toast(errText(e), "err"); }
  }
  async function testRun() { const eid = await save(); if (!eid) return; await api(`/events/${eid}/activate`, { body: {} }); useApp.getState().enterKiosk(true); }

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="page-head"><div className="row"><button className="btn btn-ghost" onClick={done} aria-label={t.common.back}><Icon name="back" /></button><h1>{initialId ? t.common.edit : t.events.new}</h1></div></div>
      <ol className="row" style={{ listStyle: "none", padding: 0, margin: 0, gap: ".4rem" }} aria-label={t.events.wizard}>
        {STEPS.map((s, i) => <li key={s} style={{ flex: "1 1 0", minWidth: 120 }}><button className="btn btn-sm" style={{ width: "100%", background: i === step ? "var(--accent)" : undefined, color: i === step ? "var(--accent-ink)" : undefined, opacity: i > step && !id ? .5 : 1 }} aria-current={i === step ? "step" : undefined} onClick={() => (id || i <= step) && setStep(i)}>{i + 1}. {s}</button></li>)}
      </ol>
      <section className="card" style={{ display: "grid", gap: "1rem" }}>
        {step === 0 && <>
          <Field label={t.events.name}><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Đám cưới Hạnh & Tuấn" autoFocus /></Field>
          <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
            <Field label={t.events.client}><input className="input" value={f.client} onChange={(e) => setF({ ...f, client: e.target.value })} /></Field>
            <Field label={t.events.venue}><input className="input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
            <Field label={t.events.date}><input className="input" type="date" value={f.event_date} onChange={(e) => setF({ ...f, event_date: e.target.value })} /></Field>
          </div>
          <Field label={t.events.welcome}><input className="input" value={c.welcome_text} onChange={(e) => set({ welcome_text: e.target.value })} /></Field>
        </>}
        {step === 1 && <>
          <Field label={t.events.shots}><Num value={c.shots_per_session} min={1} max={8} onChange={(n) => set({ shots_per_session: n })} /></Field>
          <Field label={t.events.countdown}><Num value={c.countdown_s} min={1} max={15} onChange={(n) => set({ countdown_s: n })} /></Field>
          <Field label={t.events.retakes}><Num value={c.retakes_allowed} min={0} max={5} onChange={(n) => set({ retakes_allowed: n })} /></Field>
          <details className="adv"><summary>{t.events.advanced}</summary><div style={{ display: "grid", gap: "1rem", padding: ".5rem 0 1rem" }}>
            <Toggle on={c.mirror_liveview} onChange={(v) => set({ mirror_liveview: v })} label={t.events.mirror} />
            <Field label={t.events.idle}><Num value={c.idle_timeout_s} min={30} max={600} step={10} onChange={(n) => set({ idle_timeout_s: n })} /></Field></div></details>
        </>}
        {step === 2 && <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))" }}>
          {frames.map((fr) => <button key={fr.id} className="card" style={{ display: "grid", gap: ".5rem", justifyItems: "center", cursor: "pointer", borderColor: c.frame_id === fr.id ? "var(--accent)" : undefined, borderWidth: c.frame_id === fr.id ? 2 : 1, background: "var(--surface-2)" }} aria-pressed={c.frame_id === fr.id} onClick={() => set({ frame_id: fr.id })}>
            <FramePreview def={fr.definition} width={110} /><b className="small">{fr.name}</b><span className="muted small">{fr.slots} ảnh · {fr.width_px}×{fr.height_px}px</span></button>)}
        </div>}
        {step === 3 && <>
          <Toggle on={c.print_enabled} onChange={(v) => set({ print_enabled: v })} label={t.events.printEnabled} />
          {c.print_enabled && <>
            <Toggle on={c.auto_print} onChange={(v) => set({ auto_print: v })} label={t.events.autoPrint} />
            <Field label={t.events.quotaSession}><Num value={c.print_quota_session} min={1} max={10} onChange={(n) => set({ print_quota_session: n })} /></Field>
            <Field label={t.events.quotaEvent}><Num value={c.print_quota_event} min={1} max={5000} step={10} onChange={(n) => set({ print_quota_event: n })} /></Field>
            <Field label={t.events.paper}><div className="seg" role="group">{[[4, 6, "4×6 in"], [5, 7, "5×7 in"], [6, 8, "6×8 in"]].map(([w, h, l]) => <button key={l as string} aria-pressed={c.paper.width_in === w && c.paper.height_in === h} onClick={() => set({ paper: { width_in: w as number, height_in: h as number } })}>{l}</button>)}</div></Field>
          </>}
        </>}
        {step === 4 && <>
          <h3>{t.events.preflight}</h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: ".5rem" }}>{diag.map((d) => <li key={d.id} className="row"><StatusDot ok={d.ok} /><b>{d.name}</b><span className="muted small">{d.detail}</span></li>)}</ul>
          <button className="btn" onClick={testRun}>{t.common.test}: {t.home.quickTest}</button>
          <p className="muted small">{t.home.testHint}</p>
        </>}
      </section>
      <div className="row">
        {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>{t.common.back}</button>}
        <span className="spacer" />
        <button className="btn" onClick={async () => { if (await save()) done(); }} disabled={saving}>{t.common.save}</button>
        {step < 4 ? <button className="btn btn-primary" onClick={next} disabled={saving}>{t.common.next}</button> : <button className="btn btn-primary" onClick={() => finish(true)} disabled={saving}>{t.events.activate} & {t.start}</button>}
      </div>
      {saving && <Sheet title={t.common.loading}><div className="spinner" style={{ justifySelf: "center" }} /></Sheet>}
    </div>
  );
}
