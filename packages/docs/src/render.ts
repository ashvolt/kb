import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { pinLabel, readPin, type KbNode, type KbStore, type Manifest } from "@kbx/spec";
import { renderDirective, STATUS_LEGEND } from "./directives.js";
import { Graph, linker } from "./query.js";
import { threadCsv, threadRows } from "./rtm.js";
import { generateLayout } from "./layout.js";
import { buildModelSchema, buildOpenApi } from "./openapi.js";
import { loadBookData, type BookData } from "./book.js";
import { applyConditions, eachOutPath, parseTemplate, singleOutPath, type TemplateMeta } from "./fills.js";
import { getPath } from "./query.js";
import fg from "fast-glob";

export const DOCS_DIR = "_docs";
export const TEMPLATES_DIR = "_templates";
const BUILTIN_DIR = fileURLToPath(new URL("../templates/", import.meta.url));

export interface TemplateInfo {
  name: string;
  title: string;
  source: "builtin" | "kb";
  file: string;
}

/** Built-in templates, overridden (or extended) by <kb>/_templates/*.md */
export async function listTemplates(kbRoot: string): Promise<TemplateInfo[]> {
  const out = new Map<string, TemplateInfo>();
  for (const [dir, source] of [
    [BUILTIN_DIR, "builtin"],
    [path.join(kbRoot, TEMPLATES_DIR), "kb"],
  ] as const) {
    if (!existsSync(dir)) continue;
    for (const f of (await readdir(dir)).filter((x) => x.endsWith(".md")).sort()) {
      const file = path.join(dir, f);
      const first = (await readFile(file, "utf8")).match(/^#\s+(.+)$/m)?.[1] ?? f;
      out.set(f.replace(/\.md$/, ""), { name: f.replace(/\.md$/, ""), title: first.replace(/\{\{[^}]+\}\}/g, "").replace(/^[\s:—-]+|[\s:—-]+$/g, ""), source, file });
    }
  }
  return [...out.values()];
}

export interface RenderOptions {
  nodes: KbNode[];
  manifest: Manifest;
  /** Where the output will live, relative to the KB root (links are computed from here). */
  outPath: string;
  templateName: string;
  /** The node a per-node template (`each:`) is rendered for. */
  self?: KbNode;
  /** The per-node documents of each node (capability BRDs, CR pages), for the `docs` column. */
  docs?: NodeDocs;
  /** Reports and checked claims for the book's directives (loadBookData). */
  book?: BookData;
}

/** A document generated for one node by a per-node template (`each:`). */
export interface NodeDoc {
  template: string;
  /** "Business Requirements", "Change request": the template's title before the node's. */
  label: string;
  /** Relative to the KB root. */
  path: string;
  /** A template without `each` that says where it goes (`out:`): listed under the product, rendered without a node. */
  single?: boolean;
}

/** The nodes a per-node template is rendered for. */
export function eachTargets(g: Graph, meta: TemplateMeta): KbNode[] {
  if (!meta.each) return [];
  // a stale page is no longer found in the code: it keeps its page, but gets no document
  return g.select(meta.top ? { type: meta.each, top: true } : meta.each).filter((n) => n.fm.status !== "stale");
}

/** Where a template's document for one node (or the template's only document) goes, relative to the KB root. */
export function docPath(name: string, meta: TemplateMeta, g: Graph, n?: KbNode): string {
  if (!meta.each || !n) return `${DOCS_DIR}/${singleOutPath(name, meta)}`;
  return `${DOCS_DIR}/${eachOutPath(name, meta, n.fm.id, meta.out?.includes("{module}") ? g.topModuleOf(n)?.fm.id : undefined)}`;
}
export type NodeDocs = Map<string, NodeDoc[]>;

