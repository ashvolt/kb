import YAML from "yaml";
import { NODE_TYPE_NAMES, getAutoBlock, type KbNode, type NodeType } from "@kbx/spec";

/**
 * Templates drive generation as well as rendering (spec §6.3).
 *
 * A template may start with front matter:
 *   ---
 *   each: Capability                 # render once per node of this type
 *   out: capabilities/{id}/brd.md    # where, under _docs/ ({id} = the node's id;
 *                                    #   {module} = the id of the module it belongs to)
 *   top: true                        # each: Module only - the modules others are grouped under
 *   current: true                    # leave stale pages (no longer in the code) out of the document
 *   ---
 * A template without `each` may still say where it goes (`out: application/brd.md`).
 *
 * A part of a template can depend on the node it is rendered for:
 *   <!-- kbx:if attrs.kind = workflow | change | system | - -->  (- = not set; != for "not one of")
 *   …
 *   <!-- kbx:end -->
 *
 * A `fill` block declares a section a generator writes onto a KB page, and renders it:
 *   ```kbx
 *   fill: problem                    # block `doc-problem` on the page
 *   heading: Problem                 # heading on the page
 *   ask: Who is hurt, how, and how often.
 *   from: sources                    # sources | kb | code: what the generator may use
 *   of: this                         # this (the per-node template's node) | product
 *   format: prose                    # prose | list
 *   for: business                    # business | technical: its readers (default: technical in tdd, hld
 *                                    #   and lld templates, else business)
 *   ```
 * `kbx discover -p docs` reads every fill of the templates in the manifest and writes the blocks.
 * Business facts come only from sources (documents, interview answers); what none states is written
 * as TBD with an open question, never guessed.
 */

export type FillFrom = "sources" | "kb" | "code";

export interface FillSpec {
  key: string;
  heading: string;
  ask: string;
  from: FillFrom;
  of: "this" | "product";
  format: "prose" | "list";
  /** Its readers: business people (no code names) or developers. Unset: by the template (tdd, hld, lld: technical). */
  for?: "business" | "technical";
  /** from: sources: words one of the supporting quotes must contain (any; case and endings ignored), so a real sentence that does not answer the section is not used. */
  cues: string[];
}

export interface TemplateMeta {
  each?: NodeType;
  out?: string;
  /** each: Module - only top modules (not part of another module). */
  top?: boolean;
  /** Only what is in the code now: stale pages are left out of the document entirely. */
  current?: boolean;
}

const FRONT_RE = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n/;
const BLOCK_RE = /^```kbx[ \t]*\n([\s\S]*?)^```[ \t]*$/gm;
const KEY_RE = /^[a-z][a-z0-9-]*$/;

/** Split a template into its front matter and body. Bad front matter throws a readable error. */
export function parseTemplate(text: string): { meta: TemplateMeta; body: string } {
  const src = text.replace(/\r\n?/g, "\n");
  const m = src.match(FRONT_RE);
  if (!m) return { meta: {}, body: src };
  const raw = (YAML.parse(m[1]!) ?? {}) as Record<string, unknown>;
  const meta: TemplateMeta = {};
  if (raw.each !== undefined) {
    if (!(NODE_TYPE_NAMES as string[]).includes(String(raw.each))) throw new Error(`each: unknown node type "${raw.each}"`);
    meta.each = raw.each as NodeType;
  }
  if (raw.out !== undefined) {
    const out = String(raw.out);
    if (out.includes("..") || out.startsWith("/") || !out.endsWith(".md")) throw new Error(`out: must be a relative .md path (got "${out}")`);
    if (meta.each && !out.includes("{id}")) throw new Error(`out: must contain {id} when the template has each: (got "${out}")`);
    if (!meta.each && /\{(id|module)\}/.test(out)) throw new Error(`out: {id} and {module} need each: (got "${out}")`);
    meta.out = out;
  }
  if (raw.current !== undefined) meta.current = raw.current === true;
  if (raw.top !== undefined) {
    if (meta.each !== "Module") throw new Error("top: only with each: Module");
    meta.top = raw.top === true;
  }
  return { meta, body: src.slice(m[0].length) };
}

/** Output path of a per-node template for one node, under _docs/ ({module}: the module it belongs to, or `no-module`). */
export function eachOutPath(name: string, meta: TemplateMeta, id: string, module = "no-module"): string {
  return (meta.out ?? `${name}/{id}.md`).replace(/\{id\}/g, id).replace(/\{module\}/g, module);
}

/** Output path of a template without `each`, under _docs/. */
export const singleOutPath = (name: string, meta: TemplateMeta) => meta.out ?? `${name}.md`;

const IF_RE = /<!--\s*kbx:if\s+([\w.]+)\s*(!?=)\s*([^>]*?)\s*-->\n?([\s\S]*?)<!--\s*kbx:end\s*-->\n?/g;

/**
 * Keep or drop the `<!-- kbx:if path = a | b | - -->` … `<!-- kbx:end -->` parts of a template for one node
 * (`-` matches a field that is not set). Without a node every part is kept.
 */
