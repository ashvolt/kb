import { EDGE_LABELS, NODE_STATUS, NODE_TYPE_NAMES, modelOf, type EdgeType, type KbNode } from "@kbx/spec";
import { escapeMd, firstSentence, getPath, sectionOf, summaryOf, type Filter, type Graph } from "./query.js";
import { blockText, control, dictionary, endpoints, features, moduleOf, overview, scope, testIdeas } from "./detail.js";
import { threadRows, threadTable } from "./rtm.js";
import { capabilityMap, cutBoxes, drawable, deployment, label, MAX_BOXES, mid, moduleTitle, screenFlow, sequence, states, useCases, type Figure } from "./diagrams.js";
import { fillSpec, fillText, isTbd } from "./fills.js";
import { processMermaid, processModel, processNotes } from "./process.js";
import { guideMarkdown } from "./guide.js";
import { journey, lifecycle, sipoc } from "./domain.js";
import { capmap, gaps, health, nextSteps, proof, understood, workflows, type BookData } from "./book.js";
import { GROUND_SECTIONS, groundMarkdown, type GroundSection } from "./grounds.js";

export interface DirectiveCtx {
  g: Graph;
  link: (n: KbNode) => string;
  /** The node a per-node template is rendered for (`each:`); `this` in directives. */
  self?: KbNode;
  /** Links to a node's per-node documents (its capability BRD, CR page), for the `docs` column. */
  docs?: (n: KbNode) => string;
  /** Reports and checked claims the book shows (loaded once per run). */
  book?: BookData;
}

const KINDS = ["list", "table", "sections", "tree", "diagram", "matrix", "coverage", "stats", "questions", "control", "scope", "overview", "features", "endpoints", "dictionary", "testideas", "thread", "fill", "changes", "block", "docmap", "facts", "moduledeps", "health", "proof", "understood", "capmap", "gaps", "nextsteps", "workflows", "process", "guide", "journey", "sipoc", "ground"];

/** `within: this` (at any depth) becomes the template node's id. */
function resolveThis(v: unknown, self: KbNode | undefined, key = ""): unknown {
  if (key === "within" && v === "this") {
    if (!self) throw new Error("within: this needs a per-node template (each: in the template's front matter)");
    return self.fm.id;
  }
  if (Array.isArray(v)) return v.map((x) => resolveThis(x, self));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveThis(x, self, k)]));
  return v;
}

type Spec = Record<string, unknown>;

/** An item not yet settled says so in words, after its link; approved and verified items carry no mark. */
const SETTLED = new Set(["approved", "verified"]);
const STATUS_MARK = (s: string) => (SETTLED.has(s) ? "" : `_(${s})_`);

export const STATUS_LEGEND = `an item not yet approved shows its status after it (${NODE_STATUS.filter((s) => !SETTLED.has(s)).map((s) => `_${s}_`).join(", ")})`;

