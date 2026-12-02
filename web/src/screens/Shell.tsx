import { useEffect, useState } from "react";
import { t } from "../i18n/vi";
import { api, type CameraStatus } from "../api";
import { BrandMark, Icon, StatusDot, useRoute, useInterval } from "../components/ui";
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
  const link = useBridgeLink();
  const [cam, setCam] = useState<CameraStatus | null>(null);
  const poll = () => api<CameraStatus>("/camera/status").then(setCam).catch(() => setCam(null));
  useEffect(() => { poll(); }, []);
  useInterval(poll, 5000);
  const linkText = link === "live" ? "Bridge: trực tuyến" : link === "demo" ? "Bridge: trình diễn" : link === "connecting" ? "Bridge: đang nối…" : "Bridge: mất liên kết";
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Menu chính">
        <div className="brand-box row" style={{ flexWrap: "nowrap", gap: ".8rem" }}><BrandMark /><div><b className="brand-name" style={{ fontSize: "1.2rem" }}>{t.app.name}</b><small>Fotobooth chuyên nghiệp cho sự kiện</small></div></div>
        {NAV.map((n) => (
          <button key={n.id} className="nav" aria-current={page === n.id ? "page" : undefined} onClick={() => go(n.id)}>
            <Icon name={n.icon} /><span>{n.label}</span>{n.soon && <small title={t.common.soon} aria-label={t.common.soon} style={{ width: 8, height: 8, padding: 0, background: "var(--accent)" }} />}
          </button>
        ))}
        <div className="grow spacer" />
        <div className="side-foot small muted" style={{ display: "grid", gap: ".4rem", padding: "0 .6rem", position: "relative", zIndex: 1 }}>
          <div className="row" style={{ gap: ".5rem" }} title="Liên kết thời gian thực tới Bridge"><StatusDot ok={link === "live" || link === "demo"} /> <span className="brand-name">{linkText}</span></div>
          <div className="row" style={{ gap: ".5rem" }}><StatusDot ok={!!cam?.connected} /> <span className="brand-name">{cam?.connected ? t.common.connected : t.common.disconnected}</span></div>
        </div>
      </nav>
      <main className="main">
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
