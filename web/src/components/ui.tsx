import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../store";
import { t } from "../i18n/vi";
import { isDemo, withToken } from "../api";
import { demoLiveFrame } from "../demo";

const P: Record<string, string> = {
  bell: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4",
  chevron: "M6 9l6 6 6-6", chevronr: "M9 6l6 6-6 6",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  disk: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  aperture: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3l4 7M20 9l-8 1M18 18l-4-7M9 20l3-9M4 15l8-4M6 6l6 5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  steth: "M6 3v6a4 4 0 0 0 8 0V3M10 13v2a5 5 0 0 0 10 0v-2M20 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  video: "M3 7h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3zM16 10l5-3v10l-5-3z",
  timer: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2 2M9 2h6",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M10 10v4M16 16v4",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  calendar2: "M7 2v3M17 2v3M3 8h18M5 5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  clapper: "M3 9h18v11H3zM3 9l2-5 4 1-2 4M9 5l4 1-2 4M13 6l4 1-2 4M17 7l3 1",
  gamepad: "M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.3 2l-1-1.4H9.3l-1 1.4A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M16 11.5h.01M18 13h.01",
  wifi: "M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01M2 9a15 15 0 0 1 20 0",
  home: "M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  calendar: "M7 2v3M17 2v3M3 8h18M5 5h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
  camera: "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  frame: "M4 4h16v16H4zM8 8h8v8H8z",
  wand: "M15 4l5 5L8 21l-5-5zM14 6l4 4",
  images: "M3 5h14v14H3zM7 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM3 17l4-4 4 4 3-3 3 3M21 8v11H8",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  play: "M6 4l14 8-14 8z", print: "M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z", check: "M5 12l5 5L20 6", x: "M6 6l12 12M18 6L6 18",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7", qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v3M14 20h3M20 20v1",
  back: "M15 5l-7 7 7 7", lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3", plus: "M12 5v14M5 12h14", trash: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14",
  copy: "M8 8h12v12H8zM4 16V4h12", download: "M12 3v12M7 10l5 5 5-5M4 21h16", logout: "M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9",
  pause: "M8 5v14M16 5v14", tablet: "M6 2h12a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM12 18h.01",
};
export function Icon({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? P.check} />
    </svg>
  );
}

export function PageHead({ eyebrow, title, sub, extra }: { eyebrow?: string; title: string; sub?: string; extra?: ReactNode }) {
  const role = useApp((x) => x.role); const logout = useApp((x) => x.logout);
  const [open, setOpen] = useState(false);
  return (
    <header className="ph">
      <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      <div className="ph-tools" style={{ position: "relative" }}>
        {extra}
        <button className="icon-btn" aria-label="Thông báo" onClick={() => useApp.getState().toast("Chưa có thông báo mới", "info")}><Icon name="bell" /></button>
        <button className="chip-acct" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
          <span className="av"><Icon name="camera" size={20} /></span><span>Fotobooth.vn</span><Icon name="chevron" size={18} />
        </button>
        {open && <div className="card menu" role="menu">
          <div className="muted small" style={{ padding: ".3rem .6rem" }}>{role ? t.settings.role[role] : ""}</div>
          <button className="btn btn-ghost" role="menuitem" style={{ justifyContent: "flex-start" }} onClick={() => { logout(); location.hash = ""; }}><Icon name="logout" size={20} /> {t.login.logout}</button>
        </div>}
      </div>
    </header>
  );
}

export function BrandMark({ size = 44 }: { size?: number }) {
  return <span className="av" style={{ width: size, height: size, borderRadius: size * 0.28, display: "grid", placeItems: "center", background: "var(--gold-grad)", color: "var(--accent-ink)", boxShadow: "0 8px 24px -10px #f1c978" }}><Icon name="camera" size={size * 0.62} /></span>;
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return <div className="toast-host" role="status" aria-live="polite">{toasts.map((x) => <div key={x.id} className={`toast ${x.kind === "err" ? "err" : x.kind === "ok" ? "ok" : ""}`}>{x.text}</div>)}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row"><h2>{title}</h2><span className="spacer" />{onClose && <button className="btn btn-ghost" onClick={onClose} aria-label={t.common.close}><Icon name="x" /></button>}</div>
        {children}
      </div>
    </div>
  );
}