/** Render one ```kbx block. Throws with a readable message on bad input; the caller inlines it. */
export function renderDirective(raw: Spec, ctx: DirectiveCtx): string {
  const spec = resolveThis(raw, ctx.self) as Spec;
  const empty = (spec.empty as string | undefined) ?? "_None yet._";
  const kind = KINDS.find((k) => k in spec);
  const icon = (n: KbNode) => STATUS_MARK(n.fm.status);
  const dctx = { ...ctx, icon };
  const level = Number(spec.level ?? 3);
  switch (kind) {
    case "control":
      return control(dctx, String(spec.control));
    case "scope":
      return scope(dctx);
    case "overview":
      return overview(dctx);
    case "features":
      return features(dctx, spec.features as Filter, level, empty);
    case "endpoints":
      return endpoints(dctx, spec.endpoints as Filter, level, empty);
    case "dictionary":
      return dictionary(dctx, spec.dictionary as Filter, level, empty);
    case "testideas":
      return testIdeas(dctx, empty);
    case "thread":
      return threadTable(threadRows(ctx.g, spec.thread === true ? "Interaction" : (spec.thread as Filter)), ctx.link, empty);
    case "list":
      return list(ctx, spec.list as Filter, empty);
    case "table":
      return table(ctx, spec.table as Filter, (spec.columns as string[]) ?? ["title", "status", "summary"], empty, spec.only as string | undefined);
    case "sections":
      return sections(ctx, spec.sections as Filter, (spec.include as string[]) ?? ["summary", "details"], Number(spec.level ?? 3), empty);
    case "tree":
      return tree(ctx, spec.tree as { root: Filter; rel?: EdgeType; depth?: number }, empty);
    case "diagram":
      return diagram(ctx, spec.diagram as string, spec, empty);
    case "matrix":
      return matrix(ctx, spec.matrix as { rows: Filter; cols: string[]; via: string[]; depth?: number }, empty);
    case "coverage":
      return coverage(ctx, spec.coverage as { type: string; rel: EdgeType });
    case "stats":
      return stats(ctx);
    case "questions":
      return questions(ctx, spec.questions as Filter | true, empty);
    case "fill":
      return fill(ctx, spec);
    case "changes":
      return changesApplied(ctx, spec.changes, empty);
    case "docmap":
      return docmap(ctx);
    case "facts":
      return facts(ctx);
    case "moduledeps":
      return moduleDeps(ctx, empty);
    case "health":
      return health({ ...ctx, data: ctx.book ?? {} }, spec.health, empty, spec.view === "business");
    case "proof":
      return proof({ ...ctx, data: ctx.book ?? {} }, spec.proof, empty);
    case "understood":
      return understood({ ...ctx, data: ctx.book ?? {} }, empty);
    case "capmap":
      return capmap({ ...ctx, data: ctx.book ?? {} }, empty);
    case "gaps":
      return gaps({ ...ctx, data: ctx.book ?? {} }, spec.gaps, empty);
    case "workflows":
      return workflows({ ...ctx, data: ctx.book ?? {} }, empty);
    case "process":
      return processBlock(ctx, spec, empty);
    case "journey": {
      const id = spec.journey === "this" ? ctx.self?.fm.id : String(spec.journey);
      if (!id) throw new Error("journey: this needs a per-node template (each: in the template's front matter)");
      const figs = journey(ctx.g, id);
      return figs.length ? figs.map((f) => `\`\`\`mermaid\n${f.body}\n\`\`\``).join("\n\n") + "\n\n_Solid: people went this way in a recording. Dashed: the code links them, nobody recorded it yet._" : empty;
    }
    case "sipoc": {
      const id = spec.sipoc === "this" ? ctx.self?.fm.id : String(spec.sipoc);
      if (!id) throw new Error("sipoc: this needs a per-node template (each: in the template's front matter)");
      return sipoc(ctx.g, id, ctx.link) ?? empty;
    }
    case "guide": {
      const id = spec.guide === "this" ? ctx.self?.fm.id : String(spec.guide);
      if (!id) throw new Error("guide: this needs a per-node template (each: in the template's front matter)");
      return guideMarkdown(ctx.g, id, ctx.link) ?? empty;
    }
    case "nextsteps":
      return nextSteps({ ...ctx, data: ctx.book ?? {} }, empty);
    case "ground": {
      // a shared row of the book for one ground: `ground: access`, `view: business` (default) or `developer`
      const section = String(spec.ground) as GroundSection;
      if (!(GROUND_SECTIONS as readonly string[]).includes(section)) throw new Error(`ground: one of ${GROUND_SECTIONS.join(", ")}`);
      const view = spec.view === "developer" ? "developer" : "business";
      return groundMarkdown(section, view, { g: ctx.g, link: ctx.link, book: ctx.book, within: typeof spec.within === "string" ? spec.within : undefined }, empty);
    }
    case "block": {
      // a generated block of a page as it is (without its stamp): `of: this` (default) or `of: product`
      const target = spec.of === "product" || !ctx.self ? ctx.g.select("Product")[0] : ctx.self;
      // a block nobody wrote yet ("Not summarised yet. Run ...") says the template's empty text instead
      const text = target && blockText(target, String(spec.block));
      return text && !/^_?Not summari[sz]ed yet/i.test(text.trim()) ? text : empty;
    }
    default:
      throw new Error(`unknown directive; expected one of ${KINDS.join(", ")}`);
  }
}

function list({ g, link }: DirectiveCtx, f: Filter, empty: string) {
  const ns = g.select(f);
  if (!ns.length) return empty;
  return ns
    .map((n) => {
      const s = firstSentence(summaryOf(n));
      return `- ${link(n)}${STATUS_MARK(n.fm.status) ? ` ${STATUS_MARK(n.fm.status)}` : ""}${s ? ` — ${s}` : ""}`;
    })
    .join("\n");
}

/**
 * Open questions recorded on pages (`attrs.openQuestions`, e.g. by document intake; `attrs.docQuestions`,
 * by the document-section generator for what no source states), each with where it came from.
 */
function questions(ctx: DirectiveCtx, f: Filter | true, empty: string) {
  const seen = new Map<string, KbNode[]>();
  for (const n of ctx.g.select(f === true ? undefined : f)) {
    for (const key of ["openQuestions", "docQuestions"]) {
      const qs = n.fm.attrs[key];
      if (!Array.isArray(qs)) continue;
      for (const q of qs) if (typeof q === "string" && q.trim() && !(seen.get(q.trim()) ?? []).includes(n)) seen.set(q.trim(), [...(seen.get(q.trim()) ?? []), n]);
    }
  }
  if (!seen.size) return empty;
  return [...seen].map(([q, ns]) => `- ${escapeMd(q)} _(from ${ns.map(ctx.link).join(", ")})_`).join("\n");
}

