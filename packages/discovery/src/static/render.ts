import path from "node:path";
import { EDGE_LABELS, nodePath, type EdgeType } from "@kbx/spec";
import type { Draft } from "./derive.js";

/** Relative markdown link between node files, so links work in any viewer (GitHub, MkDocs, editor). */
const linkFrom = (from: Draft) => (id: string, all: Map<string, Draft>) => {
  const t = all.get(id);
  if (!t) return `\`${id}\``;
  const rel = path.posix.relative(path.posix.dirname(nodePath(from.type, from.id)), nodePath(t.type, t.id));
  return `[${t.title}](${rel})`;
};

/** Deterministic, evidence-backed "details" auto block. Regenerated on every discovery run. */
export function renderDetails(d: Draft, all: Map<string, Draft>): string {
  const lines: string[] = [];
  const link = linkFrom(d);
  const a = d.attrs;

  switch (d.type) {
    case "Endpoint":
      lines.push("| Method | Path | Framework | Handler |", "|---|---|---|---|", `| \`${a.method}\` | \`${a.path}\` | ${a.framework} | ${a.handler ? `\`${a.handler}\`` : "inline"} |`);
      lines.push(...contractLines(a));
      break;
    case "Entity": {
      const fields = (a.fields as { name: string; type?: string }[]) ?? [];
      lines.push("| Field | Type |", "|---|---|", ...fields.map((f) => `| ${f.name} | ${f.type ? `\`${f.type}\`` : ""} |`));
      break;
    }
    case "Page":
      lines.push(`- **Route:** ${a.route ? `\`${a.route}\`` : "_not routed (found by naming convention)_"}`);
      if (a.component) lines.push(`- **Component:** \`${a.component}\``);
      break;
    case "Component":
      if (Array.isArray(a.unresolvedCalls) && a.unresolvedCalls.length)
        lines.push(`- ⚠️ **API calls with no matching endpoint:** ${a.unresolvedCalls.map((c) => `\`${c}\``).join(", ")}`);
      break;
  }

  const rels = Object.entries(d.edges).filter(([, v]) => v && v.length) as [EdgeType, string[]][];
  if (rels.length) {
    lines.push("", "**Relationships**", "");
    for (const [rel, ids] of rels) lines.push(`- ${EDGE_LABELS[rel].out}: ${ids.map((i) => link(i, all)).join(", ")}`);
  }
  const incoming = [...all.values()].filter((o) => Object.values(o.edges).some((v) => v?.includes(d.id)));
  if (incoming.length) lines.push(`- Used by: ${incoming.map((o) => link(o.id, all)).join(", ")}`);

  const diagram = mermaid(d, all);
  if (diagram) lines.push("", "```mermaid", diagram, "```");

  lines.push("", "**Evidence**", "", ...d.code.map((c) => `- \`${c}\``));
  return lines.join("\n");
}

const code = (xs: unknown) => (Array.isArray(xs) ? xs.map((x) => `\`${x}\``).join(", ") : "");

/** Request, responses and access checks as the handler's code shows them. */
export function contractLines(a: Record<string, unknown>): string[] {
  const r = (a.request ?? {}) as { path?: string[]; query?: string[]; body?: string[]; bodyType?: string; bodyPassThrough?: boolean };
  const out: string[] = [];
  if (r.path?.length) out.push(`- **Path parameters:** ${code(r.path)}`);
  if (r.query?.length) out.push(`- **Query parameters:** ${code(r.query)}`);
  const body = [r.body?.length ? code(r.body) : "", r.bodyType ? `type \`${r.bodyType}\`` : "", r.bodyPassThrough ? "the whole body is passed on (fields not listed in the handler)" : ""].filter(Boolean);
  if (body.length) out.push(`- **Request body:** ${body.join("; ")}`);
  if (Array.isArray(a.responses) && a.responses.length) out.push(`- **Responses:** ${a.responses.map((s) => `\`${s}\``).join(", ")}`);
  if (Array.isArray(a.auth) && a.auth.length) out.push(`- **Access check:** ${code(a.auth)}`);
  return out.length ? ["", "**Interface** (as the handler's code shows it)", "", ...out] : [];
}

/** Small neighbourhood diagram: what this node touches, two hops out. */
function mermaid(d: Draft, all: Map<string, Draft>): string | undefined {
  if (!["Page", "Component", "Endpoint", "Module"].includes(d.type)) return undefined;
  const edges: string[] = [];
  const nodes = new Map<string, Draft>();
  const visit = (n: Draft, depth: number) => {
    nodes.set(n.id, n);
    if (depth === 0) return;
    for (const rel of ["renders", "calls", "reads", "writes"] as EdgeType[])
      for (const t of n.edges[rel] ?? []) {
        const tn = all.get(t);
        if (!tn) continue;
        edges.push(`  ${safe(n.id)} -->|${rel}| ${safe(t)}`);
        visit(tn, depth - 1);
      }
  };
  if (d.type === "Module") {
    nodes.set(d.id, d);
    for (const o of all.values()) if (o.edges.part_of?.includes(d.id)) {
      nodes.set(o.id, o);
      edges.push(`  ${safe(o.id)} -.->|part of| ${safe(d.id)}`);
    }
  } else visit(d, 3);
  if (!edges.length) return undefined;
  const shape = (n: Draft) =>
    n.type === "Page" ? `[["${n.title}"]]` : n.type === "Endpoint" ? `(["${n.title}"])` : n.type === "Entity" ? `[("${n.title}")]` : n.type === "Module" ? `{{"${n.title}"}}` : `["${n.title}"]`;
  return ["flowchart LR", ...[...nodes.values()].map((n) => `  ${safe(n.id)}${shape(n)}`), ...uniq(edges)].join("\n");
}

const safe = (id: string) => id.replace(/[^A-Za-z0-9_]/g, "_");
const uniq = <T>(a: T[]) => [...new Set(a)];
