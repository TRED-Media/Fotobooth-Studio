// Kết nối thời gian thực tới Bridge (WS, tự thành WSS khi bridge/trang dùng HTTPS). Chỉ báo "đã liên kết" + tự nối lại.
import { useEffect, useState } from "react";
import { getToken, isDemo } from "./api";
import { wsUrl } from "./bridge";

export type Link = "live" | "connecting" | "offline" | "demo";
export function useBridgeLink(): Link {
  const [s, set] = useState<Link>(isDemo ? "demo" : "connecting");
  useEffect(() => {
    if (isDemo) { set("demo"); return; }
    let ws: WebSocket | null = null, stop = false, tries = 0, timer: ReturnType<typeof setTimeout>, ping: ReturnType<typeof setInterval>;
    const open = () => {
      const tok = getToken(); if (!tok) { set("offline"); return; }
      set(tries ? "offline" : "connecting");
      try { ws = new WebSocket(wsUrl("/api/v1/ws", tok)); } catch { set("offline"); return; }
      ws.onmessage = () => { tries = 0; set("live"); };
      ws.onopen = () => { clearInterval(ping); ping = setInterval(() => { try { ws?.send("ping"); } catch { /* đóng */ } }, 15000); };
      ws.onclose = () => { clearInterval(ping); if (stop) return; set("offline"); tries++; timer = setTimeout(open, Math.min(1000 * 2 ** tries, 15000)); };
      ws.onerror = () => ws?.close();
    };
    open();
    return () => { stop = true; clearTimeout(timer); clearInterval(ping); ws?.close(); };
  }, []);
  return s;
}
