import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  EVIDENCE_KINDS,
  FLOW_STATUSES,
  isPartType,
  nodePath,
  type EdgeType,
  type Edges,
  type Evidence,
  type Frontmatter,
  type KbNode,
  type NodeStatus,
  type NodeType,
} from "./schema.js";
import { appendAutoBlock, autoBlock, hasAutoBlock, removeAutoBlock, serialize, setAutoBlock, type KbStore, type ParseIssue } from "./store.js";

/** What a producer emits (spec §5.1). */
export interface NodeDraft {
  id: string;
  type: NodeType;
  title: string;
  attrs?: Record<string, unknown>;
  edges?: Edges;
  evidence?: Partial<Evidence>;
  tags?: string[];
  /** Auto blocks this producer owns: name -> heading (used when first added) + markdown content. */
  blocks?: Record<string, { heading: string; content: string }>;
  /** Initial status when the node is created (default "draft"; greenfield intake uses "proposed"). */
  status?: NodeStatus;
  confidence?: number;
  /**
   * Producer-defined hash of the *meaning* of the node (e.g. normalized source text).
   * A verified node becomes `changed` only when this changes. Default: hash of attrs + edges.
   */
  fingerprint?: string;
}

interface LedgerEntry {
  fingerprint: string;
  attrs: string[];
  /** The values this producer wrote last time: what a person changed since is theirs (three-way merge). */
  vals?: Record<string, unknown>;
  edges: Edges;
  evidence: Partial<Evidence>;
  blocks: string[];
}

interface Ledger {
  producer: string;
  nodes: Record<string, LedgerEntry>;
}

export interface ReconcileReport {
  producer: string;
  created: string[];
  updated: string[];
  /** verified -> changed: needs re-review */
  changed: string[];
  stale: string[];
  revived: string[];
  unchanged: number;
  issues: ParseIssue[];
}

export const LEDGER_DIR = "_meta/ledger";

export const SUMMARY_PLACEHOLDER =
  "_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._";

/**
 * Merge a producer's drafts into the KB following spec §5:
 * field ownership, ledger-based edge/evidence/attr/block provenance,
 * automatic status transitions, deterministic output. Never deletes a node.
 */
