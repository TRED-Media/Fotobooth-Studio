// Địa chỉ Bridge: mặc định cùng nguồn (bridge phục vụ giao diện). Có thể đổi trong Cài đặt/Đăng nhập,
// lưu localStorage — dùng khi giao diện chạy trên Vercel hoặc máy chủ nằm ở IP khác.
const KEY = "fb_bridge";

export type Normalized = { ok: true; origin: string } | { ok: false; error: string };

/** "192.168.1.20", "192.168.1.20:8443", "booth.local", "https://x:8443/" → origin chuẩn hoá. */
export function normalizeBridgeInput(raw: string, pageProtocol: string = location.protocol): Normalized {
  let v = (raw ?? "").trim();
  if (!v) return { ok: false, error: "Chưa nhập địa chỉ" };
  if (/^wss?:\/\//i.test(v)) v = v.replace(/^ws/i, "http");
  if (!/^https?:\/\//i.test(v)) v = (pageProtocol === "https:" ? "https://" : "http://") + v;
  let u: URL;
  try { u = new URL(v); } catch { return { ok: false, error: "Địa chỉ không hợp lệ" }; }
  if (!u.hostname || /\s/.test(u.hostname)) return { ok: false, error: "Địa chỉ không hợp lệ" };
  if (u.username || u.password) return { ok: false, error: "Không nhập tài khoản/mật khẩu vào địa chỉ" };
  if (!u.port) u.port = u.protocol === "https:" ? "8443" : "8080";
  return { ok: true, origin: u.origin };
}

export const getBridgeOrigin = (): string => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export function setBridgeOrigin(origin: string) {
  try { origin ? localStorage.setItem(KEY, origin) : localStorage.removeItem(KEY); } catch { /* private mode */ }
}

export const isLocalHost = (h: string) => ["localhost", "127.0.0.1", "[::1]", "::1"].includes(h) || h.endsWith(".localhost");

/** Trang HTTPS không được gọi HTTP tới máy khác (mixed content). localhost là ngoại lệ của trình duyệt. */
export function mixedContentProblem(origin: string, pageProtocol: string = location.protocol): boolean {
  if (!origin || pageProtocol !== "https:") return false;
  try { const u = new URL(origin); return u.protocol === "http:" && !isLocalHost(u.hostname); } catch { return false; }
}

export const apiBase = (): string => getBridgeOrigin();
export const wsUrl = (path: string, token: string | null, origin = getBridgeOrigin(), loc: Location = location): string => {
  const base = origin || `${loc.protocol}//${loc.host}`;
  return base.replace(/^http/, "ws") + path + (token ? `?t=${encodeURIComponent(token)}` : "");
};

export type ProbeResult =
  | { state: "ok"; version: string; tls: boolean; baseUrl: string }
  | { state: "mixed" } | { state: "unreachable" } | { state: "notbridge" };

/** Kiểm tra kết nối tới một địa chỉ bridge và phân loại nguyên nhân lỗi để hướng dẫn người dùng. */
export async function probeBridge(origin: string, timeoutMs = 4000): Promise<ProbeResult> {
  if (mixedContentProblem(origin)) return { state: "mixed" };
  const ctl = new AbortController(); const id = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(origin + "/api/v1/health", { signal: ctl.signal });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return { state: "notbridge" };
    const j = await r.json();
    if (!j?.ok || !j?.version) return { state: "notbridge" };
    let baseUrl = origin, tls = origin.startsWith("https:");
    try { const n = await (await fetch(origin + "/api/v1/net", { signal: ctl.signal })).json(); baseUrl = n.base_url ?? origin; tls = !!n.tls; } catch { /* cũ hơn */ }
    return { state: "ok", version: j.version, tls, baseUrl };
  } catch { return { state: "unreachable" }; } finally { clearTimeout(id); }
}
