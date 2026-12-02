import { t } from "../i18n/vi";
import { PageHead } from "../components/ui";
export function Soon({ title, body }: { title: string; body: string }) {
  return (
    <div className="page"><PageHead eyebrow="SẮP RA MẮT" title={title} />
      <div className="card" style={{ display: "grid", gap: ".6rem" }}><span className="badge warn" style={{ justifySelf: "start" }}>{t.common.unavailable}</span><p>{body}</p></div>
    </div>
  );
}
