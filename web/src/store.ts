import { create } from "zustand";
import { api, setToken, getToken, ApiError } from "./api";

export type Role = "guest" | "operator" | "expert";
interface Toast { id: number; text: string; kind: "ok" | "err" | "info" }
interface AppState {
  role: Role | null; ready: boolean; toasts: Toast[]; kiosk: { test: boolean } | null;
  enterKiosk: (test: boolean) => void; leaveKiosk: () => void;
  loginWithToken: (token: string, role: Role) => void; logout: () => void; boot: () => Promise<void>;
  toast: (text: string, kind?: Toast["kind"]) => void;
}
let tid = 0;
export const useApp = create<AppState>((set, get) => ({
  role: null, ready: false, toasts: [], kiosk: null,
  enterKiosk: (test) => set({ kiosk: { test } }), leaveKiosk: () => set({ kiosk: null }),
  loginWithToken: (token, role) => { setToken(token); set({ role }); },
  logout: () => { setToken(null); set({ role: null, kiosk: null }); },
  toast: (text, kind = "info") => {
    const id = ++tid;
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== id) }), kind === "err" ? 6000 : 3500);
  },
  boot: async () => {
    if (getToken()) {
      try { const me = await api<{ role: Role }>("/auth/me"); set({ role: me.role, ready: true }); return; } catch { setToken(null); }
    }
    set({ ready: true });
  },
}));
export const errText = (e: unknown) => (e instanceof ApiError ? e.message + (e.hint ? ` — ${e.hint}` : "") : "Đã có lỗi xảy ra");