function cell(ctx: DirectiveCtx, n: KbNode, col: string): string {
  switch (col) {
    case "title":
      return ctx.link(n);
    case "status":
      return n.fm.status;
    case "confidence":
      return `${Math.round(n.fm.confidence * 100)}%`;
    case "summary":
      return escapeMd(firstSentence(summaryOf(n)));
    case "docs":
      return ctx.docs?.(n) ?? "";
    case "area": {
      const m = moduleOf(ctx.g, n);
      return m ? ctx.link(m) : "";
    }
    case "module": {
      const m = ctx.g.topModuleOf(n);
      return m ? ctx.link(m) : "";
    }
    case "kind":
      return typeof n.fm.attrs.kind === "string" ? n.fm.attrs.kind : "";
    case "service": {
      if (n.fm.type === "Module") return ctx.g.select({ type: "Service", within: n.fm.id }).map(ctx.link).join(", ");
      const ss = n.fm.type === "Feature" ? uniq(ctx.g.in(n.fm.id, "implements").map((m) => ctx.g.serviceOf(m))) : uniq([ctx.g.serviceOf(n)]);
      return ss.map(ctx.link).join(", ");
    }
  }
  if (col.startsWith("edges.") || col.startsWith("in.")) {
    const [dir, rel] = col.split(".") as ["edges" | "in", EdgeType];
    const ns = dir === "edges" ? ctx.g.out(n.fm.id, rel) : ctx.g.in(n.fm.id, rel);
    return ns.map(ctx.link).join(", ");
  }
  const v = getPath(n, col);
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return escapeMd(v.map((x) => (typeof x === "object" ? (x as { name?: string }).name ?? JSON.stringify(x) : String(x))).join(", "));
  return escapeMd(typeof v === "object" ? JSON.stringify(v) : String(v));
}

function colLabel(col: string) {
  if (col === "area") return "Area";
  if (col === "docs") return "Documents";
  if (col === "module") return "Module";
  if (col === "kind") return "Kind";
  if (col === "service") return "Runs in";
  if (col.startsWith("edges.")) return EDGE_LABELS[col.slice(6) as EdgeType]?.out ?? col;
  if (col.startsWith("in.")) return EDGE_LABELS[col.slice(3) as EdgeType]?.in ?? col;
  const last = col.split(".").pop()!;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

function table(ctx: DirectiveCtx, f: Filter, cols: string[], empty: string, only?: string) {
  // only: keep rows where this field has a value (a non-empty list or a set attribute)
  const has = (v: unknown) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length);
  const ns = ctx.g.select(f).filter((n) => !only || has(getPath(n, only)));
  if (!ns.length) return empty;
  return [`| ${cols.map(colLabel).join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`, ...ns.map((n) => `| ${cols.map((c) => cell(ctx, n, c)).join(" | ")} |`)].join("\n");
}

function sections(ctx: DirectiveCtx, f: Filter, include: string[], level: number, empty: string) {
  const ns = ctx.g.select(f);
  if (!ns.length) return empty;
  const h = "#".repeat(Math.min(Math.max(level, 2), 6));
  return ns
    .map((n) => {
      const parts = [`${h} ${n.fm.title}`, "", `\`${n.fm.id}\` · ${ctx.link(n)}${STATUS_MARK(n.fm.status) ? ` ${STATUS_MARK(n.fm.status)}` : ""}`];
      for (const inc of include) {
        // uispec: the model-written "How it works" block, without its stamp
        const body = inc === "summary" ? summaryOf(n) : inc === "uispec" ? (blockText(n, "uispec") ?? "") : sectionOf(n, inc.charAt(0).toUpperCase() + inc.slice(1));
        if (body) parts.push("", demoteHeadings(body, level));
      }
      return parts.join("\n");
    })
    .join("\n\n");
}