export async function reconcile(
  store: KbStore,
  producer: string,
  drafts: NodeDraft[],
  opts: { today?: string } = {},
): Promise<ReconcileReport> {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const ledgers = await readLedgers(store);
  const prev: Ledger = ledgers.get(producer) ?? { producer, nodes: {} };
  const next: Ledger = { producer, nodes: {} };
  const { nodes, issues } = await store.loadAll();
  // parts kept at their place from before spec 0.1.4 (ux/interactions, ux/forms) move to kb/_parts, whoever wrote them
  for (const n of nodes) {
    if (!isPartType(n.fm.type)) continue;
    const to = nodePath(n.fm.type as NodeType, n.fm.id);
    if (n.path === to) continue;
    await store.write({ fm: n.fm, body: n.body, path: to });
    await store.remove(n.path);
    n.path = to;
  }
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const report: ReconcileReport = { producer, created: [], updated: [], changed: [], stale: [], revived: [], unchanged: 0, issues };
  const draftIds = new Set<string>();

  for (const raw of drafts) {
    const d = normalizeDraft(raw);
    if (draftIds.has(d.id)) throw new Error(`${producer}: duplicate draft id ${d.id}`);
    draftIds.add(d.id);
    const entry: LedgerEntry = {
      fingerprint: d.fingerprint ?? stableHash({ attrs: d.attrs, edges: d.edges }),
      attrs: Object.keys(d.attrs).sort(),
      vals: d.attrs,
      edges: d.edges,
      evidence: d.evidence,
      blocks: Object.keys(d.blocks).sort(),
    };
    next.nodes[d.id] = entry;
    const cur = byId.get(d.id);

    if (!cur) {
      await store.write({ fm: newFrontmatter(d, producer, today), body: newBody(d) });
      report.created.push(d.id);
      continue;
    }

    const old = prev.nodes[d.id];
    // keys another producer writes on this node are theirs: the last writer wins, as before
    const othersOwn = new Set([...ledgers.values()].filter((l) => l.producer !== producer).flatMap((l) => l.nodes[d.id]?.attrs ?? []));
    const merged = mergeInto(cur, d, old, producer, othersOwn);
    // a part kept at its old place (ux/interactions before spec 0.1.4) moves to kb/_parts
    const moved = isPartType(cur.fm.type) && cur.path !== nodePath(cur.fm.type as NodeType, cur.fm.id);
    if (moved) merged.path = nodePath(cur.fm.type as NodeType, cur.fm.id);
    const fpChanged = old !== undefined && old.fingerprint !== entry.fingerprint;

    if (cur.fm.status === "stale") {
      merged.fm.status = d.status ?? "draft"; // a withdrawn proposal made again goes back to the review queue
      report.revived.push(d.id);
    } else if (cur.fm.status === "verified" && fpChanged) {
      merged.fm.status = "changed";
      report.changed.push(d.id);
    }

    if (!moved && serialize(merged.fm, merged.body) === serialize(cur.fm, cur.body)) {
      report.unchanged++;
      continue;
    }
    if (serialize(merged.fm, merged.body) !== serialize(cur.fm, cur.body)) merged.fm.updated = today;
    await store.write(merged);
    if (moved) await store.remove(cur.path);
    report.updated.push(d.id);
  }

  // Nodes this producer used to emit but no longer does
  for (const [id, old] of Object.entries(prev.nodes)) {
    if (draftIds.has(id)) continue;
    const cur = byId.get(id);
    if (!cur) continue;
    const fm = { ...cur.fm, edges: subtractEdges(cur.fm.edges, old.edges), evidence: subtractEvidence(cur.fm.evidence, old.evidence) };
    const attrs = { ...fm.attrs };
    for (const k of old.attrs) delete attrs[k];
    fm.attrs = attrs;
    const claimedElsewhere = [...ledgers.values()].some((l) => l.producer !== producer && l.nodes[id]);
    // a tool's own guess nobody has reviewed yet (proposed, tagged inferred) is withdrawn when the tool stops making it
    const withdrawn = fm.status === "proposed" && fm.origin === producer && (fm.tags ?? []).includes("inferred");
    // links other producers added to a withdrawn guess do not keep it alive
    if ((withdrawn || (!claimedElsewhere && !FLOW_STATUSES.has(fm.status))) && fm.origin !== "human" && fm.status !== "stale") {
      fm.status = "stale";
      report.stale.push(id);
    }
    fm.updated = today;
    const to = isPartType(cur.fm.type) ? nodePath(cur.fm.type as NodeType, cur.fm.id) : cur.path;
    await store.write({ fm, body: cur.body, path: to });
    if (to !== cur.path) await store.remove(cur.path);
  }

  // guesses of this producer left behind by an older version that did not withdraw them
  for (const cur of byId.values()) {
    const fm = cur.fm;
    if (draftIds.has(fm.id) || prev.nodes[fm.id] || fm.origin !== producer || fm.status !== "proposed" || !(fm.tags ?? []).includes("inferred")) continue;
    await store.write({ fm: { ...fm, status: "stale", updated: today }, body: cur.body, path: cur.path });
    report.stale.push(fm.id);
  }

  await writeLedger(store, next);
  return report;
}

// ---------------------------------------------------------------------------

function normalizeDraft(d: NodeDraft): Required<Pick<NodeDraft, "attrs" | "edges" | "evidence" | "tags" | "blocks">> & NodeDraft {
  const edges: Edges = {};
  for (const [rel, ids] of Object.entries(d.edges ?? {}) as [EdgeType, string[]][]) {
    const clean = [...new Set(ids.filter((x) => x !== d.id))].sort();
    if (clean.length) edges[rel] = clean;
  }
  const evidence: Partial<Evidence> = {};
  for (const k of EVIDENCE_KINDS) {
    const v = d.evidence?.[k];
    if (v?.length) evidence[k] = [...new Set(v)].sort();
  }
  // sorted keys: same output whether a node is created or merged (spec §5.4 determinism)
  return { ...d, attrs: sortKeys(d.attrs ?? {}), edges: sortKeys(edges), evidence, tags: [...new Set(d.tags ?? [])], blocks: d.blocks ?? {} };
}

