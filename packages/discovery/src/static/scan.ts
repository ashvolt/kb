import { readFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { joinRoute, type Fact, type ScanResult, type ServerRule } from "./facts.js";
import { EXT_LANG, parserFor } from "./ts-util.js";
import { extractJs } from "./extractors/javascript.js";
import { extractPython } from "./extractors/python.js";
import { extractJava } from "./extractors/java.js";
import { extractPrisma } from "./extractors/prisma.js";
import { apiContract } from "./contract.js";
import { linkCallGraph } from "./callgraph.js";
import { scanTemplate, withMessages } from "./extractors/angular-template.js";
import { ddlEntities } from "./extractors/sql.js";
import { handlerChecks } from "./extractors/validation.js";
import { emptyExtract, type FileCtx, type FileExtract } from "./extractors/types.js";

export interface ScanOptions {
  repo: string; // absolute
  include: string[];
  exclude: string[];
  onFile?: (file: string) => void;
}

const MAX_FILE_BYTES = 1_000_000;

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
    try {
      const parser = await parserFor(lang);
      const tree = parser.parse(source);
      const ctx: FileCtx = { file, lang, root: tree.rootNode, source, hints };
      const ex = lang === "python" ? extractPython(ctx) : lang === "java" ? extractJava(ctx) : extractJs(ctx);
      if (hasParseError(tree.rootNode)) ex.warnings.push(`${file}: parse errors (partial results)`);
      perFile.set(file, ex);
      tree.delete();
      parser.delete();
      byLanguage[lang] = (byLanguage[lang] ?? 0) + 1;
      parsed++;
    } catch (e) {
      warnings.push(`${file}: ${(e as Error).message}`);
    }
  }

  const facts: Fact[] = [];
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
  facts.push(...(await angularFacts(opts.repo, perFile, warnings)));
  // what each handler's code shows about its interface: parameters, body fields, status codes, access checks
  for (const f of facts) {
    if (f.kind !== "endpoint") continue;
    const src = sources.get(f.loc.file);
    if (src !== undefined) f.contract = apiContract(f, src);
  }
  // what each UI action, component and API handler really reaches, across files
  linkCallGraph(perFile, facts, (from, spec) => (from.endsWith(".py") ? undefined : resolveImport(from, spec, fileSet)));
  // checks the handler makes itself: `if (!email) return res.status(400).json({ error: "…" })`
  for (const f of facts) {
    if (f.kind !== "endpoint") continue;
    const at = f.reach?.chainLocs?.[0] ?? f.loc;
    const src = sources.get(at.file);
    if (src === undefined) continue;
    const rules = handlerChecks(src.split("\n").slice(at.line - 1, at.endLine).join("\n"));
    if (rules.length) f.validation = mergeRules(f.validation ?? [], rules);
  }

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
    const res = incoming.length ? incoming.flatMap((e) => inherited(e.from, seen).map((p) => joinRoute(p, e.prefix))) : [""];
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

/** web-tree-sitter changed hasError between a method and a getter across versions; accept both. */
function hasParseError(n: unknown): boolean {
  const v = (n as { hasError: unknown }).hasError;
  return typeof v === "function" ? Boolean(v.call(n)) : Boolean(v);
}
