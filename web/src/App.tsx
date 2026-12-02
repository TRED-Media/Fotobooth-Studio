import { useEffect } from "react";
import { useApp } from "./store";
import { useRoute, Toasts } from "./components/ui";
import Login from "./screens/Login";
import Shell from "./screens/Shell";
import Guest from "./screens/Guest";
import { t } from "./i18n/vi";

export default function App() {
  const { role, ready, boot, logout, kiosk } = useApp();
  const [route] = useRoute();
  useEffect(() => { boot(); const f = () => logout(); window.addEventListener("fb:unauthorized", f); return () => window.removeEventListener("fb:unauthorized", f); }, [boot, logout]);
  if (!ready) return <div style={{ display: "grid", placeItems: "center", height: "100%" }} className="muted">{t.common.loading}</div>;
  let body;
  if (!role) body = <Login />;
  else if (role === "guest") body = <Guest testMode={false} />;
  else if (kiosk) body = <Guest testMode={kiosk.test} />;
  else body = <Shell key={route.split("/")[0]} />;
  return <>{body}<Toasts /></>;
}
