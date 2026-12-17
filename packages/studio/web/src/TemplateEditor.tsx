import { useEffect, useState } from "react";
import { ApiError, api, type EditableTemplate, type TemplateRef } from "./api";

/**
 * Edit the template a document or a tree page is made from. The text is Markdown with ```kbx blocks
 * (the parts filled from the KB), so it is edited as plain text. Saving writes the KB's own copy in
 * kb/_templates/…, which wins over the built-in; "Back to built-in" removes it.
 */
export function TemplateEditor({ target, onDone }: { target: TemplateRef; onDone: (changed: boolean) => void }) {
  const [t, setT] = useState<EditableTemplate | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.template(target).then(
      (r) => {
        setT(r);
        setText(r.text);
      },
      (e: Error) => setErr(e.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(target)]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
      onDone(true);
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 409 ? "The template changed on disk since you opened it: cancel and open it again." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!t) return err ? <div className="banner error">{err}</div> : <p className="empty">Loading…</p>;
  return (
    <div className="template-editor">
      <div className="crumbs">
        <span className="type">📝 template</span>
        <code>kb/{t.path}</code>
        <span className="muted">{t.overridden ? "the KB's own copy" : "built-in: saving makes the KB's own copy"}</span>
        <span className="grow" />
        {t.overridden && t.builtin && (
          <button disabled={busy} onClick={() => confirm("Discard the KB's copy and go back to the built-in template?") && void run(() => api.resetTemplate(target))}>
            Back to built-in
          </button>
        )}
        <button disabled={busy} onClick={() => onDone(false)}>
          Cancel
        </button>
        <button className="primary" disabled={busy || text === t.text} onClick={() => void run(() => api.saveTemplate(target, text, t.rev))}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      <div className="hint">
        Plain text is kept as you write it. <code>```kbx</code> blocks are filled from the KB on every run (tables, lists, sections a model writes);{" "}
        <code>{"{{self.title}}"}</code> and <code>{"{{product.title}}"}</code> become names. Changes show in the studio at once and in <code>kb/_docs</code> on the next <code>kbx docs</code>.
      </div>
      {err && <div className="banner error">{err}</div>}
      <textarea className="template-text" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}
