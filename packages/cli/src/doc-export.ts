/**
 * kbx export book | doc | report: Word and PDF files from the KB's documents, on this machine. The diagrams are
 * drawn with Mermaid in a headless browser (the one kbx records with), and the PDF is printed by it; the Word
 * file is written by kbx. Nothing is sent anywhere. Files go to .kbx/exports (not the KB) unless --out says.
 */
import type { Command } from "commander";
import pc from "picocolors";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { KbStore, readManifest } from "@kbx/spec";
import { buildReport, isRun, localRecording, reportMarkdown } from "@kbx/docs";
import { buildExport, exportDocx, exportHtml, plain, type Drawn, type ExportDoc, type ExportSource } from "@kbx/export";
import { launch, type BrowserSetting } from "@kbx/discovery";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { recordConfig } from "./record-cmds.js";

const ok = (m: string) => console.log(`${pc.green("✓")} ${m}`);
const warn = (m: string) => console.log(`${pc.yellow("⚠")} ${m}`);
const note = (m: string) => console.log(`  ${pc.dim(m)}`);

type Format = "pdf" | "docx";
const formatsOf = (f: string): Format[] => {
  const xs = f.split(",").map((s) => s.trim().toLowerCase().replace(/^word$/, "docx"));
  const bad = xs.filter((x) => x !== "pdf" && x !== "docx" && x !== "both");
  if (bad.length) throw new Error(`--format: pdf, docx (Word) or both, not ${bad.join(", ")}`);
  return xs.includes("both") ? ["pdf", "docx"] : ([...new Set(xs)] as Format[]);
};

interface Page {
  setContent(html: string, o?: { waitUntil?: "load" }): Promise<void>;
  addScriptTag(o: { path: string }): Promise<unknown>;
  evaluate<R, A>(fn: (a: A) => R | Promise<R>, a: A): Promise<R>;
  locator(sel: string): { screenshot(o: { type: "png" }): Promise<Buffer> };
  pdf(o: Record<string, unknown>): Promise<Buffer>;
  close(): Promise<void>;
}
interface Browser {
  newPage(o?: { deviceScaleFactor?: number; viewport?: { width: number; height: number } }): Promise<Page>;
  close(): Promise<void>;
}

/** What the page code uses of the browser's DOM (the CLI is built without DOM types). */
interface SvgEl {
  viewBox: { baseVal: { width: number; height: number } | null };
  getBoundingClientRect(): { width: number; height: number };
  setAttribute(k: string, v: string): void;
  style: { maxWidth: string };
  outerHTML: string;
}
interface DomEl {
  innerHTML: string;
  querySelector(s: string): SvgEl | null;
  remove(): void;
}
interface Dom {
  getElementById(id: string): DomEl | null;
  querySelectorAll(s: string): { forEach(f: (x: DomEl) => void): void };
}

/** Mermaid's browser build, shipped with kbx. */
function mermaidScript(): string {
  return createRequire(import.meta.url).resolve("mermaid/dist/mermaid.min.js");
}

/**
 * PNG pictures of Mermaid diagrams (by their code), for Confluence. Pictures drawn before are read from
 * `cacheDir`; the browser starts only when one is new. A diagram that cannot be drawn is left out.
 */
export async function drawPictures(codes: string[], o: { cacheDir: string; browser?: BrowserSetting; repo: string; name: (code: string) => string; log?: (m: string) => void }): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const todo: string[] = [];
  for (const code of codes) {
    const f = path.join(o.cacheDir, o.name(code));
    if (existsSync(f)) out.set(code, await readFile(f));
    else todo.push(code);
  }
  if (!todo.length) return out;
  o.log?.(`drawing ${todo.length} diagram(s)`);
  const b = (await launch({ browser: typeof o.browser === "string" ? o.browser : undefined, headless: true }, o.log ?? (() => {}), o.repo)) as unknown as Browser;
  try {
    const drawn = await drawDiagrams(b, todo, true);
    await mkdir(o.cacheDir, { recursive: true });
    for (const [i, d] of drawn.entries()) {
      if (!d.png) continue;
      out.set(todo[i]!, d.png);
      await writeFile(path.join(o.cacheDir, o.name(todo[i]!)), d.png);
    }
    const failed = drawn.filter((d) => d.error);
    if (failed.length) warn(`${failed.length} of ${drawn.length} diagram(s) could not be drawn; their pages show the Mermaid code instead (${failed[0]!.error})`);
  } finally {
    await b.close();
  }
  return out;
}

