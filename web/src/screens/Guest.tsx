import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, uid, withToken, type EventT, type Session } from "../api";
import { useApp } from "../store";
import { t } from "../i18n/vi";
import { Icon, Numpad, Sheet } from "../components/ui";

type Phase = "idle" | "starting" | "countdown" | "shooting" | "review" | "processing" | "result" | "thanks" | "error" | "noevent";

/** Màn hình khách: chạm để bắt đầu → đếm ngược → chụp → xem lại → ghép khung → in/QR → cảm ơn → tự reset. */
export default function Guest({ testMode }: { testMode: boolean }) {
  const login = useApp((s) => s.loginWithToken);
  const [ev, setEv] = useState<EventT | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [sess, setSess] = useState<Session | null>(null);
  const [count, setCount] = useState(0);
  const [shot, setShot] = useState(0);
  const [flash, setFlash] = useState(0);
  const [err, setErr] = useState<ApiError | null>(null);
  const [printMsg, setPrintMsg] = useState("");
  const [qr, setQr] = useState("");
  const [sim, setSim] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [exitErr, setExitErr] = useState("");
  const [idleWarn, setIdleWarn] = useState(false);
  const busy = useRef(false);
  const taps = useRef<number[]>([]);
  const lastTouch = useRef(Date.now());
  const sessRef = useRef<Session | null>(null);
  const pendingRetake = useRef<number | null>(null);
  sessRef.current = sess;

  const loadEvent = useCallback(async () => {
    try {
      const r = await api<{ active: EventT | null }>("/events");
      setEv(r.active);
      const c = await api("/camera/status");
      setSim(!!c.simulated);
      setPhase((p) => (p === "noevent" && r.active ? "idle" : p));
      if (!r.active) setPhase((p) => (p === "idle" ? "noevent" : p));
    } catch { /* hiển thị ở màn chờ */ }
  }, []);
  useEffect(() => { loadEvent(); const id = setInterval(() => { if (phase === "idle" || phase === "noevent") loadEvent(); }, 4000); return () => clearInterval(id); }, [loadEvent, phase]);

  const cfg = ev?.config;
  const reset = useCallback(() => { setSess(null); setShot(0); setErr(null); setPrintMsg(""); setQr(""); setIdleWarn(false); pendingRetake.current = null; busy.current = false; setPhase(ev ? "idle" : "noevent"); }, [ev]);

  // ---- vòng chụp ----
  const doCapture = useCallback(async (s: Session, idx: number, retake: boolean) => {
    setPhase("shooting"); setFlash((f) => f + 1);
    try {
      const r = await api<Session>(`/sessions/${s.id}/capture`, { body: { shot_index: idx, retake } });
      setSess(r);
      if (r.status === "reviewing") { setPhase("review"); }
      else { const next = r.captures.filter((c) => c.status === "done").length; setShot(next); await new Promise((res) => setTimeout(res, 1100)); startCountdown(r, next, false); }
    } catch (e) {
      if (e instanceof ApiError && e.code === "RETAKE_LIMIT") { const v = await api<Session>(`/sessions/${s.id}`); setSess(v); setPhase("review"); return; }
      setErr(e instanceof ApiError ? e : new ApiError("X", t.errors.unknown)); setPhase("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startCountdown = useCallback((s: Session, idx: number, retake: boolean) => {
    const n = s.config.countdown_s;
    setShot(idx); setPhase("countdown"); setCount(n);
    let c = n;
    const id = setInterval(() => { c -= 1; if (c <= 0) { clearInterval(id); setCount(0); doCapture(s, idx, retake); } else setCount(c); }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doCapture]);

  async function begin() {
    if (busy.current || !ev) return; busy.current = true;     // chống double-tap
    setPhase("starting"); setErr(null);
    try { const s = await api<Session>("/sessions", { body: { event_id: ev.id, is_test: testMode } }); setSess(s); busy.current = false; startCountdown(s, 0, false); }
    catch (e) { busy.current = false; setErr(e instanceof ApiError ? e : new ApiError("X", t.errors.unknown)); setPhase("error"); }
  }
  async function retry() {
    const s = sessRef.current;
    setErr(null);
    if (!s) { reset(); return; }
    const fresh = await api<Session>(`/sessions/${s.id}`).catch(() => null);
    if (!fresh) { reset(); return; }
    setSess(fresh);
    const done = fresh.captures.filter((c) => c.status === "done").length;
    if (fresh.status === "reviewing") setPhase("review");
    else startCountdown(fresh, pendingRetake.current ?? done, pendingRetake.current !== null);
  }
  const retake = (idx: number) => { const s = sessRef.current; if (!s || busy.current) return; pendingRetake.current = idx; startCountdown(s, idx, true); };

  async function accept() {
    const s = sessRef.current; if (!s || busy.current) return; busy.current = true;
    setPhase("processing");
    try {
      let v = await api<Session>(`/sessions/${s.id}/render`, { body: {} });
      v = await api<Session>(`/sessions/${v.id}/finish`, { body: {} });      // hoàn tất → mở QR gallery
      setSess(v);
      setQr(withToken(`/api/v1/qr.png?data=${encodeURIComponent(v.gallery_url)}`));
      setPhase("result");
      if (v.config.print_enabled && v.config.auto_print) printNow(v, 1);
    } catch (e) { setErr(e instanceof ApiError ? e : new ApiError("X", t.errors.unknown)); setPhase("error"); }
    finally { busy.current = false; }
  }
  async function printNow(s: Session, copies: number, staffPin?: string) {
    setPrintMsg(t.guest.printing);
    try { await api(`/sessions/${s.id}/print`, { body: { copies, request_id: uid(), staff_pin: staffPin } }); setPrintMsg(t.guest.printed); }
    catch (e) { setPrintMsg(e instanceof ApiError && e.code.startsWith("QUOTA") ? t.guest.quotaOut : t.guest.printFailed); }
  }
  const cancelSession = async () => { const s = sessRef.current; if (s) await api(`/sessions/${s.id}/cancel`, { body: {} }).catch(() => 0); reset(); };

  // ---- tự reset khi không chạm ----
  useEffect(() => {
    const touch = () => { lastTouch.current = Date.now(); setIdleWarn(false); };
    window.addEventListener("pointerdown", touch);
    const id = setInterval(() => {
      if (!cfg || !["review", "result", "thanks", "error"].includes(phase)) return;
      const idle = (Date.now() - lastTouch.current) / 1000;
      if (phase === "thanks" && idle > 8) reset();
      else if (idle > cfg.idle_timeout_s) { phase === "result" ? setPhase("thanks") : cancelSession(); }
      else if (idle > cfg.idle_timeout_s - 15 && phase !== "thanks") setIdleWarn(true);
    }, 1000);
    return () => { window.removeEventListener("pointerdown", touch); clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, cfg]);
  useEffect(() => { lastTouch.current = Date.now(); }, [phase]);

  // ---- thoát kiosk: chạm 5 lần vào góc phải trên trong 3 giây, rồi nhập PIN ----
  const cornerTap = () => { const n = Date.now(); taps.current = [...taps.current.filter((x) => n - x < 3000), n]; if (taps.current.length >= 5) { taps.current = []; setExitOpen(true); } };
  async function exitPin(pin: string) {
    try { const r = await api("/auth/login", { body: { role: "operator", pin, device_name: "Thoát chế độ khách" } }); login(r.token, "operator"); useApp.getState().leaveKiosk(); location.hash = "/home"; }
    catch (e) { setExitErr(e instanceof ApiError ? e.message : t.errors.network); }
  }

  const liveSrc = withToken("/api/v1/camera/liveview.mjpg");
  const total = cfg?.shots_per_session ?? 1;
  const showLive = phase === "countdown" || phase === "shooting" || phase === "starting";
  const previews = (sess?.captures ?? []).filter((c) => c.status === "done");
  const retakesLeft = sess ? Math.max(0, sess.config.retakes_allowed - sess.retakes_used) : 0;

  return (
    <div className="kiosk" onContextMenu={(e) => e.preventDefault()}>
      <button className="exit-corner" onClick={cornerTap} aria-label="Khu vực dành cho nhân viên" tabIndex={-1} />
      <div className="kiosk-stage">
        {sim && <span className="badge sim pill-sim">{t.common.sim}{testMode ? " · " + t.common.test : ""}</span>}
        {!sim && testMode && <span className="badge warn pill-sim">{t.common.test}</span>}

        {phase === "noevent" && <div className="kiosk-col"><h1>{t.guest.noEvent}</h1><p className="sub">{t.guest.noEventHint}</p></div>}

        {phase === "idle" && ev && (
          <button onClick={begin} style={{ all: "unset", cursor: "pointer", width: "100%", height: "100%", display: "grid", placeItems: "center" }} aria-label={t.guest.welcome}>
            <div className="kiosk-col">
              <p className="sub" style={{ letterSpacing: ".08em", textTransform: "uppercase" }}>{ev.name}</p>
              <h1 style={{ fontSize: "clamp(2.4rem,9vmin,7rem)" }}>{cfg?.welcome_text || t.guest.welcome}</h1>
              <span className="btn btn-primary btn-lg"><Icon name="camera" size={36} /> {t.guest.welcome}</span>
            </div>
          </button>
        )}

        {showLive && (
          <div className="kiosk-col" style={{ gridTemplateRows: "auto 1fr auto", height: "100%" }}>
            <div className="shots" aria-label={t.guest.shotOf(shot + 1, total)}>{Array.from({ length: total }).map((_, i) => {
              const c = previews.find((p) => p.shot_index === i);
              return <div key={i} className={`shot ${c ? "done" : ""}`} style={c?.preview_asset_id ? { backgroundImage: `url(${withToken(`/api/v1/assets/${c.preview_asset_id}`)})` } : undefined} />;
            })}</div>
            <div className={`lv ${cfg?.mirror_liveview ? "mirror" : ""}`}>
              <img src={liveSrc} alt="" />
              {phase === "countdown" && count > 0 && <div className="countdown" aria-live="assertive"><span key={count}>{count}</span></div>}
              {phase === "shooting" && <div key={flash} className="flash" />}
            </div>
            <p className="sub">{phase === "countdown" ? `${t.guest.shotOf(shot + 1, total)} · ${t.guest.getReady}` : phase === "shooting" ? t.guest.smile : "…"}</p>
          </div>
        )}

        {phase === "review" && sess && (
          <div className="kiosk-col">
            <h1>{t.guest.review}</h1>
            <div className="shots" style={{ gap: "2vmin" }}>
              {previews.map((c) => (
                <div key={c.id} style={{ display: "grid", gap: "1vmin", justifyItems: "center" }}>
                  <img alt={`Ảnh ${c.shot_index + 1}`} src={withToken(`/api/v1/assets/${c.preview_asset_id}`)} style={{ height: "22vmin", maxWidth: "30vw", objectFit: "cover", borderRadius: 12, border: "2px solid var(--accent)" }} />
                  {retakesLeft > 0 && <button className="btn" onClick={() => retake(c.shot_index)}><Icon name="refresh" /> {t.guest.retake}</button>}
                </div>
              ))}
            </div>
            {retakesLeft > 0 && <p className="sub">{t.guest.retakesLeft(retakesLeft)}</p>}
            <div className="kiosk-actions"><button className="btn btn-primary btn-lg" onClick={accept}><Icon name="check" size={36} /> {t.guest.looksGood}</button></div>
          </div>
        )}

        {phase === "processing" && <div className="kiosk-col"><div className="spinner" /><h1>{t.guest.processing}</h1><p className="sub">{t.guest.processingHint}</p></div>}

        {phase === "result" && sess?.render_asset_id && (
          <div className="kiosk-col" style={{ gridTemplateColumns: "auto", maxHeight: "100%" }}>
            <h1>{t.guest.result}</h1>
            <div style={{ display: "flex", gap: "4vmin", alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
              <img className="result-img" alt="Ảnh đã ghép khung" src={withToken(`/api/v1/assets/${sess.render_asset_id}`)} style={{ maxHeight: "52vh" }} />
              <div style={{ display: "grid", gap: "1.5vmin", justifyItems: "center" }}>
                {qr && <img alt="Mã QR nhận ảnh" src={qr} style={{ width: "22vmin", height: "22vmin", borderRadius: 12, background: "#fff", padding: 8 }} />}
                <p className="sub" style={{ maxWidth: "26vmin" }}>{t.guest.scanQr}</p>
              </div>
            </div>
            {printMsg && <p className="sub" role="status">{printMsg}</p>}
            <div className="kiosk-actions">
              {sess.config.print_enabled && <button className="btn btn-lg" onClick={() => printNow(sess, sess.config.default_copies)} disabled={printMsg === t.guest.printing}><Icon name="print" size={32} /> {t.guest.print}</button>}
              <button className="btn btn-primary btn-lg" onClick={() => setPhase("thanks")}><Icon name="check" size={32} /> {t.guest.done}</button>
            </div>
          </div>
        )}

        {phase === "thanks" && <button onClick={reset} style={{ all: "unset", width: "100%", height: "100%", display: "grid", placeItems: "center", cursor: "pointer" }}><div className="kiosk-col"><h1>{t.guest.thanks}</h1><p className="sub">{t.guest.thanksHint}</p></div></button>}

        {phase === "error" && (
          <div className="kiosk-col" role="alert">
            <h1>{err?.code === "CAMERA_LEASED" ? t.guest.busy : t.guest.cameraProblem}</h1>
            <p className="sub">{err?.message}{err?.hint ? ` — ${err.hint}` : ""}</p>
            <p className="sub">{t.guest.cameraProblemHint}</p>
            <div className="kiosk-actions">
              {(err?.retryable || err?.status === 503 || err?.code === "NETWORK") && <button className="btn btn-primary btn-lg" onClick={retry}><Icon name="refresh" size={32} /> {t.guest.tryAgain}</button>}
              <button className="btn btn-lg" onClick={cancelSession}>{t.guest.cancelSession}</button>
            </div>
          </div>
        )}
      </div>
      {idleWarn && <Sheet title={t.guest.stillThere}><p className="muted">{t.guest.stillHint}</p><button className="btn btn-primary btn-lg" onClick={() => setIdleWarn(false)}>{t.common.confirm}</button></Sheet>}
      {exitOpen && <Sheet title={t.login.kioskExit} onClose={() => { setExitOpen(false); setExitErr(""); }}><p className="muted">{t.login.exitPin}</p><Numpad length={6} error={exitErr} onSubmit={exitPin} /></Sheet>}
    </div>
  );
}