function newFrontmatter(d: ReturnType<typeof normalizeDraft>, producer: string, today: string): Frontmatter {
  return {
    id: d.id,
    type: d.type,
    title: d.title,
    status: d.status ?? "draft",
    confidence: d.confidence ?? 0.5,
    origin: producer,
    tags: d.tags,
    attrs: d.attrs,
    edges: d.edges,
    evidence: { code: d.evidence.code ?? [], runtime: d.evidence.runtime ?? [], sources: d.evidence.sources ?? [] },
    updated: today,
  };
}

function newBody(d: ReturnType<typeof normalizeDraft>): string {
  const parts = [`# ${d.title}`, "", "## Summary", autoBlock("summary", d.blocks.summary?.content ?? SUMMARY_PLACEHOLDER), ""];
  for (const [name, b] of Object.entries(d.blocks)) {
    if (name === "summary") continue;
    parts.push(`## ${b.heading}`, autoBlock(name, b.content), "");
  }
  parts.push("## Notes", "<!-- Free text for everyone. Tools never write here. -->", "");
  return parts.join("\n");
}

function mergeInto(cur: KbNode, d: ReturnType<typeof normalizeDraft>, old: LedgerEntry | undefined, producer: string, othersOwn: Set<string> = new Set()): KbNode {
  const prevAttrs = new Set(old?.attrs ?? []);
  const attrs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cur.fm.attrs)) if (!prevAttrs.has(k) && k !== CODE_DIFFERS) attrs[k] = v; // human/other-producer keys
  const conflicts: CodeDiffers[] = [];
  for (const [k, code] of Object.entries(d.attrs)) {
    const mine = cur.fm.attrs[k];
    if (mine === undefined || othersOwn.has(k)) {
      attrs[k] = code;
      continue;
    }
    // what this producer wrote last time; unknown for a key it wrote under an older ledger, absent for a key a person wrote first
    const base = !prevAttrs.has(k) ? undefined : old?.vals && k in old.vals ? old.vals[k] : UNKNOWN;
    const v = merge3(base, mine, code);
    if (v !== undefined) attrs[k] = v;
    differences(v, code, k, conflicts);
  }
  const others = (Array.isArray(cur.fm.attrs[CODE_DIFFERS]) ? (cur.fm.attrs[CODE_DIFFERS] as CodeDiffers[]) : []).filter((c) => c.producer !== producer);
  const differs = [...others, ...conflicts.map((c) => ({ ...c, producer }))];
  if (differs.length) attrs[CODE_DIFFERS] = differs;
  else delete attrs[CODE_DIFFERS];

  const edges = unionEdges(subtractEdges(cur.fm.edges, old?.edges ?? {}), d.edges);
  const base = subtractEvidence(cur.fm.evidence, old?.evidence ?? {});
  const evidence = { ...base };
  for (const k of EVIDENCE_KINDS) evidence[k] = [...new Set([...base[k], ...(d.evidence[k] ?? [])])].sort();

  let body = cur.body;
  const prevBlocks = new Set(old?.blocks ?? []);
  for (const [name, b] of Object.entries(d.blocks)) {
    if (hasAutoBlock(body, name)) body = setAutoBlock(body, name, b.content);
    else if (!prevBlocks.has(name)) body = appendAutoBlock(body, name, b.heading, b.content);
    // else: the producer wrote it before and a human removed the markers -> human owns it now
  }
  // a block the producer wrote before and no longer writes goes (a merge undone, a duplicate note resolved)
  for (const name of prevBlocks) if (!(name in d.blocks)) body = removeAutoBlock(body, name);

  const fm: Frontmatter = {
    ...cur.fm,
    attrs: sortKeys(attrs),
    edges,
    evidence,
    tags: [...new Set([...cur.fm.tags, ...d.tags])],
  };
  // a tool's guess follows the evidence: its confidence moves while nobody has reviewed it
  if (d.confidence !== undefined && cur.fm.origin === producer && cur.fm.status === "proposed" && cur.fm.tags.includes("inferred")) fm.confidence = d.confidence;
  return { fm, body, path: cur.path };
}

