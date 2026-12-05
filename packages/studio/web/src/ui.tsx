import type { NodeSummary } from "./api";
import { STATUS_ICON, href, useKb } from "./store";

export function Status({ status }: { status: string }) {
  return (
    <span className={`status s-${status}`} title={status}>
      {STATUS_ICON[status] ?? "•"} {status}
    </span>
  );
}

export function TypeTag({ type }: { type: string }) {
  return <span className={`type t-${type}`}>{type}</span>;
}

/** Link to a node by id; shows the title, falls back to the raw id for dangling links. */
export function NodeLink({ id }: { id: string }) {
  const { byId } = useKb();
  const n = byId.get(id);
  if (!n) return <span className="dangling" title="No page with this id">{id}</span>;
  return (
    <a href={href("node", id)} title={n.summary || id}>
      {n.title}
    </a>
  );
}

export function NodeTable({ nodes, columns = ["title", "type", "status"] }: { nodes: NodeSummary[]; columns?: ("title" | "type" | "status" | "owner" | "summary" | "state")[] }) {
  if (!nodes.length) return <p className="empty">Nothing here yet.</p>;
  return (
    <table className="grid">
      <thead>
        <tr>{columns.map((c) => <th key={c}>{c[0]!.toUpperCase() + c.slice(1)}</th>)}</tr>
      </thead>
      <tbody>
        {nodes.map((n) => (
          <tr key={n.id}>
            {columns.map((c) => (
              <td key={c}>
                {c === "title" ? (
                  <a href={href("node", n.id)}>{n.title}</a>
                ) : c === "type" ? (
                  <TypeTag type={n.type} />
                ) : c === "status" ? (
                  <Status status={n.status} />
                ) : (
                  <span className="muted">{(n[c] as string | null) ?? ""}</span>
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