/** Keep embedded node content below the section heading level. */
function demoteHeadings(md: string, level: number) {
  let inFence = false;
  return md
    .split("\n")
    .map((l) => {
      if (/^```/.test(l)) inFence = !inFence;
      if (inFence) return l;
      return l.replace(/^(#{1,6}) /, (_m, hs: string) => "#".repeat(Math.min(hs.length + level, 6)) + " ");
    })
    .join("\n");
}

function tree(ctx: DirectiveCtx, spec: { root: Filter; rel?: EdgeType; depth?: number }, empty: string) {
  const rel = spec.rel ?? "part_of";
  const max = spec.depth ?? 6;
  const roots = ctx.g.select(spec.root);
  if (!roots.length) return empty;
  const lines: string[] = [];
  const walk = (n: KbNode, depth: number, seen: Set<string>) => {
    lines.push(`${"  ".repeat(depth)}- **${n.fm.type}** ${ctx.link(n)}${STATUS_MARK(n.fm.status) ? ` ${STATUS_MARK(n.fm.status)}` : ""}`);
    if (depth >= max || seen.has(n.fm.id)) return;
    seen.add(n.fm.id);
    const kids = ctx.g.in(n.fm.id, rel).sort((a, b) => typeRank(a) - typeRank(b) || a.fm.title.localeCompare(b.fm.title));
    for (const k of kids) walk(k, depth + 1, seen);
  };
  for (const r of roots) walk(r, 0, new Set());
  return lines.join("\n");
}

const typeRank = (n: KbNode) => NODE_TYPE_NAMES.indexOf(n.fm.type);

function matrix(ctx: DirectiveCtx, spec: { rows: Filter; cols: string[]; via: string[]; depth?: number }, empty: string) {
  const rows = ctx.g.select(spec.rows);
  if (!rows.length) return empty;
  const lines = [`| Item | ${spec.cols.join(" | ")} |`, `|---|${spec.cols.map(() => "---").join("|")}|`];
  for (const r of rows) {
    const reach = ctx.g.reach(r.fm.id, spec.via, spec.depth ?? 3);
    const cells = spec.cols.map((t) => {
      const hits = [...reach]
        .map((id) => ctx.g.byId.get(id))
        .filter((x): x is KbNode => x?.fm.type === t)
        .sort((a, b) => a.fm.title.localeCompare(b.fm.title));
      return hits.length ? hits.map(ctx.link).join(", ") : "— (none)";
    });
    lines.push(`| ${ctx.link(r)} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

function coverage(ctx: DirectiveCtx, spec: { type: string; rel: EdgeType }) {
  const ns = ctx.g.select(spec.type);
  if (!ns.length) return `_No ${spec.type} nodes._`;
  const uncovered = ns.filter((n) => ctx.g.in(n.fm.id, spec.rel).length === 0);
  const pct = Math.round(((ns.length - uncovered.length) / ns.length) * 100);
  const head = `**${pct}%** of ${spec.type} nodes (${ns.length - uncovered.length}/${ns.length}) have at least one "${EDGE_LABELS[spec.rel].in.toLowerCase()}" link.`;
  if (!uncovered.length) return head;
  return [head, "", `<details><summary>${uncovered.length} without coverage</summary>`, "", ...uncovered.map((n) => `- ${ctx.link(n)}`), "", "</details>"].join("\n");
}

function stats({ g }: DirectiveCtx) {
  const types = NODE_TYPE_NAMES.filter((t) => g.nodes.some((n) => n.fm.type === t));
  if (!types.length) return "_The KB is empty._";
  const used = NODE_STATUS.filter((s) => g.nodes.some((n) => n.fm.status === s));
  const lines = [`| Type | Total | ${used.join(" | ")} |`, `|---|---|${used.map(() => "---").join("|")}|`];
  for (const t of types) {
    const ns = g.nodes.filter((n) => n.fm.type === t);
    lines.push(`| ${t} | ${ns.length} | ${used.map((s) => ns.filter((n) => n.fm.status === s).length || "").join(" | ")} |`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Diagrams (Mermaid)

const DIAGRAMS = ["modules", "er", "graph", "capabilities", "usecases", "screenflow", "sequence", "states", "lifecycle", "deployment"];

function diagram(ctx: DirectiveCtx, kind: string, spec: Spec, empty: string) {
  const within = spec.within as string | undefined;
  const g = ctx.g;
  const one = (body: string): Figure[] => (body ? [{ body }] : []);
  const figs: Figure[] | undefined =
    kind === "modules" ? one(modulesDiagram(ctx, within))
    : kind === "er" ? erFigures(ctx, within)
    : kind === "graph" ? one(graphDiagram(ctx, spec))
    : kind === "capabilities" ? capabilityMap(g)
    : kind === "usecases" ? useCases(g, within)
    : kind === "screenflow" ? screenFlow(g, within)
    : kind === "sequence" ? sequence(g, within)
    : kind === "states" ? states(g, within)
    : kind === "lifecycle" ? lifecycle(g, within)
    : kind === "deployment" ? deployment(g)
    : undefined;
  if (figs === undefined) throw new Error(`unknown diagram "${kind}" (${DIAGRAMS.join(" | ")})`);
  const shown = figs.filter((f) => drawable(f.body));
  // there are boxes, only no lines between them: say so (the template's empty text says there is nothing)
  if (!shown.length) return figs.length ? (empty === "" ? "" : "_No diagram: nothing here is linked to anything else yet._") : empty;
  return shown.map((f) => `${f.caption ? `${f.caption}\n\n` : ""}\`\`\`mermaid\n${f.body}\n\`\`\``).join("\n\n");
}

/**
 * The process flow of a feature (`process: this` on a feature's page), of each feature of a capability or
 * module, or of every feature (`process: all`): from the code, marked by the recordings, tests, checked rules
 * and people's edits. `view: technical` adds the APIs and tables.
 */
function processBlock(ctx: DirectiveCtx, spec: Spec, empty: string): string {
  const g = ctx.g;
  const v = spec.process;
  const id = v === "this" ? ctx.self?.fm.id : typeof v === "string" && v !== "all" ? v : undefined;
  if (v === "this" && !id) throw new Error("process: this needs a per-node template (each: in the template's front matter)");
  const node = id ? g.byId.get(id) : undefined;
  if (id && !node) throw new Error(`process: no node with id ${id}`);
  const feats = !node ? g.select("Feature") : node.fm.type === "Feature" ? [node] : g.select("Feature").filter((x) => g.scope(node.fm.id).has(x.fm.id));
  const opts = {
    view: spec.view === "technical" ? ("technical" as const) : ("business" as const),
    maxBoxes: typeof spec.maxBoxes === "number" ? spec.maxBoxes : undefined,
    data: ctx.book?.process,
    claims: ctx.book?.understanding?.workflows,
  };
  const out: string[] = [];
  for (const x of feats) {
    const m = processModel(g, x.fm.id, opts);
    if (!m) continue;
    const head = feats.length > 1 || node?.fm.type !== "Feature" ? `**${ctx.link(x)}**\n\n` : "";
    out.push(`${head}\`\`\`mermaid\n${processMermaid(m)}\n\`\`\`\n\n${processNotes(m)}`);
  }
  return out.length ? out.join("\n\n") : empty;
}

/** HLD component view: modules with their contents, cross-module dependencies, integrations. */
function modulesDiagram({ g }: DirectiveCtx, within?: string): string {
  const scope = within ? g.scope(within) : undefined;
  const modules = g.select("Module").filter((m) => !scope || (scope.has(m.fm.id) && m.fm.id !== within));
  if (!modules.length) return "";
  const moduleOf = new Map<string, string>();
  for (const m of modules) for (const n of g.in(m.fm.id, "part_of")) moduleOf.set(n.fm.id, m.fm.id);
  // components inherit the module of a page that renders them
  for (const n of g.select("Component")) {
    if (moduleOf.has(n.fm.id)) continue;
    const owner = g.in(n.fm.id, "renders").map((p) => moduleOf.get(p.fm.id)).find(Boolean);
    if (owner) moduleOf.set(n.fm.id, owner);
  }
  const lines = ["flowchart LR"];
  for (const m of modules) {
    const members = g.nodes.filter((n) => moduleOf.get(n.fm.id) === m.fm.id);
    const count = (t: string, word: string) => {
      const k = members.filter((x) => x.fm.type === t).length;
      return k ? `${k} ${k > 1 ? word.replace(/y$/, "ie") + "s" : word}` : "";
    };
    const detail = [count("Page", "page"), count("Endpoint", "API"), count("Entity", "entity")].filter(Boolean).join(" · ");
    lines.push(`  ${mid(m.fm.id)}["<b>${label(m.fm.title)}</b><br/>${detail}"]`);
  }
  const deps = new Map<string, Set<string>>();
  for (const n of g.nodes) {
    const from = moduleOf.get(n.fm.id);
    if (!from) continue;
    for (const rel of ["calls", "reads", "writes", "renders"] as EdgeType[])
      for (const t of n.fm.edges[rel] ?? []) {
        const to = moduleOf.get(t);
        if (to && to !== from) (deps.get(from) ?? deps.set(from, new Set()).get(from)!).add(to);
      }
  }
  for (const [from, tos] of [...deps].sort()) for (const to of [...tos].sort()) lines.push(`  ${mid(from)} --> ${mid(to)}`);
  for (const i of g.select("Integration")) {
    lines.push(`  ${mid(i.fm.id)}[("${label(i.fm.title)}")]`);
    for (const c of g.in(i.fm.id, "calls")) {
      const from = moduleOf.get(c.fm.id);
      if (from) lines.push(`  ${mid(from)} -.-> ${mid(i.fm.id)}`);
    }
  }
  return [...new Set(lines)].join("\n");
}

/** Entities with fields; relations inferred from fields named after other entities (orderId, order_id, type Order). */
/** Entities and their links; more than MAX_BOXES are cut by module, then by what links them, each part with the links it has to the others. */
function erFigures(ctx: DirectiveCtx, within?: string): Figure[] {
  const ents = ctx.g.select(within ? { type: "Entity", within } : "Entity");
  if (ents.length <= MAX_BOXES) return erDiagram(ctx, ents) ? [{ body: erDiagram(ctx, ents) }] : [];
  const links = erLinks(ents);
  const parts = cutBoxes(ents.map((e) => e.fm.id), (id) => moduleTitle(ctx.g, id), links.map((l) => [l.from, l.to]));
  const title = new Map(ents.map((e) => [e.fm.id, e.fm.title]));
  return parts.map((p) => {
    const inPart = new Set(p.ids);
    const out = links.filter((l) => inPart.has(l.from) !== inPart.has(l.to)).map((l) => `${title.get(l.from)} → ${title.get(l.to)}`);
    const uniq = [...new Set(out)].sort();
    const caption = `**${p.title || "Data"}**${uniq.length ? ` (links to other parts: ${uniq.slice(0, 6).join(", ")}${uniq.length > 6 ? `, and ${uniq.length - 6} more` : ""})` : ""}`;
    return { caption, body: erDiagram(ctx, ents.filter((e) => inPart.has(e.fm.id))) };
  });
}

/** Links between entities: a field named after another entity (`userId`) or typed as one. */
function erLinks(ents: KbNode[]): { from: string; to: string; field: string }[] {
  const byName = new Map(ents.map((e) => [e.fm.title.toLowerCase(), e]));
  const out: { from: string; to: string; field: string }[] = [];
  const ids = new Map(ents.map((e) => [e.fm.id, e]));
  for (const e of ents)
    for (const f of (e.fm.attrs.fields as { name: string; type?: string }[] | undefined) ?? []) {
      const mref = modelOf(e).fields.find((x) => x.name === f.name)?.ref;
      const byRef = mref ? (ids.get(mref) ?? byName.get(mref.toLowerCase())) : undefined;
      if (byRef && byRef.fm.id !== e.fm.id) {
        out.push({ from: byRef.fm.id, to: e.fm.id, field: f.name });
        continue;
      }
      const ref = f.name.replace(/(_id|Id|_ids|Ids)$/, "").toLowerCase();
      const typeRef = (f.type ?? "").replace(/[\[\]<>?]|List|Set|Array/g, "").toLowerCase();
      const target = byName.get(ref) ?? byName.get(typeRef);
      if (target && target.fm.id !== e.fm.id) out.push({ from: target.fm.id, to: e.fm.id, field: f.name });
    }
  return out;
}

function erDiagram(_ctx: DirectiveCtx, ents: KbNode[]): string {
  if (!ents.length) return "";
  const names = new Map(ents.map((e) => [e.fm.title.toLowerCase(), e.fm.title]));
  const lines = ["erDiagram"];
  const rels = new Set<string>();
  for (const e of ents) {
    const fields = (e.fm.attrs.fields as { name: string; type?: string }[] | undefined) ?? [];
    const model = modelOf(e);
    const ent = erName(e.fm.title);
    lines.push(`  ${ent} {`);
    for (const f of model.fields) lines.push(`    ${erType(f.type)} ${erName(f.name)}${f.key === "primary" ? " PK" : f.ref ? " FK" : ""}`);
    lines.push("  }");
    for (const f of fields) {
      const mref = model.fields.find((x) => x.name === f.name)?.ref;
      const refEnt = mref ? ents.find((x) => x.fm.id === mref || x.fm.title.toLowerCase() === mref.toLowerCase()) : undefined;
      if (refEnt && refEnt.fm.id !== e.fm.id) {
        rels.add(`  ${erName(refEnt.fm.title)} ||--o{ ${ent} : "${erName(f.name)}"`);
        continue;
      }
      const ref = f.name.replace(/(_id|Id|_ids|Ids)$/, "").toLowerCase();
      const typeRef = (f.type ?? "").replace(/[\[\]<>?]|List|Set|Array/g, "").toLowerCase();
      const target = names.get(ref) ?? names.get(typeRef);
      if (target && target.toLowerCase() !== e.fm.title.toLowerCase()) rels.add(`  ${erName(target)} ||--o{ ${ent} : "${erName(f.name)}"`);
    }
  }
  return [...lines, ...[...rels].sort()].join("\n");
}

const erName = (s: string) => s.replace(/[^A-Za-z0-9_]/g, "_") || "x";
const erType = (t?: string) => (t ? t.replace(/[^A-Za-z0-9_]/g, "") || "any" : "any");

function graphDiagram({ g }: DirectiveCtx, spec: Spec): string {
  const types = spec.types as string[] | undefined;
  const rels = (spec.rels as EdgeType[] | undefined) ?? ["renders", "calls", "reads", "writes"];
  const ns = g.select(types ? { type: types } : undefined);
  if (!ns.length) return "";
  const ids = new Set(ns.map((n) => n.fm.id));
  const lines = ["flowchart LR", ...ns.map((n) => `  ${mid(n.fm.id)}["${label(n.fm.title)}"]`)];
  for (const n of ns) for (const r of rels) for (const t of n.fm.edges[r] ?? []) if (ids.has(t)) lines.push(`  ${mid(n.fm.id)} -->|${r}| ${mid(t)}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------- generated sections

/** A section the document-section generator wrote on a page (spec §6.3), or what is missing. */
function fill(ctx: DirectiveCtx, spec: Spec): string {
  const f = fillSpec(spec);
  const product = ctx.g.select("Product")[0];
  const target = f.of === "product" || !ctx.self ? product : ctx.self;
  if (!target) return "_No product page yet: run `kbx connect`._";
  const text = fillText(target, f.key, f.heading);
  const where = `${ctx.link(target)}, section "${f.heading}"`;
  if (!text) return `_TBD: not written yet. Run \`kbx book\` (needs a model), or write it on ${where}._`;
  if (!isTbd(text)) return rebaseLinks(text, target, ctx);
  const owners = ctx.g.out(target.fm.id, "owned_by");
  const owner = owners.length ? owners.map(ctx.link).join(", ") : target.fm.owner;
  return `${text}${owner ? ` Owner: ${owner}.` : ""}`;
}

/**
 * A section's links to KB pages (its citations) are relative to the page it is written on: in a document
 * they point where the document's own links to those pages do. Links to pages not in the KB stay as written.
 */
function rebaseLinks(text: string, from: KbNode, ctx: DirectiveCtx): string {
  const dir = from.path.includes("/") ? from.path.slice(0, from.path.lastIndexOf("/")) : "";
  return text.replace(/\]\(((?![a-z]+:|#|\/)[^)\s]+\.md)\)/gi, (m, rel: string) => {
    const parts: string[] = dir ? dir.split("/") : [];
    for (const p of rel.split("/")) {
      if (p === "..") parts.pop();
      else if (p !== ".") parts.push(p);
    }
    const n = ctx.g.nodes.find((x) => x.path === parts.join("/"));
    const to = n ? ctx.link(n).match(/\]\(([^)]*)\)$/)?.[1] : undefined;
    return to ? `](${to})` : m;
  });
}

const HOST_KEYS = new Set(["github", "gitlab", "azure", "bitbucket", "git", "confluence"]);

/**
 * "Changes applied": accepted change requests (verified, or with `acceptedAt`), with their tracker key,
 * the date accepted and the pages they changed. `changes: this` keeps the CRs (and pages) in the
 * template node's scope; `changes: true` lists all.
 */
function changesApplied(ctx: DirectiveCtx, which: unknown, empty: string): string {
  const scope = which === true || which === undefined ? undefined : ctx.g.scope(which === "this" ? (ctx.self?.fm.id ?? "") : String(which));
  const crs = ctx.g.nodes
    .filter((n) => n.fm.type === "CR" && (n.fm.status === "verified" || !!n.fm.attrs.acceptedAt))
    .filter((n) => !scope || (n.fm.edges.changes ?? []).some((x) => scope.has(x)))
    .sort((a, b) => String(a.fm.attrs.acceptedAt ?? "").localeCompare(String(b.fm.attrs.acceptedAt ?? "")) || a.fm.id.localeCompare(b.fm.id));
  if (!crs.length) return empty;
  const tracker = (n: KbNode) => {
    const ext = Object.entries(n.fm.external ?? {}).filter(([k]) => !HOST_KEYS.has(k));
    if (ext.length) return ext.map(([k, v]) => `${k} ${escapeMd(v)}`).join(", ");
    return n.fm.title.match(/\b[A-Z][A-Z0-9]+-\d+\b/)?.[0] ?? "";
  };
  const rows = crs.map((n) => {
    const changed = ctx.g.out(n.fm.id, "changes").filter((x) => !scope || scope.has(x.fm.id));
    return `| ${ctx.link(n)} | ${tracker(n)} | ${escapeMd(String(n.fm.attrs.acceptedAt ?? ""))} | ${changed.map(ctx.link).join(", ")} | ${escapeMd(firstSentence(summaryOf(n)))} |`;
  });
  return ["| Change request | Tracker | Accepted | Pages changed | Summary |", "|---|---|---|---|---|", ...rows].join("\n");
}

// ---------------------------------------------------------------------------- the document set

/** What a feature's kind means (features 1.3.0: kinds found from the code). */
const KIND_TEXT: Record<string, string> = {
  access: "access (who gets in and with what rights)",
  workflow: "workflow (moves work through steps)",
  change: "change (creates or changes data)",
  system: "system (runs without a person: webhooks, jobs)",
  read: "read (finds and shows data)",
};

function uniq(ns: (KbNode | undefined)[]): KbNode[] {
  const seen = new Set<string>();
  return ns.filter((n): n is KbNode => !!n && !seen.has(n.fm.id) && !!seen.add(n.fm.id)).sort((a, b) => a.fm.title.localeCompare(b.fm.title));
}

/** Every document of the set, grouped as people look for them: application, services, capabilities, modules and their features. */
function docmap(ctx: DirectiveCtx): string {
  const { g, link } = ctx;
  // short labels in the map: [Feature BRD](…) -> [BRD](…)
  const docs = (n: KbNode) => (ctx.docs?.(n) ?? "").replace(/\[(?:[\w ]+ )?(BRD|TDD)\]/g, "[$1]").replace(/\), \[/g, ") · [");
  const out: string[] = [];
  const product = g.select("Product")[0];
  if (product && docs(product)) out.push(`**Application**: ${docs(product)}`, "");
  const services = g.select("Service").filter((n) => docs(n));
  if (services.length) out.push("**Services**", "", ...services.map((s) => `- ${link(s)}${s.fm.attrs.role ? ` (${s.fm.attrs.role})` : ""}: ${docs(s)}`), "");
  const caps = g.select("Capability").filter((n) => docs(n));
  if (caps.length) out.push("**Capabilities**", "", ...caps.map((c) => `- ${link(c)}: ${docs(c)}`), "");
  const mods = g.select({ type: "Module", top: true });
  const feats = g.select("Feature").filter((f) => docs(f));
  const byMod = new Map<string, KbNode[]>();
  for (const f of feats) {
    const k = g.topModuleOf(f)?.fm.id ?? "~";
    (byMod.get(k) ?? byMod.set(k, []).get(k)!).push(f);
  }
  const feature = (f: KbNode) => `  - ${link(f)}${typeof f.fm.attrs.kind === "string" ? ` _${f.fm.attrs.kind}_` : ""}: ${docs(f)}`;
  const shown = mods.filter((m) => docs(m) || byMod.has(m.fm.id));
  if (shown.length || byMod.has("~")) {
    out.push("**Modules and their features**", "");
    for (const m of shown) out.push(`- **${link(m)}**${docs(m) ? `: ${docs(m)}` : ""}`, ...(byMod.get(m.fm.id) ?? []).map(feature));
    if (byMod.has("~")) out.push("- _Not in a module yet_", ...byMod.get("~")!.map(feature));
  }
  return out.join("\n").trim() || "_No documents in the set yet: add brd-product, tdd-application, tdd-service, brd-module, tdd-module, brd-feature and tdd-feature to `docs` in kb.yaml._";
}

/** The facts of the page a per-node document is for, as a two-column table. */
function facts(ctx: DirectiveCtx): string {
  const { g, link, self } = ctx;
  if (!self) throw new Error("facts: needs a per-node template (each:)");
  const a = self.fm.attrs as Record<string, unknown>;
  const rows: [string, string][] = [["Page", `${link(self)} \`${self.fm.id}\``], ["Status", `${self.fm.status}${self.fm.tags.includes("inferred") ? " (inferred from the code: to be confirmed)" : ""}`]];
  if (self.fm.type === "Feature") {
    const area = g.moduleOf(self);
    const top = g.topModuleOf(self);
    const parts = g.in(self.fm.id, "implements");
    rows.push(
      ["Kind", typeof a.kind === "string" ? (KIND_TEXT[a.kind] ?? a.kind) : "not classified yet"],
      ["Module", top ? `${link(top)}${area && area.fm.id !== top.fm.id ? ` (area ${link(area)})` : ""}` : ""],
      ["Capability", g.out(self.fm.id, "realizes").map(link).join(", ")],
      ["Built from", parts.map(link).join(", ")],
      ["Runs in", uniq(parts.map((p) => g.serviceOf(p))).map(link).join(", ")],
    );
  } else if (self.fm.type === "Module") {
    const areas = g.select({ type: "Module", within: self.fm.id, self: false });
    const feats = g.select({ type: "Feature", within: self.fm.id });
    const kinds = new Map<string, number>();
    for (const f of feats) kinds.set(String(f.fm.attrs.kind ?? "unclassified"), (kinds.get(String(f.fm.attrs.kind ?? "unclassified")) ?? 0) + 1);
    rows.push(
      ["Areas of the code", areas.map(link).join(", ")],
      ["Features", feats.length ? `${feats.length} (${[...kinds].map(([k, n]) => `${n} ${k}`).join(", ")})` : ""],
      ["Capabilities", uniq(feats.flatMap((f) => g.out(f.fm.id, "realizes"))).map(link).join(", ")],
      ["Runs in", g.select({ type: "Service", within: self.fm.id }).map(link).join(", ")],
      ["Kind", a.technical ? "technical (no business features)" : a.declared ? "declared in the code" : ""],
    );
  } else if (self.fm.type === "Capability") rows.push(["Features", g.in(self.fm.id, "realizes").map(link).join(", ")]);
  if (ctx.docs?.(self)) rows.push(["Other documents", ctx.docs(self)]);
  return ["| | |", "|---|---|", ...rows.filter(([, v]) => v).map(([k, v]) => `| **${k}** | ${v} |`)].join("\n");
}

/** Which other modules a module depends on and which depend on it, and through what (calls, data). */
function moduleDeps(ctx: DirectiveCtx, empty: string): string {
  const { g, link, self } = ctx;
  if (!self || self.fm.type !== "Module") throw new Error("moduledeps: needs each: Module");

  const uses = new Map<string, Set<string>>();
  const usedBy = new Map<string, Set<string>>();
  const note = (m: Map<string, Set<string>>, mod: KbNode | undefined, how: string) => {
    if (!mod || mod.fm.id === self.fm.id) return;
    (m.get(mod.fm.id) ?? m.set(mod.fm.id, new Set()).get(mod.fm.id)!).add(how);
  };
  for (const n of g.nodes) {
    if (n.fm.status === "deprecated" || !["Page", "Component", "Endpoint", "Form", "Interaction"].includes(n.fm.type)) continue;
    const from = g.topModuleOf(n);
    if (!from) continue;
    for (const rel of ["calls", "reads", "writes"] as EdgeType[])
      for (const t of g.out(n.fm.id, rel)) {
        const to = g.topModuleOf(t);
        if (!to || to.fm.id === from.fm.id) continue;
        const how = `${rel === "calls" ? "calls" : rel} ${t.fm.title}`;
        if (from.fm.id === self.fm.id) note(uses, to, how);
        else if (to.fm.id === self.fm.id) note(usedBy, from, `${n.fm.title} ${how}`);
      }
  }

  const rows = (m: Map<string, Set<string>>, dir: string) =>
    [...m].sort().map(([id, how]) => `| ${dir} | ${link(g.byId.get(id)!)} | ${[...how].sort().slice(0, 6).map(escapeMd).join("; ")}${how.size > 6 ? ` and ${how.size - 6} more` : ""} |`);
  const all = [...rows(uses, "uses"), ...rows(usedBy, "used by")];
  return all.length ? ["| | Module | Through |", "|---|---|---|", ...all].join("\n") : empty;
}
