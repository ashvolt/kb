/**
 * Layouts: a numbered documentation tree (e.g. the SDLC tree 00-Home … 15-Sample-Project) generated
 * as a view over the KB. The KB stays a graph with one page per thing; a layout is a folder of
 * templates shipped with kbx (`layouts/<name>/`), overridable per KB in `_templates/layouts/<name>/`.
 *
 * - Every `README.md` is rendered from the KB (directives, links) and rebuilt on each run. A README
 *   that is only `document: <template>` renders that composed document (BRD, HLD…) in place.
 * - Every other file (Templates/, Samples/) is copied once; after that it belongs to people.
 * - Pages people add to a folder are kept and listed in that folder's README.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fg from "fast-glob";
import { NODE_TYPES, pinLabel, readPin, type KbNode, type KbStore, type Manifest } from "@kbx/spec";
import { Graph } from "./query.js";
import { docsOf, listTemplates, nodeDocs, renderTemplate, TEMPLATES_DIR, withFactsAsOf, type GenerateReport, type NodeDocs } from "./render.js";
import { threadCsv, threadRows } from "./rtm.js";
import { buildModelSchema, buildOpenApi } from "./openapi.js";
import { loadBookData, type BookData } from "./book.js";

const BUILTIN_LAYOUTS = fileURLToPath(new URL("../layouts/", import.meta.url));
const BUILTIN_TEMPLATES = fileURLToPath(new URL("../templates/", import.meta.url));

export interface LayoutInfo {
  name: string;
  source: "builtin" | "kb";
  dir: string;
}

/** Built-in layouts plus the ones a KB defines in `_templates/layouts/<name>/`. */
export async function listLayouts(kbRoot: string): Promise<LayoutInfo[]> {
  const out = new Map<string, LayoutInfo>();
  for (const [dir, source] of [
    [BUILTIN_LAYOUTS, "builtin"],
    [path.join(kbRoot, TEMPLATES_DIR, "layouts"), "kb"],
  ] as const) {
    if (!existsSync(dir)) continue;
    for (const e of await readdir(dir, { withFileTypes: true })) if (e.isDirectory() && !out.has(e.name)) out.set(e.name, { name: e.name, source, dir: path.join(dir, e.name) });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Where a layout is written, relative to the KB root. */
export const layoutDir = (name: string) => `_${name}`;

const DOCUMENT_ONLY = /^\s*```kbx[ \t]*\n\s*document:\s*([\w-]+)\s*\n```\s*$/;
const stripDates = (s: string) => s.replace(/\d{4}-\d{2}-\d{2}/g, "");

/** Files a layout ships: layout-relative path -> source file (a KB override wins over the built-in file). */
async function layoutSources(kbRoot: string, name: string): Promise<Map<string, string>> {
  const sources = new Map<string, string>();
  for (const dir of [path.join(BUILTIN_LAYOUTS, name), path.join(kbRoot, TEMPLATES_DIR, "layouts", name)]) {
    if (!existsSync(dir)) continue;
    for (const rel of await fg("**/*", { cwd: dir, onlyFiles: true, dot: false })) sources.set(rel, path.join(dir, rel));
  }
  return sources;
}

interface ReadmeCtx {
  store: KbStore;
  manifest: Manifest;
  name: string;
  nodes: KbNode[];
  graph: Graph;
  templates: Map<string, { file: string }>;
  layoutPaths: Set<string>;
  docs: NodeDocs;
  book: BookData;
}

/** Render one layout README from the KB. `files` are data files the page asks for (openapi.json, traceability.csv). */
async function renderReadme(ctx: ReadmeCtx, rel: string, src: string) {
  const out = `${layoutDir(ctx.name)}/${rel}`;
  const dir = path.posix.dirname(out);
  const warnings: string[] = [];
  const files: { path: string; text: string }[] = [];
  let text = await readFile(src, "utf8");
  let templateName = `layouts/${ctx.name}/${rel}`;
  const doc = DOCUMENT_ONLY.exec(text)?.[1];
  if (doc) {
    const t = ctx.templates.get(doc);
    if (!t) return { out, doc, markdown: undefined, source: text, warnings: [`${templateName}: no template named "${doc}"`], files };
    text = await readFile(t.file, "utf8");
    templateName = doc;
    if (doc === "traceability") files.push({ path: `${dir}/traceability.csv`, text: threadCsv(threadRows(ctx.graph)) });
  }
  // data files a page asks for: <!-- kbx:write openapi.json --> / <!-- kbx:write traceability.csv -->
  for (const m of text.matchAll(/<!--\s*kbx:write\s+(openapi\.json|model\.schema\.json|traceability\.csv)\s*-->/g)) {
    if (m[1] === "model.schema.json") files.push({ path: `${dir}/model.schema.json`, text: JSON.stringify(buildModelSchema(ctx.nodes, ctx.manifest.product), null, 2) + "\n" });
    else if (m[1] === "openapi.json") files.push({ path: `${dir}/openapi.json`, text: JSON.stringify(buildOpenApi(ctx.nodes, ctx.manifest).doc, null, 2) + "\n" });
    else files.push({ path: `${dir}/traceability.csv`, text: threadCsv(threadRows(ctx.graph)) });
  }
  const r = renderTemplate(text, { nodes: ctx.nodes, graph: ctx.graph, manifest: ctx.manifest, outPath: out, templateName, docs: ctx.docs, book: ctx.book });
  warnings.push(...r.warnings);
  const header = `<!-- Generated by kbx (layout "${ctx.name}"${doc ? `, document "${doc}"` : ""}). Rebuilt on every \`kbx docs\`: change the KB, or override this page in kb/${TEMPLATES_DIR}/${doc ? `${doc}.md` : `layouts/${ctx.name}/${rel}`}. Pages you add to this folder are kept. -->\n`;
  const body = r.markdown.replace(/^<!--[^\n]*-->\n/, "");
  const markdown = header + body + (await peoplesPages(ctx.store.abs(dir), path.posix.dirname(rel), ctx.layoutPaths));
  return { out, doc, markdown, source: text, warnings, files };
}

async function readmeCtx(opts: LayoutOpts, sources: Map<string, string>): Promise<ReadmeCtx> {
  const nodes = opts.nodes ?? (await opts.store.loadAll()).nodes;
  const graph = opts.graph ?? new Graph(nodes);
  const templates = new Map((await listTemplates(opts.store.root)).map((t) => [t.name, t]));
  return {
    store: opts.store,
    manifest: opts.manifest,
    name: opts.name,
    nodes,
    graph,
    templates,
    layoutPaths: new Set(sources.keys()),
    docs: opts.docs ?? (await nodeDocs(templates, docsOf(opts.manifest), graph)),
    book: opts.book ?? (await loadBookData(opts.store.root)),
  };
}

type LayoutOpts = { store: KbStore; manifest: Manifest; name: string; nodes?: KbNode[]; graph?: Graph; docs?: NodeDocs; book?: BookData; /** Which code the facts come from (pinLabel), shown under each title. */ asOf?: string };

export async function generateLayout(opts: LayoutOpts): Promise<GenerateReport> {
  const report: GenerateReport = { written: [], unchanged: [], removed: [], warnings: [] };
  const sources = await layoutSources(opts.store.root, opts.name);
  if (!sources.size) {
    report.warnings.push(`no layout named "${opts.name}" (built-in or kb/${TEMPLATES_DIR}/layouts/${opts.name}/)`);
    return report;
  }
  const ctx = await readmeCtx(opts, sources);
  const outDir = layoutDir(opts.name);
  const asOf = "asOf" in opts ? opts.asOf : pinLabel(await readPin(opts.store.root));

  const write = async (rel: string, text: string) => {
    const abs = opts.store.abs(rel);
    const cur = existsSync(abs) ? await readFile(abs, "utf8") : undefined;
    if (cur !== undefined && stripDates(cur) === stripDates(text)) return void report.unchanged.push(rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, text, "utf8");
    report.written.push(rel);
  };

  for (const [rel, src] of [...sources].sort(([a], [b]) => a.localeCompare(b))) {
    const out = `${outDir}/${rel}`;
    if (path.posix.basename(rel) !== "README.md") {
      // Templates and Samples: copied once, then owned by people
      if (existsSync(opts.store.abs(out))) report.unchanged.push(out);
      else {
        await mkdir(path.dirname(opts.store.abs(out)), { recursive: true });
        await copyFile(src, opts.store.abs(out));
        report.written.push(out);
      }
      continue;
    }
    const r = await renderReadme(ctx, rel, src);
    report.warnings.push(...r.warnings);
    if (r.markdown === undefined) continue;
    for (const f of r.files) await write(f.path, f.text);
    await write(out, withFactsAsOf(r.markdown, asOf));
  }
  return report;
}

// ---------------------------------------------------------------- live view (studio)

/**
 * What a layout file is:
 * - `generated`: a README rebuilt from the KB on every run
 * - `document`: a README that renders a composed document (BRD, HLD…) in place
 * - `people`: a README for a folder kbx cannot fill from code; people add pages to it
 * - `template` / `sample`: copied once from the layout, then owned by people
 * - `page`: a page people added to the folder
 */
export type LayoutFileKind = "generated" | "document" | "people" | "template" | "sample" | "page";

export interface LayoutFile {
  /** Path inside the layout, e.g. "03-Discovery/Personas/README.md". */
  path: string;
  kind: LayoutFileKind;
  title: string;
  /** People can edit it (templates, samples and their own pages). */
  editable: boolean;
}

const PEOPLE_README = /Written by people/i;

/** Every file of a layout as the studio shows it: what the layout ships plus the pages people added under kb/_<name>/. */
export async function layoutFiles(kbRoot: string, name: string): Promise<LayoutFile[] | undefined> {
  const sources = await layoutSources(kbRoot, name);
  if (!sources.size) return undefined;
  const out = new Map<string, LayoutFile>();
  for (const [rel, src] of sources) {
    if (!rel.endsWith(".md")) continue;
    const base = path.posix.basename(rel);
    if (base === "README.md") {
      const text = await readFile(src, "utf8");
      const kind: LayoutFileKind = DOCUMENT_ONLY.test(text) ? "document" : PEOPLE_README.test(text) ? "people" : "generated";
      out.set(rel, { path: rel, kind, title: folderTitle(rel, text), editable: false });
    } else {
      const kind: LayoutFileKind = /(^|\/)Samples\//.test(rel) ? "sample" : "template";
      const abs = path.join(kbRoot, layoutDir(name), rel);
      out.set(rel, { path: rel, kind, title: headingOf(await readFile(existsSync(abs) ? abs : src, "utf8")) ?? base.replace(/\.md$/, ""), editable: true });
    }
  }
  const dir = path.join(kbRoot, layoutDir(name));
  if (existsSync(dir))
    for (const rel of await fg("**/*.md", { cwd: dir, onlyFiles: true, dot: false })) {
      if (out.has(rel) || path.posix.basename(rel) === "README.md") continue;
      out.set(rel, { path: rel, kind: "page", title: headingOf(await readFile(path.join(dir, rel), "utf8")) ?? path.posix.basename(rel, ".md"), editable: true });
    }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** A KB node type a README draws from that has no pages yet, and how to get some. */
export interface LayoutNeed {
  type: string;
  how: string;
}

const NEED_HOW: Record<string, string> = {
  Product: "kbx interview (product questions)",
  Stakeholder: "kbx interview (people questions)",
  Persona: "kbx interview (people questions)",
  Capability: "kbx interview (capabilities), or kbx discover -p features",
  Feature: "kbx discover -p features, or kbx interview (features)",
  Requirement: "kbx intake <documents>, or add pages in the studio",
  Objective: "kbx intake <documents> (business case, BRD), or add pages in the studio",
  Kpi: "kbx intake <documents> (success measures), or add pages in the studio",
  Risk: "kbx intake <documents> (risk log, BRD), or add pages in the studio",
  BusinessRule: "kbx intake <documents>, or kbx discover",
  NFR: "kbx interview (quality questions), or kbx intake <documents>",
  QualityGate: "kbx interview (quality questions)",
  SecurityControl: "kbx interview (quality questions), or add pages in the studio",
  ADR: "add ADR pages in the studio",
  Epic: "plan a change request in the studio (Change requests → Plan)",
  Story: "plan a change request in the studio (Change requests → Plan)",
  Task: "plan a change request in the studio (Change requests → Plan)",
  Release: "add pages in the studio",
  Sprint: "add pages in the studio",
  CR: "open a change request in the studio",
  TestCase: "kbx discover (reads the tests in the repo)",
  Source: "kbx intake <documents>",
};
const IMPLIED: Record<string, string> = { features: "Feature", endpoints: "Endpoint", dictionary: "Entity" };
const TYPE_NAMES = new Set<string>(Object.keys(NODE_TYPES));

/** Node types the kbx blocks of a template read that have no pages in the KB: why a section comes out empty. */
export function layoutNeeds(template: string, nodes: KbNode[]): LayoutNeed[] {
  const wanted = new Set<string>();
  for (const m of template.matchAll(/```kbx[ \t]*\n([\s\S]*?)```/g)) {
    for (const w of m[1]!.match(/\b[A-Za-z]+\b/g) ?? []) {
      if (TYPE_NAMES.has(w)) wanted.add(w);
      if (IMPLIED[w]) wanted.add(IMPLIED[w]!);
    }
  }
  const have = new Set(nodes.map((n) => n.fm.type as string));
  return [...wanted].filter((t) => !have.has(t)).sort().map((type) => ({ type, how: NEED_HOW[type] ?? "kbx discover, or add pages in the studio" }));
}

export interface LayoutPage {
  path: string;
  kind: LayoutFileKind;
  /** KB-relative path the page is written to (kb/_<name>/…). */
  out: string;
  markdown: string;
  warnings: string[];
  needs: LayoutNeed[];
  editable: boolean;
}

/** One layout page as it is now: READMEs rendered live from the KB, other files read from kb/_<name>/ (or the layout until copied). */
export async function renderLayoutPage(opts: { store: KbStore; manifest: Manifest; name: string; path: string; nodes?: KbNode[]; graph?: Graph }): Promise<LayoutPage | undefined> {
  const files = await layoutFiles(opts.store.root, opts.name);
  const f = files?.find((x) => x.path === opts.path);
  if (!f) return undefined;
  const out = `${layoutDir(opts.name)}/${f.path}`;
  if (f.editable) {
    const abs = opts.store.abs(out);
    const src = (await layoutSources(opts.store.root, opts.name)).get(f.path);
    const markdown = await readFile(existsSync(abs) ? abs : src!, "utf8");
    return { path: f.path, kind: f.kind, out, markdown, warnings: [], needs: [], editable: true };
  }
  const sources = await layoutSources(opts.store.root, opts.name);
  const ctx = await readmeCtx(opts, sources);
  const r = await renderReadme(ctx, f.path, sources.get(f.path)!);
  return { path: f.path, kind: f.kind, out, markdown: r.markdown ?? "", warnings: r.warnings, needs: layoutNeeds(r.source, ctx.nodes), editable: false };
}

// ---------------------------------------------------------------- editing templates (studio)

/** Which template a page is made from: a document (brd, tdd…) or a layout README. */
export type TemplateRef = { doc: string } | { layout: string; path: string };

export interface EditableTemplate {
  /** Where an edit is saved, relative to the KB root (kb/_templates/…): the KB's override of the built-in. */
  path: string;
  text: string;
  /** The KB already overrides the built-in (or the template is the KB's own). */
  overridden: boolean;
  /** A built-in exists to go back to. */
  builtin: boolean;
  /** The document the ref resolved to (a layout README that only renders a document edits that document). */
  doc?: string;
}

/** The template behind a document or a layout README, as people edit it in the studio. */
export async function editableTemplate(kbRoot: string, ref: TemplateRef): Promise<EditableTemplate | undefined> {
  if ("layout" in ref) {
    if (path.posix.basename(ref.path) !== "README.md") return undefined;
    const override = path.join(kbRoot, TEMPLATES_DIR, "layouts", ref.layout, ref.path);
    const builtin = path.join(BUILTIN_LAYOUTS, ref.layout, ref.path);
    const has = existsSync(override);
    if (!has && !existsSync(builtin)) return undefined;
    const text = await readFile(has ? override : builtin, "utf8");
    const doc = DOCUMENT_ONLY.exec(text)?.[1];
    if (doc) return editableTemplate(kbRoot, { doc });
    return { path: path.posix.join(TEMPLATES_DIR, "layouts", ref.layout, ref.path), text, overridden: has, builtin: existsSync(builtin) };
  }
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(ref.doc)) return undefined;
  const t = (await listTemplates(kbRoot)).find((x) => x.name === ref.doc);
  if (!t) return undefined;
  const builtin = existsSync(path.join(BUILTIN_TEMPLATES, `${ref.doc}.md`));
  return { path: `${TEMPLATES_DIR}/${ref.doc}.md`, text: await readFile(t.file, "utf8"), overridden: t.source === "kb", builtin, doc: ref.doc };
}

/** Starting text for a new page in a layout folder: the folder's template when it has one. */
export async function newLayoutPage(kbRoot: string, name: string, folder: string, title: string): Promise<string> {
  const rel = `${folder}/Templates/template.md`;
  const abs = path.join(kbRoot, layoutDir(name), rel);
  const src = existsSync(abs) ? abs : (await layoutSources(kbRoot, name)).get(rel);
  if (!src) return `# ${title}\n\n`;
  const text = await readFile(src, "utf8");
  return /^#\s+.+$/m.test(text) ? text.replace(/^#\s+.+$/m, `# ${title}`) : `# ${title}\n\n${text}`;
}

const headingOf = (text: string) => text.match(/^#\s+(.+)$/m)?.[1]?.trim();
function folderTitle(rel: string, text: string): string {
  const h = headingOf(text);
  if (h && !h.includes("{{")) return h;
  const dir = path.posix.dirname(rel);
  return dir === "." ? "Home" : path.posix.basename(dir).replace(/^\d+-/, "").replace(/-/g, " ");
}

/** Markdown pages people added to a layout folder (anything the layout does not ship), as a list. */
async function peoplesPages(absDir: string, relDir: string, layoutPaths: Set<string>): Promise<string> {
  if (!existsSync(absDir)) return "";
  const pages: { file: string; title: string }[] = [];
  for (const e of await readdir(absDir, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".md") || e.name === "README.md") continue;
    if (layoutPaths.has(relDir === "." ? e.name : `${relDir}/${e.name}`)) continue;
    const text = await readFile(path.join(absDir, e.name), "utf8");
    pages.push({ file: e.name, title: text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? e.name.replace(/\.md$/, "") });
  }
  if (!pages.length) return "";
  pages.sort((a, b) => a.file.localeCompare(b.file));
  return `\n## Pages in this folder\n\n${pages.map((p) => `- [${p.title.replace(/[[\]]/g, "")}](${encodeURI(p.file)})`).join("\n")}\n`;
}