// ---------------------------------------------------------------------------
// A person's values survive a re-read of the code (spec §5.2). Three sides per attribute: what the producer wrote
// last time (base), what the page holds now (mine: the producer's value plus what a person changed), what the
// producer writes now (code). Whoever changed something since the base wins; a value a person wrote is never
// replaced by an empty one; where both changed it differently the person's value stays and the difference is
// listed in attrs.codeDiffers, which the findings register shows.

/** The attribute listing where the code differs from what a person wrote; the findings register reads it. */
export const CODE_DIFFERS = "codeDiffers";

export interface CodeDiffers {
  /** Where in the attributes: `states[status].transitions`. */
  at: string;
  /** The page's value (a person's) and the code's, shortened. */
  person: string;
  code: string;
  producer?: string;
}

const UNKNOWN = Symbol("unknown");
type Base = unknown | typeof UNKNOWN;

const same = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);
const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const short = (v: unknown) => {
  const s = v === undefined ? "nothing" : typeof v === "string" ? v : stableStringify(v);
  return s.length > 120 ? s.slice(0, 117) + "..." : s;
};

/** The field that names an item of a list of objects, when every item on both sides has it. */
function itemKey(...lists: unknown[][]): ((x: unknown) => string) | undefined {
  const items = lists.flat();
  if (!items.length || !items.every(isObj)) return undefined;
  const all = (k: string) => items.every((x) => ["string", "number"].includes(typeof (x as Record<string, unknown>)[k]));
  // a move between states: from one state or several (`from: [pending, paid]`) to one
  const fromOk = items.every((x) => [(x as Record<string, unknown>).from].flat().every((v) => typeof v === "string") && (x as Record<string, unknown>).from !== undefined);
  if (fromOk && all("to")) return (x) => `${[(x as Record<string, unknown>).from].flat().join("|")}->${(x as Record<string, unknown>).to}`;
  const k = ["id", "name", "field", "key", "status", "path"].find(all);
  return k ? (x) => String((x as Record<string, unknown>)[k]) : undefined;
}

function merge3(base: Base, mine: unknown, code: unknown): unknown {
  if (same(mine, code)) return mine;
  if (base !== UNKNOWN && same(mine, base)) return code; // nobody changed it: the code's value
  if (base !== UNKNOWN && same(code, base)) return mine; // only a person changed it
  if (isEmpty(code)) return mine; // never replaced by an empty value
  if (isEmpty(mine)) return code;
  if (Array.isArray(mine) && Array.isArray(code)) return mergeList(base, mine, code);
  if (isObj(mine) && isObj(code)) {
    const b = base === UNKNOWN ? UNKNOWN : isObj(base) ? base : {};
    const o: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(code)])) {
      const v = merge3(b === UNKNOWN ? UNKNOWN : (b as Record<string, unknown>)[k], mine[k], code[k]);
      if (v !== undefined) o[k] = v;
    }
    return o;
  }
  // both changed: the person's value stays and the difference is listed. Under a ledger from before kbx kept the
  // values it wrote, nobody can tell who changed a single value: the code's is taken, as before
  return base === UNKNOWN ? code : mine;
}

