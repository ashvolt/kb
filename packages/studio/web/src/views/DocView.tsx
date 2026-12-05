import { useEffect, useState } from "react";
import { api } from "../api";
import { Markdown } from "../Markdown";
import { useKb } from "../store";

/** A composed document (BRD, HLD, …) rendered live from the graph. Read-only: edit the pages it is made of. */
export function DocView({ name }: { name: string }) {
  const { version } = useKb();
  const [doc, setDoc] = useState<Awaited<ReturnType<typeof api.doc>> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    api.doc(name).then(setDoc, (e: Error) => setErr(e.message));
  }, [name, version]);

  if (err) return <p className="error">{err}</p>;
  if (!doc) return <p className="empty">Loading…</p>;
  return (
    <article className="page">
      {name !== "index" && (
        <div className="hint">
          Composed document — generated live from the knowledge base. Edit the linked pages to change it. <code>kbx docs</code> writes it to <code>{doc.path}</code>.
        </div>
      )}
      {doc.warnings.length > 0 && (
        <details className="warnings">
          <summary>{doc.warnings.length} warning(s)</summary>
          <ul>{doc.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}
      <Markdown md={doc.markdown} basePath={doc.path} />
    </article>
  );
}