/** Each diagram drawn: SVG (for the PDF) and, for Word, a PNG at twice the size. */
export async function drawDiagrams(browser: Browser, codes: string[], png: boolean): Promise<Drawn[]> {
  if (!codes.length) return [];
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 1000 } });
  try {
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:#fff"><div id="d" style="display:inline-block;padding:6px;background:#fff"></div></body></html>`);
    await page.addScriptTag({ path: mermaidScript() });
    await page.evaluate(() => {
      (globalThis as unknown as { mermaid: { initialize(o: object): void } }).mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "strict", fontFamily: "Segoe UI, Arial, sans-serif" });
    }, undefined);
    const out: Drawn[] = [];
    for (const [i, code] of codes.entries()) {
      const r = await page.evaluate(
        async ({ code, i }) => {
          const m = (globalThis as unknown as { mermaid: { render(id: string, c: string): Promise<{ svg: string }> } }).mermaid;
          const document = (globalThis as unknown as { document: Dom }).document;
          const d = document.getElementById("d")!;
          try {
            const { svg } = await m.render(`kbxd${i}`, code);
            d.innerHTML = svg;
            const s = d.querySelector("svg")!;
            // its own size, so the file can scale it
            const vb = s.viewBox.baseVal;
            const w = Math.ceil(vb && vb.width ? vb.width : s.getBoundingClientRect().width);
            const h = Math.ceil(vb && vb.height ? vb.height : s.getBoundingClientRect().height);
            s.setAttribute("width", String(w));
            s.setAttribute("height", String(h));
            s.style.maxWidth = "";
            return { svg: s.outerHTML, width: w, height: h };
          } catch (e) {
            d.innerHTML = "";
            document.querySelectorAll(`#dkbxd${i}, #kbxd${i}`).forEach((x) => x.remove());
            return { error: String((e as Error).message ?? e).split("\n")[0]!.slice(0, 160), width: 0, height: 0 };
          }
        },
        { code, i },
      );
      if (r.error || !png) {
        out.push(r);
        continue;
      }
      out.push({ ...r, png: await page.locator("#d svg").screenshot({ type: "png" }) });
    }
    return out;
  } finally {
    await page.close();
  }
}

export async function printPdf(browser: Browser, html: string, title: string): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    return await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#5b6573;font-family:Segoe UI,Arial,sans-serif">${esc(title)} · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
      margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
    });
  } finally {
    await page.close();
  }
}

/** The document in each format asked for, as bytes. */
export async function renderDocument(doc: ExportDoc, formats: Format[], o: { browser?: BrowserSetting; repo: string; log?: (m: string) => void; warn?: (m: string) => void }): Promise<Map<Format, Uint8Array>> {
  const b = (await launch({ browser: typeof o.browser === "string" ? o.browser : undefined, headless: true }, o.log ?? (() => {}), o.repo)) as unknown as Browser;
  try {
    const drawn = await drawDiagrams(b, doc.diagrams, formats.includes("docx"));
    const failed = drawn.filter((d) => d.error);
    if (failed.length) (o.warn ?? warn)(`${failed.length} of ${drawn.length} diagram(s) could not be drawn; their text is in the file instead (${failed[0]!.error})`);
    const out = new Map<Format, Uint8Array>();
    if (formats.includes("pdf")) out.set("pdf", new Uint8Array(await printPdf(b, exportHtml(doc, drawn), doc.title)));
    if (formats.includes("docx")) out.set("docx", exportDocx(doc, drawn));
    return out;
  } finally {
    await b.close();
  }
}

