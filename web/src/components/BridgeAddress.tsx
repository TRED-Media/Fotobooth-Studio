import { useState } from "react";
import { getBridgeOrigin, mixedContentProblem, normalizeBridgeInput, probeBridge, setBridgeOrigin, type ProbeResult } from "../bridge";
import { Icon } from "./ui";

const MSG: Record<ProbeResult["state"], string> = {
  ok: "", mixed: "", unreachable: "Không kết nối được. Kiểm tra: Bridge đang chạy, cùng mạng Wi-Fi/LAN, đúng IP và cổng, tường lửa Windows cho phép (Start-Bridge.bat tự mở cổng).",
  notbridge: "Địa chỉ này phản hồi nhưng không phải Fotobooth Bridge (hoặc phiên bản quá cũ).",
};

/** Đổi địa chỉ Bridge trực tiếp trong giao diện. Lưu ở trình duyệt, tải lại trang để áp dụng. */
export default function BridgeAddress({ demo }: { demo: boolean }) {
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
    <div className="card" style={{ display: "grid", gap: ".8rem" }}>
      <h2 className="row" style={{ gap: ".5rem" }}><Icon name="wifi" size={20} /> Địa chỉ Bridge</h2>
      <p className="muted small">
        {current ? <>Đang kết nối tới <b>{current}</b>.</> : demo ? <>Chưa kết nối Bridge — đang ở <b>chế độ trình diễn</b>.</> : <>Đang dùng máy chủ đã phục vụ trang này (khuyến nghị).</>}
        {" "}Nhập IP máy Windows chạy Bridge, ví dụ <code>192.168.1.20</code>{secure ? <> hoặc <code>https://192.168.1.20:8443</code></> : null}.
      </p>
      {secure && <div className="banner info small">Trang này chạy HTTPS nên chỉ kết nối được tới Bridge bật HTTPS (cổng 8443, đã cài chứng chỉ trên thiết bị này). Cách đơn giản hơn: mở trực tiếp <code>http://IP-máy-Windows:8080</code> trên iPad/iPhone/máy tính — chạy được cả khi mất Internet.</div>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <input className="input" style={{ flex: "1 1 220px" }} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-label="Địa chỉ Bridge" placeholder={secure ? "https://192.168.1.20:8443" : "192.168.1.20:8080"} value={v}
          onChange={(e) => { setV(e.target.value); setRes(null); setErr(""); }} onKeyDown={(e) => e.key === "Enter" && save()} />
        <button className="btn" onClick={test} disabled={busy}>Kiểm tra</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>Lưu &amp; kết nối</button>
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
