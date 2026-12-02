import { t } from "../i18n/vi";
export function Soon({ title, body }: { title: string; body: string }) {
  return (
    <div className="page"><h1>{title}</h1>
      <div className="card" style={{ display: "grid", gap: ".6rem" }}><span className="badge warn" style={{ justifySelf: "start" }}>{t.common.unavailable}</span><p>{body}</p></div>
    </div>
  );
}
