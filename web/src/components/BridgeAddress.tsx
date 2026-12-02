import { useState } from "react";
import { getBridgeOrigin, mixedContentProblem, normalizeBridgeInput, probeBridge, setBridgeOrigin, type ProbeResult } from "../bridge";
import { Icon } from "./ui";

const MSG: Record<string, string> = {
  unreachable: "Không kết nối được. Kiểm tra: Bridge đang chạy, cùng mạng Wi-Fi/LAN, đúng IP và cổng, tường lửa Windows cho phép (Start-Bridge.bat tự mở cổng).",
  notbridge: "Địa chỉ này phản hồi nhưng không phải Fotobooth Bridge (hoặc phiên bản quá cũ).",
};

/** Đổi địa chỉ Bridge trực tiếp trong giao diện. Lưu ở trình duyệt, tải lại trang để áp dụng. */
export default function BridgeAddress({ demo, flat }: { demo: boolean; flat?: boolean }) {
  const current = getBridgeOrigin();
  const [v, setV] = useState(current);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ProbeResult | null>(null);
  const [err, setErr] = useState("");
  const secure = location.protocol === "https:";

  const norm = () => { const n = normalizeBridgeInput(v); if (!n.ok) { setErr(n.error); return null; } setErr(""); setV(n.origin); return n.origin; };
  async function test() { const o = norm(); if (!o) return; setBusy(true); setRes(null); setRes(await probeBridge(o)); setBusy(false); }
  async function save() {
    const o = norm(); if (!o) return;
    setBusy(true); const r = await probeBridge(o); setRes(r); setBusy(false);
    if (r.state === "ok") { setBridgeOrigin(o); location.reload(); }
  }
  function reset() { setBridgeOrigin(""); location.reload(); }

  return (
    <div className={flat ? "" : "glass"} style={{ display: "grid", gap: ".9rem", height: flat ? undefined : "100%" }}>
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <span className="ico-tile"><Icon name="link" /></span>
        <div><h2>Cấu hình địa chỉ Bridge</h2>
          <p className="muted small">{current ? <>Đang kết nối tới <b>{current}</b>.</> : demo ? <>Chưa kết nối Bridge, đang ở <b>chế độ trình diễn</b>.</> : <>Đang dùng máy chủ đã phục vụ trang này (khuyến nghị).</>} Nhập địa chỉ Bridge để kết nối với thiết bị (máy ảnh, máy in…).</p></div>
      </div>
      <label className="field"><span>Địa chỉ Bridge {secure ? "(HTTPS)" : ""}</span>
        <div style={{ position: "relative" }}>
          <input className="input" style={{ paddingRight: 52 }} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            aria-label="Địa chỉ Bridge" placeholder={secure ? "https://192.168.1.20:8443" : "192.168.1.20:8080"} value={v}
            onChange={(e) => { setV(e.target.value); setRes(null); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && save()} />
          {v && <button type="button" aria-label="Xoá" onClick={() => { setV(""); setRes(null); }} style={{ position: "absolute", right: 6, top: 4, width: 44, height: 44, border: 0, background: "transparent", color: "var(--muted)", cursor: "pointer" }}><Icon name="x" size={20} /></button>}
        </div>
      </label>
      <p className="muted small" style={{ marginTop: "-.5rem" }}>Ví dụ: {secure ? "https://192.168.1.20:8443" : "192.168.1.20 hoặc http://192.168.1.20:8080"}</p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn" style={{ flex: "1 1 140px" }} onClick={test} disabled={busy}><Icon name="activity" size={20} /> Kiểm tra</button>
        <button className="btn btn-primary" style={{ flex: "1.4 1 180px" }} onClick={save} disabled={busy}><Icon name="link" size={20} /> Lưu &amp; kết nối</button>
        {current && <button className="btn btn-ghost" onClick={reset} disabled={busy}>Dùng máy chủ hiện tại</button>}
      </div>
      {err && <div className="banner err" role="alert">{err}</div>}
      {res?.state === "ok" && <div className="banner ok" role="status">Kết nối được · Bridge v{res.version} · {res.tls ? "HTTPS/WSS bảo mật" : "HTTP trong LAN"}</div>}
      {res?.state === "mixed" && <div className="banner err" role="alert">Trình duyệt chặn: trang HTTPS không được gọi HTTP tới máy khác (mixed content). Dùng địa chỉ <code>https://…:8443</code> hoặc mở trang trực tiếp từ Bridge qua <code>http://IP:8080</code>.</div>}
      {res && (res.state === "unreachable" || res.state === "notbridge") && <div className="banner err" role="alert">{MSG[res.state]}{secure && res.state === "unreachable" ? " Với HTTPS: thiết bị phải tin cậy chứng chỉ ca.crt của Bridge, và trên Chrome/Edge cần cho phép truy cập mạng nội bộ khi trình duyệt hỏi." : ""}</div>}
      {!!current && mixedContentProblem(current) && <div className="banner err" role="alert">Địa chỉ đã lưu bị trình duyệt chặn (mixed content). Hãy đổi sang HTTPS hoặc mở Bridge trực tiếp.</div>}
    </div>
  );
}
