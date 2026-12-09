import { readFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { joinRoute, type Fact, type ScanResult, type ServerRule } from "./facts.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { EXT_LANG } from "./ts-util.js";
import { debugLog, debugOn } from "../debug.js";
import { extractFile, type FileJob, type FileResult } from "./scan-worker.js";
import { extractPrisma } from "./extractors/prisma.js";
import { apiContract } from "./contract.js";
import { linkCallGraph } from "./callgraph.js";
import { scanTemplate, withMessages } from "./extractors/angular-template.js";
import { ddlEntities } from "./extractors/sql.js";
import { handlerChecks } from "./extractors/validation.js";
import { emptyExtract, type FileExtract } from "./extractors/types.js";

export interface ScanOptions {
  repo: string; // absolute
  include: string[];
  exclude: string[];
  onFile?: (file: string) => void;
  /** The step after the files are read (linking routes, templates, the call graph), for progress. */
  onPhase?: (phase: string) => void;
}

const MAX_FILE_BYTES = 1_000_000;
/** Longest a single file may take (parse + extract) before it is skipped with a warning. */
const FILE_TIMEOUT_MS = Number(process.env.KBX_FILE_TIMEOUT_MS) || 30_000;

export async function scanRepo(opts: ScanOptions): Promise<ScanResult> {
  const t0 = Date.now();
  const files = (
    await fg([...opts.include, "**/*.prisma", "**/*.sql"], { cwd: opts.repo, ignore: opts.exclude, dot: false, onlyFiles: true })
  ).sort();
  const hints = await detectHints(opts.repo, opts.exclude);
  const fileSet = new Set(files);
  const perFile = new Map<string, FileExtract>();
  const warnings: string[] = [];
  const byLanguage: Record<string, number> = {};
  let parsed = 0;
  const sources = new Map<string, string>();
  // each code file is read in a worker thread, so one file that never finishes cannot stop the scan
  const reader = new FileReader();

  try {
  for (const file of files) {
    opts.onFile?.(file);
    const source = await readFile(path.join(opts.repo, file), "utf8").catch(() => undefined);
    if (source === undefined || source.length > MAX_FILE_BYTES) {
      warnings.push(`${file}: skipped (unreadable or > ${MAX_FILE_BYTES} bytes)`);
      continue;
    }
    sources.set(file, source);
    if (file.endsWith(".prisma")) {
      const ex = emptyExtract();
      ex.facts.push(...extractPrisma(file, source));
      perFile.set(file, ex);
      byLanguage.prisma = (byLanguage.prisma ?? 0) + 1;
      parsed++;
      continue;
    }
    if (file.endsWith(".sql")) {
      const ex = emptyExtract();
      ex.facts.push(...ddlEntities(file, source));
      perFile.set(file, ex);
      byLanguage.sql = (byLanguage.sql ?? 0) + 1;
      parsed++;
      continue;
    }
    const lang = EXT_LANG[path.extname(file)];
    if (!lang) continue;
    const r = await reader.read({ file, lang, source, hints });
    if ("timeout" in r) {
      warnings.push(`${file}: skipped (still not read after ${FILE_TIMEOUT_MS / 1000} s); if it is generated or bundled code, add it to discovery.options.static.exclude`);
      continue;
    }
    if ("error" in r) {
      warnings.push(`${file}: ${r.error}`);
      continue;
    }
    if (r.ms > 5000) r.ex.warnings.push(`${file}: slow to read (${Math.round(r.ms / 1000)} s); if it is generated or bundled code, add it to discovery.options.static.exclude`);
    if (r.ms > 500) debugLog(`${file}: ${r.ms} ms`);
    perFile.set(file, r.ex);
    byLanguage[lang] = (byLanguage[lang] ?? 0) + 1;
    parsed++;
  }
  } finally {
    reader.close();
  }

  debugLog(`read ${files.length} files in ${Date.now() - t0} ms`);
  // with KBX_DEBUG set, each step is logged when it starts, and how long it took when it ends
  const debug = debugOn();
  let tPhase = Date.now();
  let current = "";
  const phase = (name: string) => {
    if (current) debugLog(`${current}: done in ${Date.now() - tPhase} ms`);
    if (name) debugLog(`${name}: started`, true);
    current = name;
    tPhase = Date.now();
    if (name) opts.onPhase?.(name);
  };
  const facts: Fact[] = [];
  phase("linking routers and mounts");
  for (const ex of perFile.values()) {
    facts.push(...ex.facts);
    warnings.push(...ex.warnings);
  }
  facts.push(...resolveMountedEndpoints(perFile, fileSet));
  // NestJS: @Body() dto: CreateOrderDto → the DTO's class-validator rules
  const schemaFor = schemaLookup(perFile, fileSet);
  for (const f of facts) {
    if (f.kind !== "endpoint" || !f.dtoRefs) continue;
    const rules = f.dtoRefs.flatMap((r) => schemaFor(f.loc.file, r.name).map((x) => ({ ...x, field: r.prefix ? `${r.prefix}.${x.field}` : x.field, in: r.in })));
    if (rules.length) f.validation = mergeRules(f.validation ?? [], rules);
    delete f.dtoRefs;
  }
  phase("reading Angular templates");
  facts.push(...(await angularFacts(opts.repo, perFile, warnings)));
  phase("reading API handlers");
  // what each handler's code shows about its interface: parameters, body fields, status codes, access checks
  for (const f of facts) {
    if (f.kind !== "endpoint") continue;
    const src = sources.get(f.loc.file);
    if (src !== undefined) f.contract = apiContract(f, src);
  }
  // what each UI action, component and API handler really reaches, across files
  phase("following calls across files");
  linkCallGraph(perFile, facts, (from, spec) => (from.endsWith(".py") ? undefined : resolveImport(from, spec, fileSet)));
  phase("reading checks in handlers");
  // checks the handler makes itself: `if (!email) return res.status(400).json({ error: "…" })`
  const fileLines = new Map<string, string[]>();
  const checksAt = new Map<string, ReturnType<typeof handlerChecks>>();
  for (const f of facts) {
    if (f.kind !== "endpoint") continue;
    const at = f.reach?.chainLocs?.[0] ?? f.loc;
    const src = sources.get(at.file);
    if (src === undefined) continue;
    // the handler only (at most 400 lines and 40 000 characters, for minified code), not the rest of the file
    const end = Math.min(at.endLine ?? at.line + 400, at.line + 400);
    const key = `${at.file}#${at.line}-${end}`;
    let rules = checksAt.get(key);
    if (!rules) {
      let lines = fileLines.get(at.file);
      if (!lines) fileLines.set(at.file, (lines = src.split("\n")));
      const t = Date.now();
      rules = handlerChecks(lines.slice(at.line - 1, end).join("\n").slice(0, 40_000));
      if (debug && Date.now() - t > 500) debugLog(`checks in ${key}: ${Date.now() - t} ms`);
      checksAt.set(key, rules);
    }
    if (rules.length) f.validation = mergeRules(f.validation ?? [], rules.map((r) => ({ ...r })));
  }

  phase("");
  return {
    version: 1,
    scannedAt: new Date().toISOString(),
    repo: opts.repo,
    projectName: await projectName(opts.repo),
    stats: { files: files.length, parsed, byLanguage, ms: Date.now() - t0 },
    facts: dedupe(facts),
    warnings,
  };
}

/**
 * Express-style routers: `app.use('/api/orders', ordersRouter)` in one file,
 * `router.get('/:id', ...)` in another. Follows imports to give each route its full path.
 * Handles nested mounting and a router file mounted at several prefixes.
 */
/**
 * A validation schema or DTO class by name: declared in the file, imported from another,
 * or (barrel re-exports) the one class of that name anywhere in the repo.
 */
function schemaLookup(perFile: Map<string, FileExtract>, fileSet: Set<string>) {
  return (file: string, name: string): ServerRule[] => {
    const ex = perFile.get(file);
    const own = ex?.schemas.get(name);
    if (own) return own;
    const spec = ex?.imports.get(name);
    const target = spec && !file.endsWith(".py") ? resolveImport(file, spec, fileSet) : undefined;
    const hit = target && perFile.get(target)?.schemas.get(name);
    if (hit) return hit;
    if (!spec) return [];
    const all = [...perFile.values()].map((e) => e.schemas.get(name)).filter((x): x is ServerRule[] => !!x);
    return all.length === 1 ? all[0]! : [];
  };
}

function resolveMountedEndpoints(perFile: Map<string, FileExtract>, fileSet: Set<string>): Fact[] {
  type Edge = { from: string; to: string; prefix: string; ident: string };
  const edges: Edge[] = [];
  for (const [file, ex] of perFile) {
    for (const m of ex.mounts) {
      const spec = ex.imports.get(m.ident);
      const to = spec ? (file.endsWith(".py") ? resolvePyImport(file, spec, fileSet) : resolveImport(file, spec, fileSet)) : file;
      if (to) edges.push({ from: file, to, prefix: m.prefix, ident: m.ident });
    }
  }

  const memo = new Map<string, string[]>();
  const inherited = (file: string, seen = new Set<string>()): string[] => {
    const hit = memo.get(file);
    if (hit) return hit;
    if (seen.has(file)) return [""];
    seen.add(file);
    const incoming = edges.filter((e) => e.to === file && e.from !== file);
    // the same router registered more than once would multiply its prefixes level by level: keep each once
    const res = incoming.length ? [...new Set(incoming.flatMap((e) => inherited(e.from, seen).map((p) => joinRoute(p, e.prefix))))].slice(0, 50) : [""];
    memo.set(file, res);
    return res;
  };

  const schemaFor = schemaLookup(perFile, fileSet);

  const out: Fact[] = [];
  for (const [file, ex] of perFile) {
    const base = inherited(file);
    for (const ep of ex.rawEndpoints) {
      const local = edges.filter((e) => e.from === file && e.to === file && e.ident === ep.obj).map((e) => e.prefix);
      const prefixes = local.length ? base.flatMap((b) => local.map((l) => joinRoute(b, l))) : base;
      const validation = mergeRules(ep.validation ?? [], (ep.schemaRefs ?? []).flatMap((r) => schemaFor(file, r).map((x) => (ep.schemaIn?.[r] ? { ...x, in: ep.schemaIn[r] } : x))));
      for (const p of prefixes)
        out.push({
          kind: "endpoint",
          method: ep.method,
          path: joinRoute(p, ep.path),
          handler: ep.handler,
          framework: ep.framework,
          loc: ep.loc,
          ...(ep.start?.length ? { start: ep.start } : {}),
          ...(validation.length ? { validation } : {}),
        });
    }
  }
  return out;
}

/**
 * Angular components: the class (selector, inputs, outputs, form rules) was read from the .ts file; the
 * template (templateUrl or inline) gives the child components it renders and the user actions on it.
 */
async function angularFacts(repo: string, perFile: Map<string, FileExtract>, warnings: string[]): Promise<Fact[]> {
  const comps = [...perFile.entries()].flatMap(([file, ex]) => ex.ngComponents.map((c) => ({ file, c })));
  if (!comps.length) return [];
  const bySelector = new Map<string, string>();
  for (const { c } of comps) for (const sel of (c.selector ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z][\w-]*$/.test(s))) bySelector.set(sel, c.name);
  const out: Fact[] = [];
  for (const { file, c } of comps) {
    let tplFile = file;
    let text = c.template;
    let base = c.templateLine ?? 1;
    if (c.templateUrl) {
      tplFile = path.posix.normalize(path.posix.join(path.posix.dirname(file), c.templateUrl));
      text = await readFile(path.join(repo, tplFile), "utf8").catch(() => undefined);
      base = 1;
      if (text === undefined) warnings.push(`${file}: template ${c.templateUrl} not found`);
    }
    const scan = text !== undefined ? scanTemplate(text, base) : { tags: [], actions: [], messages: [] };
    const renders = [...new Set(scan.tags.map((t) => bySelector.get(t)).filter((n): n is string => !!n && n !== c.name))].sort();
    out.push({
      kind: "component",
      name: c.name,
      renders,
      isPage: /(Page|Screen|View)(Component)?$/.test(c.name) || /(^|\/)(pages?|views?|screens?)\//.test(file),
      loc: c.loc,
      framework: "angular",
      ...(c.selector ? { selector: c.selector } : {}),
      ...(c.inputs.length ? { inputs: c.inputs } : {}),
      ...(c.outputs.length ? { outputs: c.outputs } : {}),
      ...(c.templateUrl ? { template: tplFile } : {}),
      ...(c.styles.length ? { styles: c.styles.map((s) => (s === "inline" ? s : path.posix.normalize(path.posix.join(path.posix.dirname(file), s)))) } : {}),
    });
    for (const a of scan.actions) {
      const classRules = a.form ? (c.forms[a.form] ?? []) : [];
      const fields = new Set([...classRules, ...a.rules].map((r) => r.field));
      const msgs = a.form !== undefined ? scan.messages.filter((m) => !fields.size || fields.has(m.control.split(".").pop()!)) : [];
      const validations = a.form !== undefined ? withMessages([...classRules, ...a.rules], msgs) : [];
      out.push({
        kind: "interaction",
        component: c.name,
        codeFile: file,
        element: { tag: a.tag, ...(a.label ? { label: a.label } : {}), ...(a.control ? { control: a.control } : {}) },
        event: a.event,
        ...(a.handler ? { handler: a.handler } : {}),
        start: a.start,
        framework: "angular",
        loc: { file: tplFile, line: a.line, endLine: a.line },
        ...(a.form !== undefined ? { form: a.form } : {}),
        ...(validations.length ? { validations } : {}),
        ...(a.reactions.length ? { reactions: a.reactions } : {}),
      });
    }
  }
  return out;
}

