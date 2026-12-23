import { useEffect, useState } from "react";
import { api } from "../api";
import { Markdown } from "../Markdown";
import { TemplateEditor } from "../TemplateEditor";
import { useKb } from "../store";
import { Download } from "../Download";

/** A composed document (BRD, HLD, …) rendered live from the graph. Read-only: edit the pages it is made of. */
export function DocView({ name }: { name: string }) {
  const { version } = useKb();
  const [doc, setDoc] = useState<Awaited<ReturnType<typeof api.doc>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setErr(null);
    setEditing(false);
    api.doc(name).then(setDoc, (e: Error) => setErr(e.message));
  }, [name, version, reload]);

  if (err) return <p className="error">{err}</p>;
  if (!doc) return <p className="empty">Loading…</p>;
  if (editing)
    return (
      <article className="page">
        <TemplateEditor target={{ doc: doc.template }} onDone={(changed) => (changed ? setReload((x) => x + 1) : setEditing(false))} />
      </article>
    );
  return (
    <article className="page">
      <div className="crumbs">
        <span className="type">document</span>
        <code>kb/{doc.path}</code>
        <span className="grow" />
        <Download kind="doc" name={doc.name} />
        <button onClick={() => setEditing(true)} title="Change the document's layout: headings, text, which tables and sections it has">
          Edit template
        </button>
      </div>
      {name !== "index" && (
        <div className="hint">
          Composed document — generated live from the knowledge base. Change its content on the linked pages; change its layout with <b>Edit template</b>
          {doc.name.includes("/") ? <> (one template for all of them: <code>{doc.template}</code>)</> : null}. <code>kbx docs</code> writes it to <code>{doc.path}</code>.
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
