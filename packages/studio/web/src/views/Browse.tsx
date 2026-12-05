import { useState } from "react";
import { SET_LABELS, useKb } from "../store";
import { NodeTable } from "../ui";

export function Browse({ by, value, onNew }: { by: "type" | "set"; value: string; onNew: (type: string) => void }) {
  const { meta, nodes } = useKb();
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const types = new Set((meta?.types ?? []).filter((t) => (by === "type" ? t.name === value : t.set === value)).map((t) => t.name));
  const f = filter.toLowerCase();
  const list = nodes.filter((n) => types.has(n.type) && (!status || n.status === status) && (!f || `${n.title} ${n.id} ${n.tags.join(" ")}`.toLowerCase().includes(f)));
  const title = by === "type" ? value : (SET_LABELS[value] ?? value);

  return (
    <div className="page wide">
      <header className="row">
        <h1>{title}</h1>
        <span className="muted">{list.length} page(s)</span>
        <span className="grow" />
        <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {meta?.statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
        {by === "type" && <button onClick={() => onNew(value)}>+ New {value}</button>}
      </header>
      <NodeTable nodes={list} columns={by === "type" ? ["title", "status", "owner", "summary"] : ["title", "type", "status", "summary"]} />
    </div>
  );
}
