import { useState } from "react";
import { api } from "../api";
import { SET_LABELS, go, useKb } from "../store";

/** Create a page. Everything a person creates starts `proposed` (spec-first): it describes intent until approved. */
export function NewNode({ type: initial, onClose }: { type: string; onClose: () => void }) {
  const { meta, nodes, refresh } = useKb();
  const [type, setType] = useState(initial || "Feature");
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!meta) return null;

  const sets = new Map<string, string[]>();
  for (const t of meta.types) sets.set(t.set, [...(sets.get(t.set) ?? []), t.name]);

  const create = async () => {
    if (!title.trim()) return setError("Give it a title.");
    setBusy(true);
    try {
      const { id } = await api.create({ type, title: title.trim(), edges: parent ? { part_of: [parent] } : undefined });
      await refresh();
      onClose();
      go(type === "Diagram" ? "draw" : "node", id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <h2>New page</h2>
        <label>
          Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {[...sets].map(([set, ts]) => (
              <optgroup key={set} label={SET_LABELS[set] ?? set}>
                {ts.map((t) => <option key={t}>{t}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Title
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === "Diagram" ? "e.g. Checkout context diagram" : "e.g. Customers can cancel an order"} />
        </label>
        <label>
          Part of <span className="muted">(optional)</span>
          <select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">—</option>
            {nodes
              .filter((n) => ["Product", "Capability", "Module", "Feature", "Epic", "Story"].includes(n.type))
              .map((n) => <option key={n.id} value={n.id}>{n.type}: {n.title}</option>)}
          </select>
        </label>
        {error && <div className="error">{error}</div>}
        <div className="row end">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy}>Create</button>
        </div>
      </form>
    </div>
  );
}
