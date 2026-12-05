import { useState } from "react";
import { api, type NodeSummary } from "../api";
import { href, useKb } from "../store";
import { Status, TypeTag } from "../ui";

/**
 * Human review queue (the "human review" layer of validation):
 *  - changed:      code changed under a verified page → re-verify
 *  - stale:        discovery no longer finds it → deprecate or restore
 *  - needs-review: a checker or critic flagged it
 *  - proposed:     spec-first change waiting for approval
 *  - draft:        machine-written, never confirmed by a human (optional)
 */
const QUEUES: { status: string; title: string; help: string; actions: { label: string; to: string }[] }[] = [
  { status: "proposed", title: "Proposed changes", help: "New or changed behaviour waiting for approval. Pages that belong to a change request are best approved there (Change requests), which also plans the work.", actions: [{ label: "Approve", to: "approved" }, { label: "Reject", to: "deprecated" }] },
  { status: "changed", title: "Changed in code", help: "Verified pages whose code moved. Check the generated sections still describe it.", actions: [{ label: "Still correct", to: "verified" }, { label: "Needs work", to: "needs-review" }] },
  { status: "needs-review", title: "Needs review", help: "Flagged by checks, critique or a colleague.", actions: [{ label: "Verified", to: "verified" }] },
  { status: "stale", title: "Not found any more", help: "Discovery no longer finds these in the code.", actions: [{ label: "Deprecate", to: "deprecated" }, { label: "Keep (verified)", to: "verified" }] },
  { status: "draft", title: "Unconfirmed drafts", help: "Written by discovery and never confirmed by a person.", actions: [{ label: "Verified", to: "verified" }, { label: "Needs work", to: "needs-review" }] },
];

export function Review() {
  const { nodes, refresh } = useKb();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDrafts, setShowDrafts] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const setStatus = async (list: NodeSummary[], to: string) => {
    setError(null);
    for (const n of list) {
      setBusy(n.id);
      try {
        const d = await api.node(n.id);
        await api.save(n.id, { ...d.fm, status: to }, d.body, d.rev);
      } catch (e) {
        setError(`${n.title}: ${(e as Error).message}`);
        break;
      }
    }
    setBusy(null);
    setSelected(new Set());
    await refresh();
  };

  const total = QUEUES.filter((q) => q.status !== "draft").reduce((s, q) => s + nodes.filter((n) => n.status === q.status).length, 0);

  return (
    <div className="page wide">
      <header className="row">
        <h1>Review queue</h1>
        <span className="muted">{total} waiting</span>
        <span className="grow" />
        <label className="inline"><input type="checkbox" checked={showDrafts} onChange={(e) => setShowDrafts(e.target.checked)} /> include unconfirmed drafts</label>
      </header>
      {error && <div className="banner error">{error}</div>}
      {QUEUES.filter((q) => showDrafts || q.status !== "draft").map((q) => {
        const list = nodes.filter((n) => n.status === q.status);
        if (!list.length) return null;
        const sel = list.filter((n) => selected.has(n.id));
        return (
          <section key={q.status} className="queue">
            <h2>
              <Status status={q.status} /> {q.title} <span className="count">{list.length}</span>
            </h2>
            <p className="muted">{q.help}</p>
            <table className="grid">
              <tbody>
                {list.map((n) => (
                  <tr key={n.id} className={busy === n.id ? "busy" : ""}>
                    <td className="check">
                      <input
                        type="checkbox"
                        checked={selected.has(n.id)}
                        onChange={(e) => {
                          const s = new Set(selected);
                          e.target.checked ? s.add(n.id) : s.delete(n.id);
                          setSelected(s);
                        }}
                      />
                    </td>
                    <td><a href={href("node", n.id)}>{n.title}</a></td>
                    <td><TypeTag type={n.type} /></td>
                    <td className="muted">{n.summary}</td>
                    <td className="actions">
                      {q.actions.map((a) => (
                        <button key={a.to} disabled={!!busy} onClick={() => void setStatus([n], a.to)}>{a.label}</button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sel.length > 0 && (
              <div className="row">
                <span className="muted">{sel.length} selected:</span>
                {q.actions.map((a) => (
                  <button key={a.to} disabled={!!busy} onClick={() => void setStatus(sel, a.to)}>{a.label}</button>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {total === 0 && !showDrafts && <p className="empty">Nothing waiting for review. 🎉</p>}
    </div>
  );
}
