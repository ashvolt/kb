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
import type { KbNode, KbStore, Manifest } from "@kbx/spec";
import { Graph } from "./query.js";
import { listTemplates, renderTemplate, TEMPLATES_DIR, type GenerateReport } from "./render.js";
import { threadCsv, threadRows } from "./rtm.js";
import { buildOpenApi } from "./openapi.js";

const BUILTIN_LAYOUTS = fileURLToPath(new URL("../layouts/", import.meta.url));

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

export async function generateLayout(opts: { store: KbStore; manifest: Manifest; name: string; nodes?: KbNode[]; graph?: Graph }): Promise<GenerateReport> {
  const report: GenerateReport = { written: [], unchanged: [], warnings: [] };
  const kbRoot = opts.store.root;
  const builtin = path.join(BUILTIN_LAYOUTS, opts.name);
  const override = path.join(kbRoot, TEMPLATES_DIR, "layouts", opts.name);
  // file -> source (a KB override wins over the built-in file with the same path)
  const sources = new Map<string, string>();
  for (const dir of [builtin, override]) {
    if (!existsSync(dir)) continue;
    for (const rel of await fg("**/*", { cwd: dir, onlyFiles: true, dot: false })) sources.set(rel, path.join(dir, rel));
  }
  if (!sources.size) {
    report.warnings.push(`no layout named "${opts.name}" (built-in or kb/${TEMPLATES_DIR}/layouts/${opts.name}/)`);
    return report;
  }
  let nodes = opts.nodes;
  if (!nodes) {
    const loaded = await opts.store.loadAll();
    nodes = loaded.nodes;
  }
  const graph = opts.graph ?? new Graph(nodes);
  const templates = new Map((await listTemplates(kbRoot)).map((t) => [t.name, t]));
  const outDir = layoutDir(opts.name);

  const write = async (rel: string, text: string) => {
    const abs = opts.store.abs(rel);
    const cur = existsSync(abs) ? await readFile(abs, "utf8") : undefined;
    if (cur !== undefined && stripDates(cur) === stripDates(text)) return void report.unchanged.push(rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, text, "utf8");
    report.written.push(rel);
  };

  const layoutPaths = new Set(sources.keys());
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
    let text = await readFile(src, "utf8");
    let templateName = `layouts/${opts.name}/${rel}`;
    const doc = DOCUMENT_ONLY.exec(text)?.[1];
    if (doc) {
      const t = templates.get(doc);
      if (!t) {
        report.warnings.push(`${templateName}: no template named "${doc}"`);
        continue;
      }
      text = await readFile(t.file, "utf8");
      templateName = doc;
      if (doc === "traceability") await write(`${path.posix.dirname(out)}/traceability.csv`, threadCsv(threadRows(graph)));
    }
    // data files a page asks for: <!-- kbx:write openapi.json --> / <!-- kbx:write traceability.csv -->
    for (const m of text.matchAll(/<!--\s*kbx:write\s+(openapi\.json|traceability\.csv)\s*-->/g)) {
      const dir = path.posix.dirname(out);
      if (m[1] === "openapi.json") await write(`${dir}/openapi.json`, JSON.stringify(buildOpenApi(nodes, opts.manifest).doc, null, 2) + "\n");
      else await write(`${dir}/traceability.csv`, threadCsv(threadRows(graph)));
    }
    const r = renderTemplate(text, { nodes, graph, manifest: opts.manifest, outPath: out, templateName });
    report.warnings.push(...r.warnings);
    const header = `<!-- Generated by kbx (layout "${opts.name}"${doc ? `, document "${doc}"` : ""}). Rebuilt on every \`kbx docs\`: change the KB, or override this page in kb/${TEMPLATES_DIR}/${doc ? `${doc}.md` : `layouts/${opts.name}/${rel}`}. Pages you add to this folder are kept. -->\n`;
    const body = r.markdown.replace(/^<!--[^\n]*-->\n/, "");
    await write(out, header + body + (await peoplesPages(opts.store.abs(path.posix.dirname(out)), path.posix.dirname(rel), layoutPaths)));
  }
  return report;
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
