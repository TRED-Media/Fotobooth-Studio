import { useEffect, useState } from "react";
import { useApp } from "../store";
import { t } from "../i18n/vi";
import { api, type CameraStatus } from "../api";
import { Icon, StatusDot, useRoute, useInterval } from "../components/ui";
import Home from "./Home";
import Events from "./Events";
import CaptureStudio from "./CaptureStudio";
import Frames from "./Frames";
import Library from "./Library";
import Settings from "./Settings";
import { Soon } from "./Soon";
import { useBridgeLink } from "../link";

const NAV = [
  { id: "home", label: t.nav.home, icon: "home" }, { id: "events", label: t.nav.events, icon: "calendar" },
  { id: "capture", label: t.nav.capture, icon: "camera" }, { id: "beauty", label: t.nav.beauty, icon: "sparkle", soon: true },
  { id: "frames", label: t.nav.frames, icon: "frame" }, { id: "ai", label: t.nav.ai, icon: "wand", soon: true },
  { id: "library", label: t.nav.library, icon: "images" }, { id: "settings", label: t.nav.settings, icon: "gear" },
];

export default function Shell() {
  const [route, go] = useRoute();
  const page = route.split("/")[0] || "home";
  const role = useApp((s) => s.role)!;
  const logout = useApp((s) => s.logout);
  const link = useBridgeLink();
  const [cam, setCam] = useState<CameraStatus | null>(null);
  const poll = () => api<CameraStatus>("/camera/status").then(setCam).catch(() => setCam(null));
  useEffect(() => { poll(); }, []);
  useInterval(poll, 5000);
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Menu chính">
        <div className="brand row" style={{ padding: ".4rem .6rem 1rem" }}><img src="/icon.svg" width={36} height={36} alt="" /><b className="brand-name">{t.app.name}</b></div>
        {NAV.map((n) => (
          <button key={n.id} className="nav" aria-current={page === n.id ? "page" : undefined} onClick={() => go(n.id)}>
            <Icon name={n.icon} /><span>{n.label}</span>{n.soon && <small>{t.common.soon}</small>}
          </button>
        ))}
        <div className="grow spacer" />
        <div className="row small muted" style={{ padding: "0 .6rem" }} title="Liên kết thời gian thực tới Bridge"><StatusDot ok={link === "live"} /> <span className="brand-name">{link === "live" ? "Bridge: trực tuyến" : link === "demo" ? "Bridge: trình diễn" : link === "connecting" ? "Bridge: đang nối…" : "Bridge: mất liên kết"}</span></div>
        <div className="row small muted" style={{ padding: "0 .6rem" }}><StatusDot ok={!!cam?.connected} /> <span className="brand-name">{cam?.connected ? t.common.connected : t.common.disconnected}</span></div>
        <button className="nav" onClick={() => { logout(); location.hash = ""; }}><Icon name="logout" /><span>{t.login.logout}</span><small>{t.settings.role[role]}</small></button>
      </nav>
      <main className="main">
        {useApp.getState().demo && <div className="banner info" style={{ marginBottom: "1rem" }}>Bản trình diễn: dữ liệu chỉ lưu trong tab này, thiết bị là mô phỏng.</div>}
        {page === "home" && <Home go={go} />}
        {page === "events" && <Events go={go} sub={route.split("/")[1]} />}
        {page === "capture" && <CaptureStudio />}
        {page === "beauty" && <Soon title={t.soon.beautyTitle} body={t.soon.beautyBody} />}
        {page === "frames" && <Frames />}
        {page === "ai" && <Soon title={t.soon.aiTitle} body={t.soon.aiBody} />}
        {page === "library" && <Library />}
        {page === "settings" && <Settings />}
      </main>
    </div>
  );
}
