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
      /** Only nodes in this node's scope (see Graph.scope); `this` in a per-node template. */
      within?: string;
    };

/** Read-only view of the KB graph used by directives. */
export class Graph {
  readonly byId: Map<string, KbNode>;
  private incoming = new Map<string, { rel: EdgeType; id: string }[]>();
  private scopes = new Map<string, Set<string>>();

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
      .filter((n) => !flt.within || this.scope(flt.within).has(n.fm.id))
      .sort((a, b) => a.fm.title.localeCompare(b.fm.title) || a.fm.id.localeCompare(b.fm.id));
  }

  /**
   * What a per-node document covers (spec §6.3). For a Capability: its features, objectives and their
   * KPIs, risks, requirements, rules, acceptance criteria, tests, the screens and APIs that implement
   * its features and the data they touch, the flows and roles of those features, its owners and the
   * change requests that changed any of these. For a CR: the pages it changes and the risks part of it.
   * For a Product: everything. Otherwise: the node and what is part of it. The node itself is included.
   */
  scope(id: string): Set<string> {
    const hit = this.scopes.get(id);
    if (hit) return hit;
    const self = this.byId.get(id);
    if (!self) throw new Error(`within: no node with id ${id}`);
    const set = new Set<string>([id]);
    const add = (ns: KbNode[], ...types: NodeType[]) => {
      const out = ns.filter((n) => !types.length || types.includes(n.fm.type));
      for (const n of out) set.add(n.fm.id);
      return out;
    };
    const t = self.fm.type;
    if (t === "Product") for (const n of this.nodes) set.add(n.fm.id);
    else if (t === "Capability") {
      const kids = this.in(id, "part_of");
      const feats = add([...this.in(id, "realizes"), ...kids], "Feature");
      const objs = add(kids, "Objective");
      add(objs.flatMap((o) => this.in(o.fm.id, "verifies")), "Kpi");
      add(kids, "Risk", "NFR", "BusinessRule", "Requirement", "UserFlow");
      add([...feats.flatMap((f) => this.out(f.fm.id, "satisfies")), ...objs.flatMap((o) => this.in(o.fm.id, "satisfies"))], "Requirement");
      add(feats.flatMap((f) => [...this.out(f.fm.id, "guarded_by"), ...this.in(f.fm.id, "part_of")]), "BusinessRule", "NFR", "SecurityControl", "UserFlow");
      const reqs = [...set].map((x) => this.byId.get(x)!).filter((n) => n.fm.type === "Requirement");
      const acs = add([...feats, ...reqs].flatMap((n) => this.in(n.fm.id, "verifies")), "AcceptanceCriteria", "TestCase");
      add(acs.flatMap((a) => this.in(a.fm.id, "verifies")), "TestCase");
      const impl = add(feats.flatMap((f) => this.in(f.fm.id, "implements")));
      const apis = add([...impl, ...impl.flatMap((n) => this.out(n.fm.id, "calls"))], "Endpoint");
      add(apis.flatMap((a) => [...this.out(a.fm.id, "reads"), ...this.out(a.fm.id, "writes")]), "Entity");
      const flows = [...set].map((x) => this.byId.get(x)!).filter((n) => n.fm.type === "UserFlow");
      add(flows.flatMap((f) => this.in(f.fm.id, "performs")), "Role", "Persona");
      add(this.out(id, "owned_by"), "Stakeholder");
    } else if (t === "CR") {
      add(this.out(id, "changes"));
      add(this.in(id, "part_of"), "Risk", "ADR");
      const work = add(this.in(id, "derived_from"), "Epic", "Story", "Task");
      add(work.flatMap((w) => this.in(w.fm.id, "part_of")), "Story", "Task");
    } else for (const x of this.reach(id, ["^part_of", "^realizes"], 3)) set.add(x);
    // change requests that changed anything in scope
    if (t !== "CR" && t !== "Product") for (const cr of this.nodes) if (cr.fm.type === "CR" && (cr.fm.edges.changes ?? []).some((x) => set.has(x))) set.add(cr.fm.id);
    this.scopes.set(id, set);
    return set;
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
