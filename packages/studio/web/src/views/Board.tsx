import { useState } from "react";
import { api, type NodeSummary } from "../api";
import { href, useKb } from "../store";
import { TypeTag } from "../ui";

const HIDDEN_BY_DEFAULT = new Set(["cancelled"]);

/**
 * Kanban board over delivery work items (Epic, Story, Task, Bug, CR). Columns are `attrs.state`.
 * Dragging a card rewrites that page's state; nothing lives outside the KB files.
 */
export function Board({ onNew }: { onNew: (type: string) => void }) {
  const { meta, nodes, refresh } = useKb();
  const [type, setType] = useState("");
  const [epic, setEpic] = useState("");
  const [assignee, setAssignee] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Epic filter needs part_of edges, which summaries do not carry: fetched from the graph on demand.
  const [epicMembers, setEpicMembers] = useState<Set<string> | null>(null);

  if (!meta) return null;

  const workTypes = meta.types.filter((t) => t.workItem).map((t) => t.name);
  const items = nodes.filter((n) => workTypes.includes(n.type));
  const epics = items.filter((n) => n.type === "Epic");
  const assignees = [...new Set(items.map((n) => n.assignee).filter((a): a is string => !!a))].sort();
  const cols = meta.workItemStates.filter((s) => showHidden || !HIDDEN_BY_DEFAULT.has(s));

  const pickEpic = async (id: string) => {
    setEpic(id);
    if (!id) return setEpicMembers(null);
    const g = await api.graph();
    const members = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of g.edges) if (e.rel === "part_of" && members.has(e.target) && !members.has(e.source)) members.add(e.source), (grew = true);
    }
    setEpicMembers(members);
  };

  const visible = items.filter(
    (n) => (!type || n.type === type) && (!assignee || n.assignee === assignee) && (!epicMembers || epicMembers.has(n.id)) && (type ? true : n.type !== "Epic"),
  );

  const move = async (n: NodeSummary, state: string) => {
    if ((n.state ?? "backlog") === state) return;
    setError(null);
    try {
      const d = await api.node(n.id);
      await api.save(n.id, { ...d.fm, attrs: { ...d.fm.attrs, state } }, d.body, d.rev);
      await refresh();
    } catch (e) {
      setError(`${n.title}: ${(e as Error).message}`);
    }
  };

  return (
    <div className="page full">
      <header className="row">
        <h1>Board</h1>
        <span className="grow" />
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Stories, tasks, bugs, CRs</option>
          {workTypes.map((t) => <option key={t}>{t}</option>)}
        </select>
        <select value={epic} onChange={(e) => void pickEpic(e.target.value)}>
          <option value="">All epics</option>
          {epics.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Anyone</option>
          {assignees.map((a) => <option key={a}>{a}</option>)}
        </select>
        <label className="inline"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> cancelled</label>
        <button onClick={() => onNew("Story")}>+ Story</button>
      </header>
      {error && <div className="banner error">{error}</div>}
      {!items.length && (
        <p className="empty">
          No work items yet. Create a Story or CR, or let the planner derive them from approved changes (coming with <code>@kbx/planner</code>).
        </p>
      )}
      <div className="board">
        {cols.map((col) => {
          const cards = visible.filter((n) => (n.state ?? "backlog") === col);
          return (
            <div
              key={col}
              className={`col ${drag ? "droppable" : ""}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const n = items.find((x) => x.id === e.dataTransfer.getData("text/kbx-id"));
                setDrag(null);
                if (n) void move(n, col);
              }}
            >
              <h3>
                {col} <span className="count">{cards.length}</span>
              </h3>
              {cards.map((n) => (
                <a
                  key={n.id}
                  className="card"
                  href={href("node", n.id)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/kbx-id", n.id);
                    setDrag(n.id);
                  }}
                  onDragEnd={() => setDrag(null)}
                >
                  <div className="card-top">
                    <TypeTag type={n.type} /> <code className="muted">{n.id}</code>
                  </div>
                  <div className="card-title">{n.title}</div>
                  {n.assignee && <div className="muted small">👤 {n.assignee}</div>}
                </a>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
