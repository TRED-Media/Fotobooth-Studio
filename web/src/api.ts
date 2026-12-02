// Client gọi bridge API v1. Token lưu sessionStorage (khách/vận hành) — không bao giờ ghi log.
import { apiBase, getBridgeOrigin } from "./bridge";
import { demoApi, demoAssetUrl, demoQrDataUrl, DemoErr } from "./demo";
export const API = "/api/v1";

// Chế độ trình diễn: bật khi không có bridge thật (xem demo.ts)
export let isDemo = false;
export async function detectDemo(): Promise<boolean> {
  try {
    const ctl = new AbortController(); const id = setTimeout(() => ctl.abort(), 2500);
    // Đã cấu hình địa chỉ bridge riêng → luôn là chế độ thật (nếu mất kết nối sẽ báo lỗi, không lặng lẽ chuyển sang demo)
    if (getBridgeOrigin()) { isDemo = false; clearTimeout(id); return false; }
    const r = await fetch(API + "/health", { signal: ctl.signal }); clearTimeout(id);
    isDemo = !(r.ok && (r.headers.get("content-type") ?? "").includes("json"));
  } catch { isDemo = true; }
  return isDemo;
}

export class ApiError extends Error {
  constructor(public code: string, message: string, public hint = "", public status = 0, public retryable = false) {
    super(message);
  }
}

let token: string | null = null;
try { token = sessionStorage.getItem("fb_token"); } catch { /* private mode */ }
export const getToken = () => token;
export function setToken(t: string | null) {
  token = t;
  try { t ? sessionStorage.setItem("fb_token", t) : sessionStorage.removeItem("fb_token"); } catch { /* ignore */ }
}
export const withToken = (url: string) => {
  if (isDemo) {
    const a = url.match(/\/assets\/([^?]+)/); if (a) return demoAssetUrl(a[1]);
    const q = url.match(/qr\.png\?data=([^&]+)/); if (q) return demoQrDataUrl(decodeURIComponent(q[1]));
    return url;
  }
  const abs = url.startsWith("/") ? apiBase() + url : url;
  return token ? `${abs}${abs.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}` : abs;
};

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  if (isDemo) {
    try { return await demoApi(path, opts.method ?? (opts.body !== undefined ? "POST" : "GET"), opts.body) as T; }
    catch (e) { if (e instanceof DemoErr) throw new ApiError(e.code, e.message, e.hint, e.status); throw e; }
  }
  let res: Response;
  try {
    res = await fetch(apiBase() + API + path, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: { ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("NETWORK", "Không kết nối được tới máy chủ Fotobooth", "Kiểm tra mạng Wi-Fi/LAN và chương trình cầu nối trên máy chủ", 0, true);
  }
  if (!res.ok) {
    let j: any = null;
    try { j = await res.json(); } catch { /* ignore */ }
    const e = j?.error;
    if (res.status === 401 && token) { window.dispatchEvent(new Event("fb:unauthorized")); }
    throw new ApiError(e?.code ?? "HTTP_" + res.status, e?.message ?? "Đã có lỗi xảy ra", e?.hint ?? "", res.status, !!e?.retryable);
  }
  return res.json() as Promise<T>;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36));

export interface Capture { id: string; shot_index: number; status: string; asset_id: string | null; preview_asset_id: string | null; error: string | null; source: string }
export interface Session {
  id: string; event_id: string; status: string; is_test: boolean; config: EventConfig; error: string | null; gallery_token: string;
  gallery_url: string; prints_used: number; render_asset_id: string | null; captures: Capture[]; shots_done: number; retakes_used: number; prints: { id: string; status: string; copies: number; error: string | null }[];
  created_at: number;
}
export interface EventConfig {
  shots_per_session: number; countdown_s: number; retakes_allowed: number; frame_id: string | null; print_enabled: boolean; auto_print: boolean;
  default_copies: number; print_quota_event: number; print_quota_session: number; paper: { width_in: number; height_in: number };
  idle_timeout_s: number; welcome_text: string; mirror_liveview: boolean;
}
export interface EventT { id: string; name: string; client: string; venue: string; event_date: string; status: "draft" | "active" | "archived"; version: number; config: EventConfig }
export interface Frame { id: string; name: string; builtin: boolean; slots: number; width_px: number; height_px: number; definition: any }
export interface CameraStatus {
  driver: string; connected: boolean; model: string; simulated: boolean; battery: number | null; shots_available: number | null;
  liveview: boolean; error: string; error_code?: string; hint?: string; hardware_verified: boolean;
}