/** Writes the document in each format asked for; returns the files written. */
export async function writeDocument(doc: ExportDoc, formats: Format[], base: string, o: { browser?: BrowserSetting; repo: string; log?: (m: string) => void }): Promise<string[]> {
  const files = await renderDocument(doc, formats, o);
  await mkdir(path.dirname(base), { recursive: true });
  const out: string[] = [];
  for (const [f, bytes] of files) {
    await writeFile(`${base}.${f}`, bytes);
    out.push(`${base}.${f}`);
  }
  return out;
}

/** The studio's Download as PDF / Word: the same writer as kbx export, one file at a time. */
export function studioExporter(cfg: ResolvedConfig, log: (m: string) => void = () => {}) {
  return async (req: { title: string; subtitle?: string; sources: ExportSource[] }, format: Format): Promise<Uint8Array> => {
    const doc = buildExport(req.title, req.sources, req.subtitle);
    const files = await renderDocument(doc, [format], { browser: recordConfig(cfg).browser, repo: cfg.root, warn: log });
    return files.get(format)!;
  };
}

const today = () => new Date().toISOString().slice(0, 10);
const fileName = (s: string) => s.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "document";

async function outBase(cfg: ResolvedConfig, out: string | undefined, name: string): Promise<string> {
  if (!out) return path.join(cfg.workAbs, "exports", name);
  const abs = path.resolve(out);
  // a folder (existing, or written with a trailing slash), else the file name without its extension
  if ((existsSync(abs) && !path.extname(abs)) || /[\\/]$/.test(out)) return path.join(abs, name);
  return abs.replace(/\.(pdf|docx)$/i, "");
}

function done(files: string[], cfg: ResolvedConfig) {
  for (const f of files) ok(path.relative(process.cwd(), f) || f);
  if (files.some((f) => f.startsWith(cfg.workAbs))) note("in .kbx/exports: not in the KB, not committed; send the file to whoever needs it");
}

