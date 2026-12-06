import { WORK_ITEM_TYPES, autoBlockNames, type KbNode, type NodeStatus, type NodeType } from "@kbx/spec";

/** One changed frontmatter field. Edges and tags are compared as sets. */
export interface FieldChange {
  /** "title", "owner", "tags", "attrs.<key>", "edges.<rel>" */
  path: string;
  before?: unknown;
  after?: unknown;
  /** For list fields: items added / removed. */
  added?: string[];
  removed?: string[];
}

/** One changed `## Section` of the body. */
export interface SectionChange {
  heading: string;
  before?: string;
  after?: string;
  /** The section is a tool-owned auto block (not a human edit). */
  generated: boolean;
}

export interface NodeChange {
  id: string;
  type: NodeType;
  title: string;
  kind: "added" | "removed" | "modified";
  status: { before?: NodeStatus; after?: NodeStatus };
  fields: FieldChange[];
  sections: SectionChange[];
  /** Only tool-owned content changed (auto blocks, evidence, confidence): not a spec edit. */
  generatedOnly: boolean;
  /** Only the truth status changed (e.g. proposed → approved). */
  statusOnly: boolean;
}

export interface KbDiff {
  changes: NodeChange[];
}

/** Frontmatter keys that tools maintain; changes to them never make a spec edit. */
const MACHINE_KEYS = new Set(["updated", "confidence", "evidence", "origin", "status", "id", "type"]);

/**
 * What changed between two KB snapshots (spec §5.4: a diff in kb/ is the change signal).
 * Deterministic: sorted by type then id.
 */
export function diffKb(base: KbNode[], head: KbNode[]): KbDiff {
  const before = new Map(base.map((n) => [n.fm.id, n]));
  const after = new Map(head.map((n) => [n.fm.id, n]));
  const changes: NodeChange[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(id);
    const a = after.get(id);
    if (b && a) {
      const c = diffNode(b, a);
      if (c) changes.push(c);
    } else if (a) {
      changes.push({
        id,
        type: a.fm.type,
        title: a.fm.title,
        kind: "added",
        status: { after: a.fm.status },
        fields: [],
        sections: sections(a.body).map((s) => ({ heading: s.heading, after: s.text, generated: s.generated })),
        generatedOnly: false,
        statusOnly: false,
      });
    } else if (b) {
      changes.push({
        id,
        type: b.fm.type,
        title: b.fm.title,
        kind: "removed",
        status: { before: b.fm.status },
        fields: [],
        sections: [],
        generatedOnly: false,
        statusOnly: false,
      });
    }
  }
  changes.sort((x, y) => x.type.localeCompare(y.type) || x.id.localeCompare(y.id));
  return { changes };
}

function diffNode(b: KbNode, a: KbNode): NodeChange | undefined {
  const fields: FieldChange[] = [];
  if (b.fm.title !== a.fm.title) fields.push({ path: "title", before: b.fm.title, after: a.fm.title });
  if ((b.fm.owner ?? "") !== (a.fm.owner ?? "")) fields.push({ path: "owner", before: b.fm.owner, after: a.fm.owner });
  const tags = setDiff(b.fm.tags, a.fm.tags);
  if (tags) fields.push({ path: "tags", ...tags });
  for (const k of [...new Set([...Object.keys(b.fm.attrs), ...Object.keys(a.fm.attrs)])].sort()) {
    const x = b.fm.attrs[k];
    const y = a.fm.attrs[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) fields.push({ path: `attrs.${k}`, before: x, after: y });
  }
  for (const rel of [...new Set([...Object.keys(b.fm.edges), ...Object.keys(a.fm.edges)])].sort()) {
    const d = setDiff((b.fm.edges as Record<string, string[]>)[rel] ?? [], (a.fm.edges as Record<string, string[]>)[rel] ?? []);
    if (d) fields.push({ path: `edges.${rel}`, ...d });
  }
  // unknown frontmatter keys (spec §2.1 allows them): compare as values
  for (const k of new Set([...Object.keys(b.fm), ...Object.keys(a.fm)])) {
    if (MACHINE_KEYS.has(k) || ["title", "owner", "tags", "attrs", "edges"].includes(k)) continue;
    const x = (b.fm as Record<string, unknown>)[k];
    const y = (a.fm as Record<string, unknown>)[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) fields.push({ path: k, before: x, after: y });
  }

  const sb = new Map(sections(b.body).map((s) => [s.heading, s]));
  const sa = new Map(sections(a.body).map((s) => [s.heading, s]));
  const secs: SectionChange[] = [];
  for (const h of new Set([...sb.keys(), ...sa.keys()])) {
    const x = sb.get(h);
    const y = sa.get(h);
    if (x?.text === y?.text) continue;
    secs.push({ heading: h, before: x?.text, after: y?.text, generated: !!(x?.generated ?? true) && !!(y?.generated ?? true) });
  }

  const statusChanged = b.fm.status !== a.fm.status;
  const machineChanged = JSON.stringify([b.fm.evidence, b.fm.confidence]) !== JSON.stringify([a.fm.evidence, a.fm.confidence]);
  if (!fields.length && !secs.length && !statusChanged && !machineChanged) return undefined;
  const humanSections = secs.filter((s) => !s.generated);
  return {
    id: a.fm.id,
    type: a.fm.type,
    title: a.fm.title,
    kind: "modified",
    status: { before: b.fm.status, after: a.fm.status },
    fields,
    sections: secs,
    generatedOnly: !fields.length && !humanSections.length && !statusChanged,
    statusOnly: !fields.length && !humanSections.length && statusChanged,
  };
}

