// CHẾ ĐỘ TRÌNH DIỄN: bridge giả chạy hoàn toàn trong trình duyệt (dùng khi không có bridge thật, ví dụ bản đăng trên Vercel).
// Không có máy ảnh/máy in thật; dữ liệu chỉ tồn tại trong tab này. Mọi nhãn hiển thị là “Chế độ mô phỏng”.
import QRCode from "qrcode";

export const DEMO_PIN = "123456";
const now = () => Date.now() / 1000;
const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 12)}`;
class DemoErr extends Error { constructor(public code: string, message: string, public status = 400, public hint = "") { super(message); } }

const FRAMES = [
  { name: "4×6 · 1 ảnh", width_px: 1200, height_px: 1800, dpi: 300, background: "#ffffff", slots: [{ x: 60, y: 60, w: 1080, h: 1380, radius: 0 }], elements: [{ text: "{event_name}", y: 1500, size: 72, color: "#1b1b1f" }, { text: "{date}", y: 1620, size: 40, color: "#6b6b73" }] },
  { name: "4×6 · 2 ảnh", width_px: 1200, height_px: 1800, dpi: 300, background: "#fff7ef", slots: [{ x: 60, y: 60, w: 1080, h: 720, radius: 24 }, { x: 60, y: 810, w: 1080, h: 720, radius: 24 }], elements: [{ text: "{event_name}", y: 1580, size: 64, color: "#1b1b1f" }] },
  { name: "2×6 · Photo strip 4 ảnh", width_px: 600, height_px: 1800, dpi: 300, background: "#111114", slots: [0, 1, 2, 3].map((i) => ({ x: 30, y: 30 + i * 400, w: 540, h: 370, radius: 0 })), elements: [{ text: "{event_name}", y: 1650, size: 40, color: "#ffd166" }] },
].map((f, i) => ({ id: `frm_demo${i}`, name: f.name, builtin: true, slots: f.slots.length, width_px: f.width_px, height_px: f.height_px, definition: f }));

const DEFAULT_CFG = { shots_per_session: 2, countdown_s: 3, retakes_allowed: 2, frame_id: "frm_demo1", print_enabled: true, auto_print: false, default_copies: 1, print_quota_event: 200, print_quota_session: 2, paper: { width_in: 4, height_in: 6 }, idle_timeout_s: 120, theme: "toi-sang", welcome_text: "Chạm để bắt đầu", mirror_liveview: true };

interface Ev { id: string; name: string; client: string; venue: string; event_date: string; status: string; version: number; config: any; updated_at: number }
const events: Ev[] = [];
const sessions: Record<string, any> = {};
const assets = new Map<string, string>();       // id → blob URL
const jobs: any[] = [];
let paused = false; let leaseHolder: string | null = null; let role = "operator"; const devices: any[] = [];
let printerSelected = "Máy in mô phỏng 4×6";

// ---------- vẽ ảnh bằng canvas ----------
function scene(w: number, h: number, label: string, t = Date.now() / 1000): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d")!;
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#2d2d6e"); gr.addColorStop(1, "#6b4a46"); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const cx = w / 2 + Math.sin(t * 0.8) * w * 0.08;
  [[-0.18, "#dfb496", "#e65a5a"], [0, "#c49878", "#508cdc"], [0.18, "#966a50", "#f0c850"]].forEach(([dx, skin, shirt]) => {
    const x = cx + (dx as number) * w, r = h * 0.11;
    g.fillStyle = shirt as string; g.beginPath(); g.roundRect(x - r * 1.5, h * 0.42, r * 3, h * 0.53, r * 0.6); g.fill();
    g.fillStyle = skin as string; g.beginPath(); g.arc(x, h * 0.3, r, 0, Math.PI * 2); g.fill();
  });
  const fs = Math.max(14, w / 28); g.fillStyle = "#000"; g.fillRect(0, 0, w, fs * 2); g.fillStyle = "#ffc800"; g.font = `700 ${fs}px "Be Vietnam Pro", sans-serif`; g.textBaseline = "top"; g.fillText(label, fs / 2, fs / 2);
  return c;
}
const toBlobUrl = (c: HTMLCanvasElement, q = 0.9) => new Promise<string>((res) => c.toBlob((b) => res(URL.createObjectURL(b!)), "image/jpeg", q));
function cover(g: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
async function renderFrame(def: any, photos: HTMLCanvasElement[], vars: Record<string, string>) {
  try { await document.fonts.load('700 40px "Be Vietnam Pro"'); } catch { /* font optional */ }
  const c = document.createElement("canvas"); c.width = def.width_px; c.height = def.height_px; const g = c.getContext("2d")!;
  g.fillStyle = def.background; g.fillRect(0, 0, c.width, c.height);
  def.slots.forEach((s: any, i: number) => { const p = photos[i % photos.length]; g.save(); g.beginPath(); g.roundRect(s.x, s.y, s.w, s.h, s.radius || 0); g.clip(); cover(g, p, s.x, s.y, s.w, s.h); g.restore(); });
  g.textBaseline = "top"; g.textAlign = "center";
  def.elements.forEach((e: any) => { let t = e.text; for (const k in vars) t = t.replace(`{${k}}`, vars[k]); g.fillStyle = e.color; g.font = `700 ${e.size}px "Be Vietnam Pro", sans-serif`; g.fillText(t, c.width / 2, e.y); });
  return toBlobUrl(c, 0.95);
}

export function demoLiveFrame(canvas: HTMLCanvasElement) {
  const s = scene(canvas.width, canvas.height, "CHẾ ĐỘ TRÌNH DIỄN · Xem trực tiếp"); canvas.getContext("2d")!.drawImage(s, 0, 0);
}
export function demoQrDataUrl(data: string): string {
  const q = QRCode.create(data, { errorCorrectionLevel: "M" }); const n = q.modules.size, k = 8, m = 2; const c = document.createElement("canvas"); c.width = c.height = (n + m * 2) * k;
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#000";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(x, y)) g.fillRect((x + m) * k, (y + m) * k, k, k);
  return c.toDataURL("image/png");
}
export const demoAssetUrl = (id: string) => assets.get(id) ?? "";

// ---------- logic ----------
const need = (r: string) => { const rank: any = { guest: 0, operator: 1, expert: 2 }; if (rank[role] < rank[r]) throw new DemoErr("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này", 403); };
const activeEvent = () => events.find((e) => e.status === "active") ?? null;
function sessView(s: any) {
  const caps = s.captures.filter((c: any) => c.status !== "replaced");
  return { ...s, captures: caps, shots_done: caps.filter((c: any) => c.status === "done").length, retakes_used: s.captures.filter((c: any) => c.status === "replaced").length, prints: jobs.filter((j) => j.session_id === s.id) };
}
function tickJobs() { jobs.forEach((j) => { if (j.status === "queued" && !paused && now() - j.created_at > 1) j.status = "sent"; if (j.status === "sent" && now() - j.created_at > 2) j.status = "done"; }); }

export async function demoApi(path: string, method: string, body: any): Promise<any> {
  const [p, qs] = path.split("?"); const q = new URLSearchParams(qs ?? ""); const seg = p.split("/").filter(Boolean);
  await new Promise((r) => setTimeout(r, 40));
  if (!events.length) {
    const e: Ev = { id: rid("evt"), name: "Sự kiện trình diễn", client: "Fotobooth.vn", venue: "Bản dùng thử trên trình duyệt", event_date: new Date().toISOString().slice(0, 10), status: "active", version: 1, config: { ...DEFAULT_CFG }, updated_at: now() }; events.push(e);
  }
  const m = `${method} ${seg[0] ?? ""}`;
  switch (m) {
    case "POST auth": {
      if (seg[1] === "guest") { role = "guest"; return { token: "demo-guest", role: "guest" }; }
      if (seg[1] === "login") { if (body.pin !== DEMO_PIN) throw new DemoErr("BAD_PIN", "Mã PIN không đúng", 401); role = body.role; return { token: "demo-" + body.role, role: body.role }; }
      if (seg[1] === "pair") throw new DemoErr("BAD_PAIR_CODE", "Bản trình diễn không hỗ trợ ghép nối thiết bị", 401);
      if (seg[1] === "pairing") { need("operator"); return { code: "123456", expires_in: 300, role: body.role, url: location.origin }; }
      break;
    }
    case "GET auth": return { device_id: "demo", role, name: "Trình diễn" };
    case "GET devices": need("operator"); return { devices };
    case "DELETE devices": return { ok: true };
    case "GET camera": if (seg[1] === "status") return { driver: "demo", connected: true, model: "Máy ảnh mô phỏng (trình duyệt)", simulated: true, battery: 100, shots_available: 9999, liveview: true, error: "", lease: leaseHolder, hardware_verified: false };
      if (seg[1] === "capabilities") return { liveview: true, capture_still: true, props: { iso: ["Auto", 100, 200, 400, 800], aperture: [2.8, 4, 5.6, 8] } }; break;
    case "POST camera": if (seg[1] === "release") { const h = leaseHolder; if (h && sessions[h]) sessions[h].status = "cancelled"; leaseHolder = null; return { released: h }; } return { ok: true, model: "Máy ảnh mô phỏng" };
    case "GET frames": return { frames: FRAMES };
    case "GET events": if (seg[1]) return events.find((e) => e.id === seg[1]); return { events: events.filter((e) => q.get("include_archived") === "true" || e.status !== "archived"), active: activeEvent() };
    case "POST events": {
      need("operator");
      if (seg[1] === "import") { const e = { ...body.event, config: { ...DEFAULT_CFG, ...body.event.config } }; return mkEvent(e.name + " (nhập vào)", e.client, e.venue, e.event_date, e.config); }
      if (seg[1] && seg[2]) { const e = events.find((x) => x.id === seg[1])!; if (seg[2] === "activate") { events.forEach((x) => x.status === "active" && (x.status = "draft")); e.status = "active"; } if (seg[2] === "archive") e.status = "archived"; if (seg[2] === "duplicate") return mkEvent(e.name + " (bản sao)", e.client, e.venue, e.event_date, e.config); return e; }
      if (!String(body.name ?? "").trim()) throw new DemoErr("EVENT_NAME_REQUIRED", "Vui lòng nhập tên sự kiện");
      return mkEvent(body.name, body.client, body.venue, body.event_date, body.config);
    }
    case "PATCH events": { need("operator"); const e = events.find((x) => x.id === seg[1])!; Object.assign(e, { name: body.name ?? e.name, client: body.client ?? e.client, venue: body.venue ?? e.venue, event_date: body.event_date ?? e.event_date, config: { ...e.config, ...(body.config ?? {}) }, version: e.version + 1 }); return e; }
    case "GET sessions": if (seg[1]) return sessView(sessions[seg[1]]); need("operator"); return { sessions: Object.values(sessions).reverse().map(sessView) };
    case "POST sessions": return sessionAction(seg, body);
    case "GET dashboard": { need("operator"); tickJobs(); const ev = activeEvent(); const ss = Object.values(sessions); return { camera: await demoApi("/camera/status", "GET", null), event: ev, stats: { sessions: ss.length, completed: ss.filter((s: any) => s.status === "completed").length, photos: ss.reduce((a: number, s: any) => a + s.captures.filter((c: any) => c.status === "done").length, 0), prints: jobs.filter((j) => !j.is_test).reduce((a, j) => a + j.copies, 0) }, print: { counts: {}, paused, simulated: true, printer: printerSelected, printers: [{ name: printerSelected, status: "ready" }] }, disk_free_gb: 99, booth: "Bản trình diễn", base_url: location.origin }; }
    case "GET diagnostics": return { checks: [{ id: "camera", name: "Máy ảnh", ok: true, detail: "Mô phỏng (trình duyệt)" }, { id: "printer", name: "Máy in", ok: true, detail: "Mô phỏng" }, { id: "disk", name: "Dung lượng", ok: true, detail: "Không áp dụng" }] };
    case "GET printers": return { printers: [{ name: "Máy in mô phỏng 4×6", status: "ready", default: true }], selected: printerSelected, driver: "demo", simulated: true };
    case "PUT printers": printerSelected = body.name; return { ok: true };
    case "GET print-jobs": tickJobs(); return { jobs: [...jobs].reverse(), paused, counts: {} };
    case "POST print-jobs": { const j = jobs.find((x) => x.id === seg[1])!; if (seg[2] === "cancel") j.status = "cancelled"; else j.status = "queued"; return j; }
    case "POST print-queue": paused = !!body.paused; return { paused };
  }
  throw new DemoErr("NOT_FOUND", "Tính năng này chưa có trong bản trình diễn", 404);
}
function mkEvent(name: string, client = "", venue = "", date = "", cfg: any = {}): Ev {
  const e: Ev = { id: rid("evt"), name, client, venue, event_date: date, status: "draft", version: 1, config: { ...DEFAULT_CFG, ...cfg }, updated_at: now() }; events.push(e); return e;
}
async function sessionAction(seg: string[], body: any) {
  if (!seg[1]) {
    const ev = events.find((e) => e.id === body.event_id)!; if (leaseHolder && sessions[leaseHolder]?.status !== "cancelled" && sessions[leaseHolder]?.status !== "completed") { sessions[leaseHolder].status = "cancelled"; }
    const id = rid("ses"); leaseHolder = id;
    sessions[id] = { id, event_id: ev.id, status: "capturing", is_test: !!body.is_test, config: JSON.parse(JSON.stringify(ev.config)), error: null, gallery_token: rid("g"), gallery_url: location.origin, prints_used: 0, render_asset_id: null, captures: [], created_at: now() };
    return sessView(sessions[id]);
  }
  const s = sessions[seg[1]]; if (!s) throw new DemoErr("NOT_FOUND", "Không tìm thấy phiên chụp", 404); const act = seg[2];
  if (act === "capture") {
    if (s.status !== "capturing" && s.status !== "reviewing") throw new DemoErr("BAD_STATE", "Phiên không ở trạng thái chụp", 409);
    const cur = s.captures.find((c: any) => c.shot_index === body.shot_index && c.status === "done");
    if (cur && !body.retake) return sessView(s);
    if (body.retake) { if (s.captures.filter((c: any) => c.status === "replaced").length >= s.config.retakes_allowed) throw new DemoErr("RETAKE_LIMIT", "Đã hết số lần chụp lại", 409); if (cur) cur.status = "replaced"; }
    await new Promise((r) => setTimeout(r, 180));
    const idx = body.shot_index, c = scene(1200, 800, `CHẾ ĐỘ TRÌNH DIỄN · Ảnh #${s.captures.length + 1}`);
    const aid = rid("ast"), pid = rid("ast"); assets.set(aid, await toBlobUrl(c)); const th = scene(480, 320, `Ảnh #${idx + 1}`); assets.set(pid, await toBlobUrl(th, 0.8));
    s.captures.push({ id: rid("cap"), shot_index: idx, status: "done", asset_id: aid, preview_asset_id: pid, error: null, source: "demo" }); (s._photos ??= {})[idx] = c;
    if (s.captures.filter((x: any) => x.status === "done").length >= s.config.shots_per_session) s.status = "reviewing";
    return sessView(s);
  }
  if (act === "render") {
    const ev = events.find((e) => e.id === s.event_id)!; const fr = FRAMES.find((f) => f.id === (body.frame_id ?? s.config.frame_id)) ?? FRAMES[1];
    const photos = Object.keys(s._photos).sort().map((k) => s._photos[k]);
    const aid = rid("ast"); assets.set(aid, await renderFrame(fr.definition, photos, { event_name: ev.name, date: new Date().toLocaleDateString("vi-VN") })); s.render_asset_id = aid; if (s.status === "reviewing") s.status = "ready"; return sessView(s);
  }
  if (act === "print") {
    if (!s.render_asset_id) throw new DemoErr("NOT_RENDERED", "Cần ghép khung trước khi in", 409);
    if (!s.is_test && s.prints_used + body.copies > s.config.print_quota_session && !body.staff_pin) throw new DemoErr("QUOTA_SESSION", "Đã hết lượt in của phiên này", 409, "Nhân viên nhập PIN để in thêm");
    if (body.staff_pin && body.staff_pin !== DEMO_PIN) throw new DemoErr("BAD_PIN", "Mã PIN không đúng", 401);
    const ex = jobs.find((j) => j.key === s.id + body.request_id); if (ex) return ex;
    const j = { id: rid("pj"), key: s.id + body.request_id, session_id: s.id, status: "queued", copies: body.copies, error: null, created_at: now(), printer_name: printerSelected, is_test: s.is_test ? 1 : 0 }; jobs.push(j); s.prints_used += body.copies; return j;
  }
  if (act === "finish") { if (s.status === "reviewing" && !s.render_asset_id) await sessionAction(["", s.id, "render"], {}); s.status = "completed"; if (leaseHolder === s.id) leaseHolder = null; return sessView(s); }
  if (act === "cancel") { s.status = "cancelled"; if (leaseHolder === s.id) leaseHolder = null; return sessView(s); }
  throw new DemoErr("NOT_FOUND", "Không hỗ trợ", 404);
}
export { DemoErr };