export function applyConditions(body: string, self: KbNode | undefined, get: (n: KbNode, key: string) => unknown): string {
  return body.replace(IF_RE, (_m, key: string, op: string, vals: string, inner: string) => {
    if (!self) return inner;
    const v = get(self, key);
    const want = vals.split("|").map((x) => x.trim()).filter(Boolean);
    const unset = v === undefined || v === null || v === "";
    const hit = want.some((w) => (w === "-" ? unset : !unset && String(v) === w));
    return (op === "=") === hit ? inner : "";
  });
}

/** Validate and normalise one `fill` directive. */
export function fillSpec(spec: Record<string, unknown>): FillSpec {
  const key = String(spec.fill ?? "");
  if (!KEY_RE.test(key)) throw new Error(`fill: key must be lower-case kebab-case (got "${key}")`);
  const from = String(spec.from ?? "sources");
  if (!["sources", "kb", "code"].includes(from)) throw new Error(`fill ${key}: from must be sources, kb or code (got "${from}")`);
  const of = String(spec.of ?? "this");
  if (of !== "this" && of !== "product") throw new Error(`fill ${key}: of must be this or product (got "${of}")`);
  const format = String(spec.format ?? "prose");
  if (format !== "prose" && format !== "list") throw new Error(`fill ${key}: format must be prose or list (got "${format}")`);
  const heading = String(spec.heading ?? "").trim();
  if (!heading) throw new Error(`fill ${key}: needs a heading`);
  const ask = String(spec.ask ?? "").trim();
  if (!ask) throw new Error(`fill ${key}: needs an ask (what the section must say)`);
  const cues = spec.cues === undefined ? [] : Array.isArray(spec.cues) ? spec.cues.map((c) => String(c).trim().toLowerCase()).filter(Boolean) : null;
  if (!cues) throw new Error(`fill ${key}: cues must be a list of words`);
  const readers = spec.for === undefined ? undefined : String(spec.for);
  if (readers !== undefined && readers !== "business" && readers !== "technical") throw new Error(`fill ${key}: for must be business or technical (got "${readers}")`);
  return { key, heading, ask, from: from as FillFrom, of, format, cues, ...(readers ? { for: readers as "business" | "technical" } : {}) };
}

/** Every fill in a template, in order. Bad blocks are skipped here; rendering reports them. */
export function templateFills(text: string): FillSpec[] {
  const { body } = parseTemplate(text);
  const out: FillSpec[] = [];
  for (const m of body.matchAll(BLOCK_RE)) {
    try {
      const spec = YAML.parse(m[1]!) as Record<string, unknown>;
      if (spec && typeof spec === "object" && "fill" in spec) out.push(fillSpec(spec));
    } catch {
      /* reported when the document is rendered */
    }
  }
  return out;
}

/** The auto block a fill writes on a page. */
export const fillBlock = (key: string) => `doc-${key}`;

/**
 * Text of a section on a page: the generated block without its stamp, or, when a person wrote the
 * section (a `## <heading>` with no kbx markers), their text. Undefined when not written yet.
 */
export function fillText(n: KbNode, key: string, heading?: string): string | undefined {
  const auto = getAutoBlock(n.body, fillBlock(key));
  if (auto !== undefined) return auto.replace(/^<!-- kbx:[\w-]+ inputs=[0-9a-f]+ out=[0-9a-f]+ -->\n?/, "").trim() || undefined;
  if (!heading) return undefined;
  const esc = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = n.body.match(new RegExp(`^## ${esc}[ \t]*\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"));
  return m?.[1]!.replace(/<!--[\s\S]*?-->/g, "").trim() || undefined;
}

/** A section written as "to be decided": the generator found nothing to write it from. */
export const isTbd = (text: string | undefined) => !text || /^_?TBD\b/.test(text.trim());

export interface FillGap {
  template: string;
  node: KbNode;
  fill: FillSpec;
  /** missing: never generated; tbd: the sources do not say it. */
  why: "missing" | "tbd";
}

/** Sections the documents need that are still empty or TBD: what an approver must see before signing off. */
export function fillGaps(templates: { name: string; text: string }[], nodes: KbNode[]): FillGap[] {
  const product = nodes.find((n) => n.fm.type === "Product");
  const gaps: FillGap[] = [];
  for (const t of templates) {
    let meta: TemplateMeta;
    try {
      meta = parseTemplate(t.text).meta;
    } catch {
      continue;
    }
    const each = meta.each ? nodes.filter((n) => n.fm.type === meta.each && n.fm.status !== "deprecated" && n.fm.status !== "stale" && (!meta.top || !(n.fm.edges.part_of ?? []).some((p) => nodes.some((m) => m.fm.id === p && m.fm.type === "Module" && m.fm.status !== "deprecated")))) : [];
    for (const f of templateFills(t.text)) {
      const targets = f.of === "product" || !meta.each ? (product ? [product] : []) : each;
      for (const n of targets) {
        if (gaps.some((g) => g.node === n && g.fill.key === f.key)) continue;
        const text = fillText(n, f.key, f.heading);
        if (text === undefined) gaps.push({ template: t.name, node: n, fill: f, why: "missing" });
        else if (isTbd(text)) gaps.push({ template: t.name, node: n, fill: f, why: "tbd" });
      }
    }
  }
  return gaps;
}