function mergeList(base: Base, mine: unknown[], code: unknown[]): unknown[] {
  const baseList = base === UNKNOWN ? undefined : Array.isArray(base) ? base : [];
  const named = itemKey(mine, code, baseList ?? []);
  const key = named ?? ((x: unknown) => stableStringify(x));
  const m = new Map(mine.map((x) => [key(x), x]));
  const c = new Map(code.map((x) => [key(x), x]));
  const b = baseList ? new Map(baseList.map((x) => [key(x), x])) : undefined;
  const res: unknown[] = [];
  for (const k of new Set([...m.keys(), ...c.keys()])) {
    const mi = m.get(k), ci = c.get(k), bi = b?.get(k);
    if (mi !== undefined && ci !== undefined) res.push(named ? merge3(b ? bi : UNKNOWN, mi, ci) : mi);
    // only on the page: the code dropped it (gone, if nobody touched it since) or a person added it (kept). Under
    // a ledger from before kbx kept its values nobody can tell which: the code's list decides, as before
    else if (mi !== undefined) { if (b && !(bi !== undefined && same(mi, bi))) res.push(mi); }
    // only in the code: new (added), or a person removed it (left out while the code still writes the same)
    else if (!(b && bi !== undefined && same(ci, bi))) res.push(ci);
  }
  return res;
}

/** Where a kept value differs from what the code shows, leaf by leaf. */
function differences(mine: unknown, code: unknown, at: string, out: Omit<CodeDiffers, "producer">[]): void {
  if (same(mine, code)) return;
  if (Array.isArray(mine) && Array.isArray(code)) {
    const named = itemKey(mine, code);
    if (named) {
      const c = new Map(code.map((x) => [named(x), x]));
      const m = new Map(mine.map((x) => [named(x), x]));
      for (const [k, x] of m) differences(x, c.get(k), `${at}[${k}]`, out);
      for (const [k, x] of c) if (!m.has(k)) out.push({ at: `${at}[${k}]`, person: "removed", code: short(x) });
      return;
    }
  }
  if (isObj(mine) && isObj(code)) {
    for (const k of new Set([...Object.keys(mine), ...Object.keys(code)])) differences(mine[k], code[k], `${at}.${k}`, out);
    return;
  }
  out.push({ at, person: short(mine), code: isEmpty(code) ? "not in the code" : short(code) });
}

function subtractEdges(cur: Edges, remove: Edges): Edges {
  const out: Edges = {};
  for (const [rel, ids] of Object.entries(cur) as [EdgeType, string[]][]) {
    const r = new Set(remove[rel] ?? []);
    const keep = ids.filter((x) => !r.has(x));
    if (keep.length) out[rel] = keep;
  }
  return out;
}

function unionEdges(a: Edges, b: Edges): Edges {
  const out: Edges = {};
  for (const rel of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<EdgeType>) {
    const ids = [...new Set([...(a[rel] ?? []), ...(b[rel] ?? [])])].sort();
    if (ids.length) out[rel] = ids;
  }
  return sortKeys(out);
}

function subtractEvidence(cur: Evidence, remove: Partial<Evidence>): Evidence {
  const out = { code: [...cur.code], runtime: [...cur.runtime], sources: [...cur.sources] };
  for (const k of EVIDENCE_KINDS) {
    const r = new Set(remove[k] ?? []);
    out[k] = out[k].filter((x) => !r.has(x));
  }
  return out;
}

function sortKeys<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b))) as T;
}

export function stableHash(v: unknown): string {
  return createHash("sha1").update(stableStringify(v)).digest("hex").slice(0, 16);
}

export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

async function readLedgers(store: KbStore): Promise<Map<string, Ledger>> {
  const dir = store.abs(LEDGER_DIR);
  const out = new Map<string, Ledger>();
  const files = await readdir(dir).catch(() => [] as string[]);
  for (const f of files.filter((x) => x.endsWith(".json"))) {
    const l = JSON.parse(await readFile(path.join(dir, f), "utf8")) as Ledger;
    out.set(l.producer, l);
  }
  return out;
}

async function writeLedger(store: KbStore, l: Ledger) {
  const dir = store.abs(LEDGER_DIR);
  await mkdir(dir, { recursive: true });
  const sorted: Ledger = { producer: l.producer, nodes: sortKeys(l.nodes) };
  await writeFile(path.join(dir, `${l.producer}.json`), JSON.stringify(sorted, null, 2) + "\n", "utf8");
}