/** The per-node documents the templates in `wanted` generate, by node id. */
export async function nodeDocs(templates: Map<string, { file: string }>, wanted: string[], graph: Graph): Promise<NodeDocs> {
  const out: NodeDocs = new Map();
  for (const name of wanted) {
    const t = templates.get(name);
    if (!t) continue;
    let parsed: ReturnType<typeof parseTemplate>;
    try {
      parsed = parseTemplate(await readFile(t.file, "utf8"));
    } catch {
      continue;
    }
    const h1 = /^#\s+(.+)$/m.exec(parsed.body)?.[1] ?? "";
    const label = h1.replace(/\s*[:\-–—]?\s*\{\{\s*(self|product)\.\w+\s*\}\}.*$/, "").trim() || (name === "capability" ? "Capability page" : name);
    if (!parsed.meta.each) {
      const product = graph.select("Product")[0];
      if (!parsed.meta.out || !product) continue;
      const list = out.get(product.fm.id) ?? out.set(product.fm.id, []).get(product.fm.id)!;
      list.push({ template: name, label, path: docPath(name, parsed.meta, graph), single: true });
      continue;
    }
    for (const n of eachTargets(graph, parsed.meta)) {
      const list = out.get(n.fm.id) ?? out.set(n.fm.id, []).get(n.fm.id)!;
      list.push({ template: name, label, path: docPath(name, parsed.meta, graph, n) });
    }
  }
  return out;
}

const BLOCK_RE = /^```kbx[ \t]*\n([\s\S]*?)^```[ \t]*$/gm;

/** Render a template string. Bad directives become a visible warning in the output, not a crash. */
export function renderTemplate(template: string, opts: RenderOptions & { graph?: Graph }): { markdown: string; warnings: string[] } {
  let g = opts.graph ?? new Graph(opts.nodes);
  try {
    if (parseTemplate(template).meta.current) g = new Graph(g.nodes.filter((n) => n.fm.status !== "stale"));
  } catch {
    /* reported below */
  }
  const link = linker(opts.outPath);
  const warnings: string[] = [];
  const product = g.select("Product")[0];
  const vars: Record<string, string> = {
    "product.title": product?.fm.title ?? opts.manifest.product,
    "product.id": product?.fm.id ?? "",
    now: new Date().toISOString().slice(0, 10),
    "status.legend": STATUS_LEGEND,
  };

  if (opts.self) {
    vars["self.title"] = opts.self.fm.title;
    vars["self.id"] = opts.self.fm.id;
    vars["self.status"] = opts.self.fm.status;
    vars["self.docs"] = docLinks(opts.docs?.get(opts.self.fm.id), opts.outPath) || "none yet";
  }

  let source: string;
  try {
    source = parseTemplate(template).body;
  } catch (e) {
    warnings.push(`${opts.templateName}: front matter: ${(e as Error).message}`);
    source = template;
  }
  source = applyConditions(source, opts.self, getPath);
  let body = source.replace(BLOCK_RE, (_m, yaml: string) => {
    try {
      const spec = YAML.parse(yaml);
      if (!spec || typeof spec !== "object") throw new Error("empty directive");
      return renderDirective(spec as Record<string, unknown>, { g, link, self: opts.self, docs: (n) => docLinks(opts.docs?.get(n.fm.id), opts.outPath), book: opts.book });
    } catch (e) {
      const msg = `${opts.templateName}: ${(e as Error).message}`;
      warnings.push(msg);
      return `> **Template error:** ${(e as Error).message}`;
    }
  });
  body = body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k: string) => vars[k] ?? m);

  const header = `<!-- Generated by kbx from template "${opts.templateName}". Do not edit: change the KB nodes, or override the template in kb/${TEMPLATES_DIR}/${opts.templateName}.md -->\n`;
  return { markdown: header + body.trimEnd() + "\n", warnings };
}

function docLinks(docs: NodeDoc[] | undefined, outPath: string): string {
  const dir = path.posix.dirname(outPath);
  return (docs ?? []).filter((d) => d.path !== outPath).map((d) => `[${d.label}](${path.posix.relative(dir, d.path)})`).join(", ");
}

/** The business book (B0-B12) and the developer book (D0-D13): the same shared rows, one document per ground. */
export const BUSINESS_DOCS = ["business-start", "business-product", "business-catalogue", "business-access", "business-objects", "business-screens", "business-asked-built", "business-changes", "business-health", "business-decisions", "business-feature"];
export const DEVELOPER_DOCS = ["developer-start", "developer-run", "developer-system", "developer-access", "developer-words", "developer-screens", "developer-findings", "developer-impact", "developer-tests", "developer-reference", "developer-quality"];