export function registerDocExportCommands(exp: Command) {
  exp
    .command("book")
    .description("the book and its capability pages as one Word or PDF file (run kbx book first; nothing is sent anywhere)")
    .option("-f, --format <format>", "pdf, docx (Word) or both", "both")
    .option("-o, --out <file>", "file or folder (default .kbx/exports/book-<date>)")
    .option("--no-capabilities", "the book only, without the capability pages")
    .action(async (o: { format: string; out?: string; capabilities: boolean }) => {
      const formats = formatsOf(o.format);
      const cfg = await loadConfig();
      const docs = path.join(cfg.kbAbs, "_docs");
      const book = path.join(docs, "book.md");
      if (!existsSync(book)) throw new Error("no book yet: run kbx book (it writes kb/_docs/book.md)");
      const sources: ExportSource[] = [{ rel: "book.md", md: await readFile(book, "utf8") }];
      if (o.capabilities) {
        const dir = path.join(docs, "capabilities");
        const caps = existsSync(dir) ? (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory() && existsSync(path.join(dir, d.name, "index.md"))) : [];
        const pages = await Promise.all(caps.map(async (d) => ({ rel: `capabilities/${d.name}/index.md`, md: await readFile(path.join(dir, d.name, "index.md"), "utf8") })));
        sources.push(...pages.sort((a, b) => titleOf(a.md).localeCompare(titleOf(b.md))));
      }
      const title = plain(titleOf(sources[0]!.md)) || "The book";
      const doc = buildExport(title, sources, `From the knowledge base, ${today()}${sources.length > 1 ? `: the book, then ${sources.length - 1} capability page${sources.length === 2 ? "" : "s"}` : ""}`);
      done(await writeDocument(doc, formats, await outBase(cfg, o.out, `book-${today()}`), { browser: recordConfig(cfg).browser, repo: cfg.root }), cfg);
    });

  exp
    .command("doc <files...>")
    .description("documents from kb/_docs as one Word or PDF file, in the order given (brd.md, capabilities/CAP-x/index.md, ...)")
    .option("-f, --format <format>", "pdf, docx (Word) or both", "both")
    .option("-o, --out <file>", "file or folder (default .kbx/exports/<first file>-<date>)")
    .option("-t, --title <title>", "the file's title (default: the first document's)")
    .action(async (files: string[], o: { format: string; out?: string; title?: string }) => {
      const formats = formatsOf(o.format);
      const cfg = await loadConfig();
      const docs = path.join(cfg.kbAbs, "_docs");
      const sources: ExportSource[] = [];
      for (const f of files) {
        const rel = path.relative(docs, path.resolve(docs, f.replace(/^kb[\\/]_docs[\\/]/, ""))).replace(/\\/g, "/");
        if (rel.startsWith("..") || !rel.endsWith(".md")) throw new Error(`${f}: name a Markdown file in kb/_docs`);
        const abs = path.join(docs, rel);
        if (!existsSync(abs)) throw new Error(`${f}: not found in kb/_docs (run kbx docs, or kbx book)`);
        sources.push({ rel, md: await readFile(abs, "utf8") });
      }
      const title = o.title ?? (plain(titleOf(sources[0]!.md)) || path.basename(files[0]!, ".md"));
      const doc = buildExport(title, sources, `From the knowledge base, ${today()}`);
      done(await writeDocument(doc, formats, await outBase(cfg, o.out, `${fileName(path.basename(files[0]!, ".md"))}-${today()}`), { browser: recordConfig(cfg).browser, repo: cfg.root }), cfg);
    });

  exp
    .command("report <flow>")
    .description("the workflow report of a recorded session, walk or test run as Word or PDF (masked values, as in the KB)")
    .option("-f, --format <format>", "pdf, docx (Word) or both", "both")
    .option("-o, --out <file>", "file or folder (default .kbx/exports/<flow>-<date>)")
    .option("--developer", "add every event with its element and API calls")
    .option("--real", "the real values from this machine's recording (the file then holds them: keep it here)")
    .action(async (id: string, o: { format: string; out?: string; developer?: boolean; real?: boolean }) => {
      const formats = formatsOf(o.format);
      const cfg = await loadConfig();
      const store = new KbStore(cfg.kbAbs);
      const { nodes } = await store.loadAll();
      const byId = new Map(nodes.map((n) => [n.fm.id, n]));
      const flow = byId.get(id) ?? nodes.find((n) => n.fm.type === "UserFlow" && n.fm.title.toLowerCase() === id.toLowerCase());
      if (!flow || !isRun(flow)) throw new Error(`${id}: not a recorded session, walk or test run in the KB (kbx status lists them; ids start with FLOW-)`);
      const local = o.real ? await localRecording(flow, recordConfig(cfg).dirAbs) : undefined;
      if (o.real && !local?.details) throw new Error(`${flow.fm.id}: its recording with real values is not on this machine (it is kept only where it was recorded)`);
      const r = buildReport(flow, byId, { local, values: o.real ? "real" : "masked" });
      const product = (await readManifest(store.root))?.product;
      const doc = buildExport(r.title, [{ rel: `reports/${flow.fm.id}.md`, md: reportMarkdown(r, { developer: o.developer }) }], `Workflow report${product ? ` of ${product}` : ""}, ${today()}`);
      if (o.real) warn("this file holds the real values entered in the app: keep it on this machine, do not commit or send it");
      done(await writeDocument(doc, formats, await outBase(cfg, o.out, `${fileName(flow.fm.id)}-${today()}${o.real ? "-real" : ""}`), { browser: recordConfig(cfg).browser, repo: cfg.root }), cfg);
    });
}

const titleOf = (md: string) => md.replace(/<!--[\s\S]*?-->/g, "").match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