function resolveImport(from: string, spec: string, files: Set<string>): string | undefined {
  if (!spec.startsWith(".")) return undefined;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)).replace(/\.(js|mjs|cjs)$/, "");
  const cands = [base, ...[".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].flatMap((e) => [base + e, `${base}/index${e}`])];
  return cands.find((c) => files.has(c));
}

/**
 * Python: `app.api.routes.users` / `.users.router` -> the module file. The last segment may be a
 * name inside the module (`from .users import router`), so shorter paths are tried too. Absolute
 * modules may live under a source root (src/), so they match by path suffix when that is unique.
 */
function resolvePyImport(from: string, spec: string, files: Set<string>): string | undefined {
  const dots = spec.match(/^\.*/)![0].length;
  const parts = spec.slice(dots).split(".").filter(Boolean);
  let base = "";
  if (dots) {
    const dir = path.posix.dirname(from).split("/");
    base = dir.slice(0, dir.length - (dots - 1)).filter((d) => d && d !== ".").join("/");
  }
  for (let n = parts.length; n >= 1; n--) {
    const mod = [base, ...parts.slice(0, n)].filter(Boolean).join("/");
    for (const c of [`${mod}.py`, `${mod}/__init__.py`]) {
      if (files.has(c)) return c;
      if (!dots) {
        const hits = [...files].filter((x) => x.endsWith(`/${c}`));
        if (hits.length === 1) return hits[0];
      }
    }
  }
  return undefined;
}

async function projectName(repo: string): Promise<string> {
  const read = (f: string) => readFile(path.join(repo, f), "utf8").catch(() => "");
  const pkg = (await read("package.json")).match(/"name"\s*:\s*"([^"]+)"/)?.[1];
  const py = (await read("pyproject.toml")).match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  const pom = (await read("pom.xml")).match(/<artifactId>([^<]+)<\/artifactId>/)?.[1];
  return (pkg ?? py ?? pom ?? path.basename(repo)).replace(/^@[^/]+\//, "");
}

async function detectHints(repo: string, exclude: string[]) {
  const pkgs = await fg("**/package.json", { cwd: repo, ignore: exclude, deep: 4 });
  let nextjs = false;
  for (const p of pkgs) {
    const txt = await readFile(path.join(repo, p), "utf8").catch(() => "");
    if (/"next"\s*:/.test(txt)) nextjs = true;
  }
  return { nextjs };
}

/** Rules from several places (middleware, schema, handler), one per field and rule. */
function mergeRules(a: ServerRule[], b: ServerRule[]): ServerRule[] {
  const out = [...a];
  for (const r of b) {
    const hit = out.find((x) => x.field === r.field && x.rule === r.rule);
    if (!hit) out.push(r);
    else if (!hit.message && r.message) Object.assign(hit, { message: r.message, ...(r.status ? { status: r.status } : {}) });
  }
  return out;
}

function dedupe(facts: Fact[]): Fact[] {
  const seen = new Set<string>();
  return facts.filter((f) => {
    // several actions can share a template line: `<button (click)="a()">A</button><button (click)="b()">B</button>`
    const act = f.kind === "interaction" ? [f.event, f.handler ?? "", f.element.tag, f.element.label ?? ""] : [];
    const key = JSON.stringify([f.kind, "method" in f ? f.method : "", "path" in f ? f.path : "", "name" in f ? f.name : "", f.loc.file, f.loc.line, ...act]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type ReadResult = { ex: FileExtract; ms: number } | { error: string } | { timeout: true };

/**
 * Reads code files in a worker thread with a watchdog: a file that takes longer than FILE_TIMEOUT_MS
 * (a parser stuck recovering from errors, an extractor on pathological input) is given up on, the
 * worker is stopped, and the next file gets a fresh one. Falls back to reading in this thread when a
 * worker cannot be started (e.g. running from the TypeScript sources).
 */
class FileReader {
  private worker?: Worker;
  private inThread = false;
  private nextId = 1;
  private pending?: { id: number; done: (r: ReadResult) => void };

  async read(job: Omit<FileJob, "id">): Promise<ReadResult> {
    if (!this.worker && !this.inThread) this.start();
    const worker = this.worker;
    if (!worker) {
      try {
        return await extractFile(job);
      } catch (e) {
        return { error: (e as Error).message };
      }
    }
    const id = this.nextId++;
    return new Promise<ReadResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending = undefined;
        this.stop();
        resolve({ timeout: true });
      }, FILE_TIMEOUT_MS);
      this.pending = {
        id,
        done: (r) => {
          clearTimeout(timer);
          this.pending = undefined;
          resolve(r);
        },
      };
      worker.postMessage({ id, ...job } satisfies FileJob);
    });
  }

  close(): void {
    this.stop();
  }

  private start(): void {
    const url = new URL("./scan-worker.js", import.meta.url);
    if (process.env.KBX_NO_WORKER || !existsSync(fileURLToPath(url))) {
      this.inThread = true;
      return;
    }
    let w: Worker;
    try {
      w = new Worker(url);
    } catch {
      this.inThread = true;
      return;
    }
    w.unref();
    w.on("message", (m: FileResult) => {
      if (this.pending?.id !== m.id) return;
      this.pending.done("error" in m ? { error: m.error } : { ex: m.ex, ms: m.ms });
    });
    const lost = (why: string) => {
      if (this.worker !== w) return;
      this.worker = undefined;
      this.pending?.done({ error: why });
    };
    w.on("error", (e) => lost(`reading failed (${e.message})`));
    w.on("exit", (code) => lost(`reading stopped (worker exit ${code})`));
    this.worker = w;
  }

  private stop(): void {
    const w = this.worker;
    this.worker = undefined;
    if (w) void w.terminate();
  }
}