/** The book, the capability pages and the two grounds' books are always written, unless kb.yaml says `book: false`. */
export const BOOK_DOCS = ["book", "capability", ...BUSINESS_DOCS, ...DEVELOPER_DOCS];

/** The documents a KB gets: those kb.yaml lists, and the book. */
export function docsOf(manifest: Manifest): string[] {
  const off = (manifest as { book?: unknown }).book === false;
  return [...manifest.docs, ...(off ? [] : BOOK_DOCS.filter((d) => !manifest.docs.includes(d)))];
}

export interface GenerateReport {
  written: string[];
  unchanged: string[];
  /** Per-node documents whose node is gone or retired. */
  removed: string[];
  warnings: string[];
}

/**
 * The line under a document's title that says which code its facts were read from ("Facts from the code as of
 * commit abc1234"), from the app pin. Nothing without a pin.
 */
export function withFactsAsOf(markdown: string, asOf: string | undefined): string {
  if (!asOf) return markdown;
  const line = `*Facts from the code as of ${asOf}.*`;
  const m = markdown.match(/^# .*\n/m);
  if (!m) return markdown.replace(/^((?:<!--[^\n]*-->\n)*)/, `$1${line}\n\n`);
  const at = m.index! + m[0].length;
  return `${markdown.slice(0, at)}\n${line}\n${markdown.slice(at)}`;
}

/** Render the manifest's docs (or `only`) into <kb>/_docs/, plus the KB landing page index.md. */
export async function generateDocs(opts: { store: KbStore; manifest: Manifest; only?: string[]; layouts?: string[] }): Promise<GenerateReport> {
  const { nodes, issues } = await opts.store.loadAll();
  const graph = new Graph(nodes);
  const templates = new Map((await listTemplates(opts.store.root)).map((t) => [t.name, t]));
  const wanted = opts.only ?? docsOf(opts.manifest);
  const report: GenerateReport = { written: [], unchanged: [], removed: [], warnings: issues.map((i) => `${i.path}: ${i.message}`) };
  // links to per-node documents point at the ones the manifest generates, whatever `only` renders now
  const docs = await nodeDocs(templates, docsOf(opts.manifest), graph);
  const book = await loadBookData(opts.store.root);
  const asOf = pinLabel(await readPin(opts.store.root));

  // rendered first, written last: a link may only point at a page that exists or a document this run writes
  const pending: { rel: string; markdown: string }[] = [];
  const emit = async (rel: string, name: string, self?: KbNode) => {
    const t = templates.get(name);
    if (!t) {
      report.warnings.push(`no template named "${name}" (built-in or kb/${TEMPLATES_DIR}/${name}.md)`);
      return;
    }
    const r = renderTemplate(await readFile(t.file, "utf8"), { nodes, graph, manifest: opts.manifest, outPath: rel, templateName: name, self, docs, book });
    report.warnings.push(...r.warnings);
    pending.push({ rel, markdown: r.markdown });
  };
  const write = async (rel: string, markdown: string) => {
    const r = { markdown };
    const abs = opts.store.abs(rel);
    const cur = existsSync(abs) ? await readFile(abs, "utf8") : undefined;
    // ignore the date substitution when deciding whether anything changed
    if (cur !== undefined && stripDates(cur) === stripDates(r.markdown)) {
      report.unchanged.push(rel);
      return;
    }
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, r.markdown, "utf8");
    report.written.push(rel);
  };

  for (const name of wanted) {
    const t = templates.get(name);
    let meta: ReturnType<typeof parseTemplate>["meta"] = {};
    try {
      if (t) meta = parseTemplate(await readFile(t.file, "utf8")).meta;
    } catch (e) {
      report.warnings.push(`${name}: front matter: ${(e as Error).message}`);
    }
    if (!meta.each) {
      await emit(docPath(name, meta, graph), name);
      continue;
    }
    // one document per node of the type; documents of nodes that are gone, retired or moved are removed
    const keep = new Set<string>();
    for (const n of eachTargets(graph, meta)) {
      const rel = docPath(name, meta, graph, n);
      keep.add(rel);
      await emit(rel, name, n);
    }
    const pattern = `${DOCS_DIR}/${eachOutPath(name, meta, "*", "*")}`;
    for (const old of await fg(pattern, { cwd: opts.store.root, onlyFiles: true })) {
      if (keep.has(old)) continue;
      const text = await readFile(opts.store.abs(old), "utf8").catch(() => "");
      if (!text.startsWith(`<!-- Generated by kbx from template "${name}".`)) continue; // not ours
      await rm(opts.store.abs(old), { force: true });
      report.removed.push(old);
      // folders the document leaves empty (a feature that moved to another module)
      for (let dir = path.posix.dirname(old); dir.startsWith(`${DOCS_DIR}/`); dir = path.posix.dirname(dir)) {
        const left = await readdir(opts.store.abs(dir)).catch(() => ["?"]);
        if (left.length) break;
        await rm(opts.store.abs(dir), { recursive: true, force: true });
      }
    }
  }
  // the traceability thread as a spreadsheet, next to the traceability document
  if (wanted.includes("traceability")) {
    const rel = `${DOCS_DIR}/traceability.csv`;
    const csv = threadCsv(threadRows(graph));
    const abs = opts.store.abs(rel);
    if (existsSync(abs) && (await readFile(abs, "utf8")) === csv) report.unchanged.push(rel);
    else {
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, csv, "utf8");
      report.written.push(rel);
    }
  }
  // the API as OpenAPI 3.1, next to the LLD that describes it
  if (wanted.includes("lld") && nodes.some((n) => n.fm.type === "Endpoint")) {
    const rel = `${DOCS_DIR}/openapi.json`;
    const json = JSON.stringify(buildOpenApi(nodes, opts.manifest).doc, null, 2) + "\n";
    const abs = opts.store.abs(rel);
    if (existsSync(abs) && (await readFile(abs, "utf8")) === json) report.unchanged.push(rel);
    else {
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, json, "utf8");
      report.written.push(rel);
    }
  }
  // the data model as JSON Schema, stack-neutral, next to the LLD too
  if (wanted.includes("lld") && nodes.some((n) => n.fm.type === "Entity")) {
    const rel = `${DOCS_DIR}/model.schema.json`;
    const json = JSON.stringify(buildModelSchema(nodes, opts.manifest.product), null, 2) + "\n";
    const abs = opts.store.abs(rel);
    if (existsSync(abs) && (await readFile(abs, "utf8")) === json) report.unchanged.push(rel);
    else {
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, json, "utf8");
      report.written.push(rel);
    }
  }
  if (!opts.only) await emit("index.md", "index");
  const made = new Set(pending.map((p) => p.rel));
  for (const p of pending) await write(p.rel, withFactsAsOf(unlinkMissing(p.markdown, p.rel, (to) => made.has(to) || existsSync(opts.store.abs(to))), asOf));
  // documentation trees (layouts) over the same graph
  for (const name of opts.layouts ?? (opts.only ? [] : opts.manifest.layouts)) {
    const r = await generateLayout({ store: opts.store, manifest: opts.manifest, name, nodes, graph, docs, book, asOf });
    report.written.push(...r.written);
    report.unchanged.push(...r.unchanged);
    report.warnings.push(...r.warnings);
  }
  return report;
}

/**
 * A link to a page or document that does not exist (one the manifest does not generate, or not written yet)
 * becomes its plain text with "(not written yet)": a reader never follows a link to nothing. Only relative
 * links to .md files are checked; links to the web, anchors and other files are left as they are.
 */
export function unlinkMissing(markdown: string, rel: string, exists: (kbRel: string) => boolean): string {
  const dir = path.posix.dirname(rel);
  return markdown.replace(/(!?)\[([^\]\n]*)\]\(([^)\s#]+\.md)(#[^)\s]*)?\)/g, (all, bang: string, text: string, to: string) => {
    if (bang || /^[a-z][a-z0-9+.-]*:/i.test(to) || to.startsWith("/")) return all;
    const target = path.posix.normalize(path.posix.join(dir, to));
    if (target.startsWith("..") || exists(target)) return all;
    return `${text} (not written yet)`;
  });
}

const stripDates = (s: string) => s.replace(/\d{4}-\d{2}-\d{2}/g, "");