function setDiff(b: string[], a: string[]): { added?: string[]; removed?: string[] } | undefined {
  const sb = new Set(b);
  const sa = new Set(a);
  const added = [...sa].filter((x) => !sb.has(x)).sort();
  const removed = [...sb].filter((x) => !sa.has(x)).sort();
  if (!added.length && !removed.length) return undefined;
  return { ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) };
}

/** `## Heading` sections of a body (the H1 title is skipped). Text is trimmed. */
export function sections(body: string): { heading: string; text: string; generated: boolean }[] {
  const out: { heading: string; text: string; generated: boolean }[] = [];
  const parts = body.split(/^## +/m);
  const lead = parts.shift()!.replace(/^# .*$/m, "").trim();
  if (lead) out.push({ heading: "", text: lead, generated: false });
  for (const p of parts) {
    const nl = p.indexOf("\n");
    const heading = (nl < 0 ? p : p.slice(0, nl)).trim();
    const text = (nl < 0 ? "" : p.slice(nl + 1)).trim();
    out.push({ heading, text, generated: isGenerated(text) });
  }
  return out;
}

const COMMENT_ONLY = /^(<!--[\s\S]*?-->\s*)*$/;

function isGenerated(text: string): boolean {
  if (!autoBlockNames(text).length) return COMMENT_ONLY.test(text); // placeholder comments only
  const outside = text.replace(/<!-- kbx:auto:([\w.-]+) -->[\s\S]*?<!-- \/kbx:auto:\1 -->/g, "").trim();
  return COMMENT_ONLY.test(outside);
}

/** Changes that describe the product (spec edits), as opposed to work items or tool output. */
export function specChanges(diff: KbDiff): NodeChange[] {
  return diff.changes.filter((c) => !WORK_ITEM_TYPES.has(c.type) && !c.generatedOnly && !c.statusOnly);
}

const fmt = (v: unknown) => (v === undefined || v === "" ? "—" : typeof v === "string" ? v : JSON.stringify(v));

/** A list item for people: named objects as `name (type, k v)`, the rest as values. */
function itemLabel(x: unknown): string {
  if (!x || typeof x !== "object" || Array.isArray(x)) return fmt(x);
  const { name, type, ...rest } = x as Record<string, unknown>;
  if (typeof name !== "string") return fmt(x);
  const extra = Object.entries(rest).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${k} ${fmt(v)}`);
  return `${name}${type !== undefined ? ` (${fmt(type)}${extra.length ? `, ${extra.join(", ")}` : ""})` : extra.length ? ` (${extra.join(", ")})` : ""}`;
}

/** An attribute value for people (context packs, descriptions): lists item by item, not as JSON. */
export function formatValue(v: unknown): string {
  return Array.isArray(v) ? v.map(itemLabel).join(", ") || "—" : fmt(v);
}

/**
 * Lists (fields of an entity, form inputs, columns…): what was added, removed or changed, item by item.
 * Items with a `name` are matched by it; others by value. undefined when not two lists.
 */
function listDiff(before: unknown, after: unknown): string | undefined {
  if (!Array.isArray(before) || !Array.isArray(after)) return undefined;
  const keyOf = (x: unknown) => (x && typeof x === "object" && typeof (x as { name?: unknown }).name === "string" ? `n:${(x as { name: string }).name}` : `v:${JSON.stringify(x)}`);
  const b = new Map(before.map((x) => [keyOf(x), x]));
  const a = new Map(after.map((x) => [keyOf(x), x]));
  const bits: string[] = [];
  for (const [k, x] of a) if (!b.has(k)) bits.push(`+ ${itemLabel(x)}`);
  for (const [k, x] of b) if (!a.has(k)) bits.push(`− ${itemLabel(x)}`);
  for (const [k, x] of a) if (b.has(k) && JSON.stringify(b.get(k)) !== JSON.stringify(x)) bits.push(`~ ${itemLabel(b.get(k))} → ${itemLabel(x)}`);
  if (!bits.length) return "order changed";
  return bits.join("; ");
}

/** Plain-language lines describing one change (for PR bodies, CR pages, story pages). */
export function describeChange(c: NodeChange): string[] {
  if (c.kind === "added") return [`added (${c.status.after ?? "draft"})`];
  if (c.kind === "removed") return ["removed from the KB"];
  const lines: string[] = [];
  if (c.status.before !== c.status.after) lines.push(`status: ${c.status.before} → ${c.status.after}`);
  for (const f of c.fields) {
    const name = f.path.replace(/^attrs\./, "").replace(/^edges\./, "");
    if (f.added || f.removed) {
      const bits = [f.added?.length ? `+ ${f.added.join(", ")}` : "", f.removed?.length ? `− ${f.removed.join(", ")}` : ""].filter(Boolean);
      lines.push(`${name}: ${bits.join("; ")}`);
    } else lines.push(`${name}: ${listDiff(f.before, f.after) ?? `${fmt(f.before)} → ${fmt(f.after)}`}`);
  }
  for (const s of c.sections.filter((x) => !x.generated)) {
    const where = s.heading ? `“${s.heading}”` : "intro";
    lines.push(s.before === undefined ? `new section ${where}` : s.after === undefined ? `section ${where} removed` : `text changed in ${where}`);
  }
  return lines;
}
