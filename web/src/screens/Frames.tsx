import { useEffect, useState } from "react";
import { api, type Frame } from "../api";
import { t } from "../i18n/vi";
import { FramePreview, PageHead } from "../components/ui";

export default function Frames() {
  const [frames, setFrames] = useState<Frame[]>([]);
  useEffect(() => { api("/frames").then((r) => setFrames(r.frames)).catch(() => 0); }, []);
  return (
    <div className="page">
      <PageHead eyebrow="THIẾT KẾ" title={t.nav.frames} sub="Khung in dựng sẵn, đúng kích thước và DPI" />
      <div className="banner info">{t.soon.designer}</div>
      <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))" }}>
        {frames.map((f) => <article key={f.id} className="card" style={{ display: "grid", gap: ".6rem", justifyItems: "center" }}><FramePreview def={f.definition} width={150} /><b>{f.name}</b><span className="muted small">{f.width_px}×{f.height_px}px · {f.definition.dpi} DPI · {f.slots} ảnh</span></article>)}
      </div>
    </div>
  );
}
