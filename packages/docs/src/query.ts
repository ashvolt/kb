import path from "node:path";
import { NODE_TYPE_NAMES, getAutoBlock, SUMMARY_PLACEHOLDER, type EdgeType, type KbNode, type NodeType } from "@kbx/spec";

/** Spec §6.1 filter. A bare string is shorthand for { type }. */
export type Filter =
  | string
  | {
      type?: string | string[];
      status?: string | string[];
      tag?: string;
      part_of?: string;
      where?: Record<string, unknown>;
    };

/** Read-only view of the KB graph used by directives. */
export class Graph {
  readonly byId: Map<string, KbNode>;
  private incoming = new Map<string, { rel: EdgeType; id: string }[]>();

  constructor(readonly nodes: KbNode[]) {
    this.byId = new Map(nodes.map((n) => [n.fm.id, n]));
    for (const n of nodes)
      for (const [rel, ids] of Object.entries(n.fm.edges) as [EdgeType, string[]][])
        for (const t of ids) (this.incoming.get(t) ?? this.incoming.set(t, []).get(t)!).push({ rel, id: n.fm.id });
  }

  select(f: Filter | undefined): KbNode[] {
    const flt = typeof f === "string" ? { type: f } : (f ?? {});
    const types = flt.type ? new Set(([] as string[]).concat(flt.type)) : undefined;
    for (const t of types ?? []) if (!(NODE_TYPE_NAMES as string[]).includes(t)) throw new Error(`unknown node type "${t}"`);
    const statuses = flt.status ? new Set(([] as string[]).concat(flt.status)) : undefined;
    return this.nodes
      .filter((n) => !types || types.has(n.fm.type))
      // rejected and retired pages stay in the KB but not in documents, unless a template asks for them
      .filter((n) => (statuses ? statuses.has(n.fm.status) : n.fm.status !== "deprecated"))
      .filter((n) => !flt.tag || n.fm.tags.includes(flt.tag))
      .filter((n) => !flt.part_of || (n.fm.edges.part_of ?? []).includes(flt.part_of))
      .filter((n) => !flt.where || Object.entries(flt.where).every(([k, v]) => getPath(n, k) === v))
      .sort((a, b) => a.fm.title.localeCompare(b.fm.title) || a.fm.id.localeCompare(b.fm.id));
  }

  out(id: string, rel: EdgeType): KbNode[] {
    return (this.byId.get(id)?.fm.edges[rel] ?? []).map((t) => this.byId.get(t)).filter((x): x is KbNode => !!x);
  }

  in(id: string, rel?: EdgeType): KbNode[] {
    return (this.incoming.get(id) ?? [])
      .filter((e) => !rel || e.rel === rel)
      .map((e) => this.byId.get(e.id))
      .filter((x): x is KbNode => !!x);
  }

  /**
   * Nodes reachable from `id` in up to `depth` hops. Each step follows `rel` forwards
   * (source → target) or, written `^rel`, backwards (target → source). Spec §6.1.
   */
  reach(id: string, steps: string[], depth = 3): Set<string> {
    const fwd = steps.filter((s) => !s.startsWith("^")) as EdgeType[];
    const back = steps.filter((s) => s.startsWith("^")).map((s) => s.slice(1)) as EdgeType[];
    const seen = new Set([id]);
    let frontier = [id];
    for (let d = 0; d < depth && frontier.length; d++) {
      const next: string[] = [];
      for (const cur of frontier) {
        const n = this.byId.get(cur);
        const nbrs = [
          ...fwd.flatMap((r) => n?.fm.edges[r] ?? []),
          ...(this.incoming.get(cur) ?? []).filter((e) => back.includes(e.rel)).map((e) => e.id),
        ];
        for (const x of nbrs) if (!seen.has(x)) (seen.add(x), next.push(x));
      }
      frontier = next;
    }
    seen.delete(id);
    return seen;
  }
}

export function getPath(n: KbNode, key: string): unknown {
  const parts = key.split(".");
  let v: unknown = parts[0] === "attrs" ? n.fm.attrs : parts[0] === "edges" ? n.fm.edges : (n.fm as Record<string, unknown>)[parts[0]!];
  for (const p of parts.slice(1)) v = v && typeof v === "object" ? (v as Record<string, unknown>)[p] : undefined;
  return v;
}

/** Plain-language summary: generated block, or the human-owned "## Summary" section. */
export function summaryOf(n: KbNode): string {
  const auto = getAutoBlock(n.body, "summary");
  if (auto !== undefined) return auto === SUMMARY_PLACEHOLDER ? "" : auto;
  const m = n.body.match(/^## Summary\s*\n([\s\S]*?)(?=^## |\s*$(?![\s\S]))/m);
  return m ? m[1]!.trim() : "";
}

export function firstSentence(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?[.!?])(\s|$)/);
  return (m ? m[1]! : t).slice(0, 200);
}

/** Markdown body of a section ("## Heading") with auto markers stripped. */
export function sectionOf(n: KbNode, heading: string): string {
  const re = new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m");
  const m = n.body.match(re);
  return m ? m[1]!.replace(/<!-- \/?kbx:auto:[\w.-]+ -->\n?/g, "").trim() : "";
}

export const isType = (n: KbNode, t: NodeType) => n.fm.type === t;

/** Relative link from a generated doc to a node file. */
export function linker(docPath: string) {
  const dir = path.posix.dirname(docPath);
  return (n: KbNode) => `[${escapeMd(n.fm.title)}](${path.posix.relative(dir, n.path)})`;
}

export function escapeMd(s: string) {
  return s.replace(/\|/g, "\\|").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}