/** Bàn phím số cảm ứng cho PIN / mã ghép nối (không cần bàn phím vật lý hay bàn phím ảo của hệ điều hành). */
export function Numpad({ length, onSubmit, busy, error }: { length: number; onSubmit: (v: string) => void; busy?: boolean; error?: string }) {
  const [v, setV] = useState("");
  const done = useRef(false);
  useEffect(() => { if (error) { setV(""); done.current = false; } }, [error]);
  const press = (d: string) => {
    if (busy || done.current) return;
    const nv = (v + d).slice(0, length);
    setV(nv);
    if (nv.length === length) { done.current = true; onSubmit(nv); }
  };
  return (
    <div style={{ display: "grid", gap: ".9rem" }}>
      <div className="pin-dots" aria-label={`${v.length}/${length}`}>{Array.from({ length }).map((_, i) => <i key={i} className={i < v.length ? "on" : ""} />)}</div>
      <div style={{ minHeight: 24, textAlign: "center", color: "var(--danger)", fontWeight: 600 }} role="alert">{error}</div>
      <div className="numpad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} className="btn" onClick={() => press(d)} disabled={busy}>{d}</button>)}
        <button className="btn btn-ghost" onClick={() => { setV(""); done.current = false; }} aria-label="Xoá hết"><Icon name="x" /></button>
        <button className="btn" onClick={() => press("0")} disabled={busy}>0</button>
        <button className="btn btn-ghost" onClick={() => { setV(v.slice(0, -1)); done.current = false; }} aria-label="Xoá số cuối"><Icon name="back" /></button>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</label>;
}

export function Num({ value, min, max, onChange, step = 1 }: { value: number; min: number; max: number; onChange: (n: number) => void; step?: number }) {
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <div className="row" style={{ flexWrap: "nowrap" }}>
      <button type="button" className="btn" onClick={() => set(value - step)} disabled={value <= min} aria-label="Giảm">−</button>
      <input className="input" style={{ textAlign: "center", fontWeight: 700 }} inputMode="numeric" value={value} onChange={(e) => { const n = parseInt(e.target.value || "0", 10); if (!Number.isNaN(n)) set(n); }} />
      <button type="button" className="btn" onClick={() => set(value + step)} disabled={value >= max} aria-label="Tăng">+</button>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="btn" style={{ justifyContent: "space-between", width: "100%" }} onClick={() => onChange(!on)}>
      <span>{label}</span>
      <span className="badge" style={on ? { background: "var(--accent)", color: "var(--accent-ink)" } : undefined}>{on ? "Bật" : "Tắt"}</span>
    </button>
  );
}

export function StatusDot({ ok, warn }: { ok: boolean; warn?: boolean }) { return <span className={`dot ${ok ? "ok" : warn ? "warn" : "bad"}`} aria-hidden="true" />; }

export function SimBadge({ show }: { show: boolean }) { return show ? <span className="badge sim">{t.common.sim}</span> : null; }

/** Xem trước bố cục khung ảnh bằng SVG (đúng tỷ lệ, vùng ảnh đánh số). */
export function FramePreview({ def, width = 120 }: { def: any; width?: number }) {
  const W = def.width_px, H = def.height_px;
  return (
    <svg width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Khung ${W}×${H}`} style={{ borderRadius: 6, background: def.background ?? "#fff", flex: "none" }}>
      {def.slots.map((s: any, i: number) => (
        <g key={i}>
          <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={s.radius ?? 0} fill="#7a7a88" opacity={0.55} />
          <text x={s.x + s.w / 2} y={s.y + s.h / 2} fill="#fff" fontSize={Math.min(s.w, s.h) * 0.35} textAnchor="middle" dominantBaseline="central" fontWeight="700">{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => { if (ms == null) return; const id = setInterval(() => ref.current(), ms); return () => clearInterval(id); }, [ms]);
}

export function useRoute(): [string, (r: string) => void] {
  const get = () => location.hash.replace(/^#\/?/, "") || "";
  const [r, setR] = useState(get);
  useEffect(() => { const f = () => setR(get()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  return [r, (x) => { location.hash = "/" + x; }];
}

export function fmtTime(ts: number) { return new Date(ts * 1000).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" }); }

/** Xem trực tiếp: MJPEG từ bridge, hoặc canvas mô phỏng khi chạy bản trình diễn. */
export function LiveView({ alt = "" }: { alt?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!isDemo) return;
    let raf = 0, last = 0;
    const loop = (ts: number) => { if (ts - last > 66 && ref.current) { demoLiveFrame(ref.current); last = ts; } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (isDemo) return <canvas ref={ref} width={960} height={640} role="img" aria-label={alt} style={{ width: "100%", height: "100%", objectFit: "contain" }} />;
  return <img src={withToken("/api/v1/camera/liveview.mjpg")} alt={alt} />;
}
