/**
 * The technical debt report: what makes the code harder to change, found without a model and without
 * the network (unless asked): packages nobody imports, one package at several versions, packages and
 * frameworks that are no longer supported, very large files, files that import each other in a
 * circle, copied blocks of code, TODO and FIXME notes, workflows without a test, and endpoints that
 * nothing calls.
 *
 * Each finding is ranked on the report's own scale and by what fixing it costs: its effort (small,
 * medium, large) and how often its files changed in the last 12 months (git), so the debt in code
 * people touch every week comes before the debt in code nobody opens.
 *
 *   critical  a framework or runtime that gets no more fixes, used by the app
 *   high      a deprecated package; a very large or circular part that changes often
 *   medium    large files, circular imports, copied blocks, changing workflows without tests, several versions
 *   low       unused packages, notes, endpoints nothing calls, reading workflows without tests
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import fg from "fast-glob";
import type { KbNode } from "@kbx/spec";
import { findingId, rankOf, LEVELS, type Decision, type FindingStatus, type Level } from "./decisions.js";

const run = promisify(execFile);

export type DebtKind = "unsupported" | "deprecated" | "outdated" | "unused-package" | "versions" | "large-file" | "circular" | "copied" | "notes" | "untested" | "unused-endpoint";
export type Effort = "small" | "medium" | "large";

export interface DebtFinding {
  id: string;
  kind: DebtKind;
  level: Level;
  measured: Level;
  title: string;
  /** Files (repo-relative, with :line where it helps), packages or KB ids it is about. */
  where: string[];
  effort: Effort;
  /** Commits that touched its files in the last 12 months (undefined: not a git repository). */
  changes?: number;
  why: string;
  fix: string;
  /** KB pages it concerns (features, endpoints, modules). */
  kb?: string[];
  status: FindingStatus;
  note?: string;
  seen: boolean;
  /** Found by asking the npm registry (--online). */
  online?: true;
}

export interface DebtReport {
  kbxDebt: 1;
  generatedAt: string;
  files: number;
  lines: number;
  packages: number;
  /** Whether the package registry was asked (--online), now or in a run whose answers are kept. */
  online: boolean;
  /** When the registry was last asked. */
  onlineAt?: string;
  git: boolean;
  findings: DebtFinding[];
  counts: Record<Level, number>;
  /** What was not checked, and why. */
  notes: string[];
}

export interface DebtOptions {
  repo: string;
  nodes: KbNode[];
  /** Globs left out (the scan's own and discovery.options.static.exclude). */
  exclude?: string[];
  decisions?: Record<string, Decision>;
  previous?: DebtReport;
  /** Commits per repo-relative file in the last 12 months; default: from git. */
  churn?: Map<string, number>;
  /** Ask the npm registry about outdated and deprecated packages (public names only). */
  online?: boolean;
  /** Without online: the last report that asked the registry; its answers are kept. */
  keepOnline?: DebtReport;
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** Lines from which a file is large (default 1000; twice that is very large). */
  largeLines?: number;
  /** Lines a copied block has at least (default 12). */
  copyLines?: number;
  now?: Date;
}

const SOURCE = "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,py,java,kt,cs,go,rb,php,scala,swift}";
const BASE_EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/out/**", "**/.next/**", "**/.nuxt/**", "**/target/**", "**/.venv/**", "**/venv/**", "**/__pycache__/**", "**/coverage/**", "**/vendor/**", "**/*.min.js", "**/*.d.ts", "**/*.generated.*", "**/generated/**", "**/.git/**"];
const TEST_FILE = /(^|\/)(test|tests|__tests__|e2e|spec)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]*\.py$|_test\.(py|go)$/;
const MAX_FILES = 8000;
const MAX_BYTES = 400_000;

/**
 * Frameworks and packages that no longer get fixes, by name and the versions concerned. Kept small
 * and certain: each is announced by its maintainers. "critical" ones are frameworks an app is built on.
 */
export const UNSUPPORTED: { name: string; major?: (m: number) => boolean; level: Level; why: string; fix: string }[] = [
  { name: "angular", major: (m) => m === 1, level: "critical", why: "AngularJS (1.x) reached its end of life in January 2022: no more fixes, also not for security", fix: "move to Angular or another supported framework, screen by screen" },
  { name: "vue", major: (m) => m === 2, level: "critical", why: "Vue 2 reached its end of life on 31 December 2023", fix: "upgrade to Vue 3 (the migration build helps)" },
  { name: "request", level: "high", why: "request is deprecated since 2020", fix: "use fetch (built into Node 18+), undici or axios" },
  { name: "node-sass", level: "high", why: "node-sass (LibSass) is deprecated", fix: "use sass (Dart Sass)" },
  { name: "tslint", level: "high", why: "TSLint is deprecated since 2019", fix: "use ESLint with typescript-eslint" },
  { name: "babel-eslint", level: "medium", why: "babel-eslint is deprecated", fix: "use @babel/eslint-parser" },
  { name: "protractor", level: "high", why: "Protractor reached its end of life in 2023", fix: "move the end-to-end tests to Playwright or Cypress" },
  { name: "moment", level: "low", why: "Moment.js is in maintenance mode: no new features, its authors advise other libraries", fix: "use date-fns, Day.js, Luxon or Intl for new code" },
];

const LEVEL_UP = (l: Level): Level => LEVELS[Math.max(1, rankOf(l) - 1)]!; // never to critical
const LEVEL_DOWN = (l: Level): Level => LEVELS[Math.min(LEVELS.length - 1, rankOf(l) + 1)]!;
/** Files changed this often in a year are "changing often". */
const OFTEN = 12;

interface Draft extends Omit<DebtFinding, "id" | "level" | "status" | "seen" | "note" | "changes"> {
  key: string;
  files: string[];
}

const posix = (p: string) => p.split(path.sep).join("/");

/** Commits per file (repo-relative) in the last 12 months, or undefined outside git. */
export async function gitChurn(repo: string): Promise<Map<string, number> | undefined> {
  try {
    const top = (await run("git", ["-C", repo, "rev-parse", "--show-toplevel"], { timeout: 10_000 })).stdout.trim();
    const { stdout } = await run("git", ["-C", repo, "log", "--since=12.months", "--name-only", "--format=", "--no-renames", "--", "."], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    const prefix = posix(path.relative(top, repo));
    const out = new Map<string, number>();
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue;
      const rel = prefix && line.startsWith(prefix + "/") ? line.slice(prefix.length + 1) : prefix ? undefined : line;
      if (rel) out.set(rel, (out.get(rel) ?? 0) + 1);
    }
    return out;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- imports between files

const JS = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/;
// `import type` is left out: it is gone when the code runs, so it makes no circle
const JS_IMPORT = /(?:^|[\s;])(?:import|export)\s(?!type\s)[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[\s;(=,])import\s*['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)|\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\.resolve\(\s*['"`]([^'"`$]+)/g;
const PY_IMPORT = /^\s*from\s+(\.+[\w.]*)\s+import\s+([\w*, ]+)|^\s*import\s+([\w.]+)/gm;

/** What a file imports, as written ("./a", "react", "lodash/get"). */
export function importsOf(file: string, text: string): string[] {
  const out: string[] = [];
  if (JS.test(file)) for (const m of text.matchAll(JS_IMPORT)) out.push((m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])!);
  else if (file.endsWith(".py")) for (const m of text.matchAll(PY_IMPORT)) out.push(m[1] ? `${m[1]}${m[1].endsWith(".") ? "" : "."}${m[2]!.split(",")[0]!.trim()}` : m[3]!);
  return out;
}

const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte"];

/** The repo file a relative import names, if it is one of `files`. */
export function resolveImport(from: string, spec: string, files: Set<string>): string | undefined {
  if (from.endsWith(".py")) {
    if (!spec.startsWith(".")) return undefined;
    const dots = spec.match(/^\.+/)![0].length;
    let dir = path.posix.dirname(from);
    for (let i = 1; i < dots; i++) dir = path.posix.dirname(dir);
    const parts = spec.slice(dots).split(".").filter(Boolean);
    for (let n = parts.length; n >= 0; n--) {
      const base = path.posix.join(dir, ...parts.slice(0, n));
      for (const c of [`${base}.py`, `${base}/__init__.py`]) if (files.has(c)) return c;
    }
    return undefined;
  }
  if (!spec.startsWith(".")) return undefined;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec.split("?")[0]!));
  const stems = [base, base.replace(/\.(m?js|cjs|jsx)$/, "")];
  for (const s of stems) for (const e of EXTS) if (files.has(s + e)) return s + e;
  for (const e of EXTS.slice(1)) if (files.has(`${base}/index${e}`)) return `${base}/index${e}`;
  return undefined;
}

/** Groups of files that import each other in a circle (strongly connected, two or more files). */
export function cycles(graph: Map<string, Set<string>>): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const on = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  // iterative Tarjan: big repos would overflow the call stack
  for (const start of graph.keys()) {
    if (idx.has(start)) continue;
    const work: { v: string; it: Iterator<string> }[] = [];
    const open = (v: string) => {
      idx.set(v, index);
      low.set(v, index++);
      stack.push(v);
      on.add(v);
      work.push({ v, it: (graph.get(v) ?? new Set()).values() });
    };
    open(start);
    while (work.length) {
      const top = work[work.length - 1]!;
      const n = top.it.next();
      if (!n.done) {
        const w = n.value;
        if (!idx.has(w)) open(w);
        else if (on.has(w)) low.set(top.v, Math.min(low.get(top.v)!, idx.get(w)!));
        continue;
      }
      work.pop();
      if (work.length) low.set(work[work.length - 1]!.v, Math.min(low.get(work[work.length - 1]!.v)!, low.get(top.v)!));
      if (low.get(top.v) === idx.get(top.v)) {
        const comp: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          on.delete(w);
          comp.push(w);
        } while (w !== top.v);
        if (comp.length >= 2) out.push(comp.sort());
      }
    }
  }
  return out.sort((a, b) => b.length - a.length || a[0]!.localeCompare(b[0]!));
}

// ---------------------------------------------------------------- copied code

const TRIVIAL = /^([{}()[\];,]*|\/\/.*|#.*|\/?\*.*|import\s.*|from\s.*|export\s*\{.*|<\/?\w+>|return;?|else\s*\{?|\}\s*else\s*\{?|break;?|end|pass)$/;

/** Blocks of at least `min` lines that appear in more than one place (whitespace and comments ignored). */
export function copiedBlocks(texts: Map<string, string>, min = 12): { a: string; aFrom: number; b: string; bFrom: number; lines: number }[] {
  // each distinct line becomes a number, so a window is a short key
  const ids = new Map<string, number>();
  const lines = new Map<string, { n: number; s: number }[]>();
  for (const [file, text] of texts) {
    const list: { n: number; s: number }[] = [];
    text.split(/\r?\n/).forEach((raw, i) => {
      const s = raw.trim().replace(/\s+/g, " ");
      if (s.length < 4 || TRIVIAL.test(s)) return;
      let id = ids.get(s);
      if (id === undefined) ids.set(s, (id = ids.size));
      list.push({ n: i + 1, s: id });
    });
    lines.set(file, list);
  }
  const seen = new Map<string, { file: string; at: number }>();
  const pairs = new Map<string, { a: string; ai: number; b: string; bi: number; last: number; run: number }[]>();
  const out: { a: string; aFrom: number; b: string; bFrom: number; lines: number }[] = [];
  for (const [file, list] of lines) {
    for (let i = 0; i + min <= list.length; i++) {
      const win = list.slice(i, i + min).map((x) => x.s);
      // the same line over and over (a table of constants) is not a copy of anything
      if (new Set(win).size < min / 2) continue;
      const key = win.join(",");
      const first = seen.get(key);
      if (!first) {
        seen.set(key, { file, at: i });
        continue;
      }
      if (first.file === file && i - first.at < min) continue;
      // extend a run of matching windows into one block
      const k = `${first.file}\n${file}`;
      const runs = pairs.get(k) ?? pairs.set(k, []).get(k)!;
      const r = runs.find((x) => x.last === i - 1 && x.ai + (i - x.bi) === first.at);
      if (r) (r.last = i), r.run++;
      else runs.push({ a: first.file, ai: first.at, b: file, bi: i, last: i, run: 1 });
    }
  }
  for (const runs of pairs.values())
    for (const r of runs) {
      const al = lines.get(r.a)!;
      const bl = lines.get(r.b)!;
      const count = r.run + min - 1;
      out.push({ a: r.a, aFrom: al[r.ai]!.n, b: r.b, bFrom: bl[r.bi]!.n, lines: Math.max(count, (bl[r.bi + count - 1]?.n ?? 0) - bl[r.bi]!.n + 1) });
    }
  return out.sort((x, y) => y.lines - x.lines);
}

// ---------------------------------------------------------------- packages

interface Manifest {
  file: string;
  dir: string;
  deps: Map<string, string>;
  dev: Map<string, string>;
  scripts: string;
  private: boolean;
}

async function manifests(repo: string, ignore: string[]): Promise<Manifest[]> {
  const files = await fg("**/package.json", { cwd: repo, ignore, deep: 6, onlyFiles: true });
  const out: Manifest[] = [];
  for (const f of files.sort()) {
    try {
      const j = JSON.parse(await readFile(path.join(repo, f), "utf8")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string>; private?: boolean };
      out.push({ file: f, dir: path.posix.dirname(f), deps: new Map(Object.entries(j.dependencies ?? {})), dev: new Map(Object.entries(j.devDependencies ?? {})), scripts: Object.values(j.scripts ?? {}).join("\n"), private: !!j.private });
    } catch {
      /* not JSON: not a manifest */
    }
  }
  return out;
}

/** Packages an app needs that its own files do not import (the framework loads them). */
const IMPLICIT = new Set(["react-dom", "typescript", "tslib", "@babel/runtime", "core-js", "regenerator-runtime", "zone.js", "@prisma/client", "prisma", "sharp", "pg", "mysql2", "sqlite3", "encoding", "bufferutil", "utf-8-validate"]);

const majorOf = (range: string) => {
  const m = range.match(/(\d+)(?:\.\d+)?/);
  return m && !/^(workspace|file|link|git|github|http)/.test(range) ? Number(m[1]) : undefined;
};
const pkgOf = (spec: string) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!);

/** Packages whose lockfile says they come from the public npm registry (only those are asked about online). */
async function publicNames(repo: string): Promise<Set<string> | undefined> {
  const lock = path.join(repo, "package-lock.json");
  if (!existsSync(lock)) return undefined;
  try {
    const j = JSON.parse(await readFile(lock, "utf8")) as { packages?: Record<string, { resolved?: string }> };
    const out = new Set<string>();
    for (const [k, v] of Object.entries(j.packages ?? {})) if (k.startsWith("node_modules/") && v.resolved?.startsWith("https://registry.npmjs.org/")) out.add(k.slice("node_modules/".length));
    return out;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- the report

export async function debtReport(o: DebtOptions): Promise<DebtReport> {
  const ignore = [...BASE_EXCLUDE, ...(o.exclude ?? [])];
  const notes: string[] = [];
  const all = (await fg(SOURCE, { cwd: o.repo, ignore, onlyFiles: true, dot: false })).sort();
  if (all.length > MAX_FILES) notes.push(`${all.length} source files: the first ${MAX_FILES} were read (add folders to discovery.options.static.exclude)`);
  const texts = new Map<string, string>();
  let lineCount = 0;
  for (const f of all.slice(0, MAX_FILES)) {
    const abs = path.join(o.repo, f);
    const st = await stat(abs).catch(() => undefined);
    if (!st || st.size > MAX_BYTES) continue;
    const text = await readFile(abs, "utf8").catch(() => "");
    if (!text || /^\s*\/\/ @generated|^\s*\/\* eslint-disable \*\/\s*\/\/ Generated/.test(text)) continue;
    texts.set(f, text);
    lineCount += text.split("\n").length;
  }
  const churn = o.churn ?? (await gitChurn(o.repo));
  const drafts = new Map<string, Draft>();
  const add = (d: Draft) => drafts.set(d.key, d);
  const app = [...texts.keys()].filter((f) => !TEST_FILE.test(f));

  // ---- large files
  const large = o.largeLines ?? 1000;
  for (const f of app) {
    const n = texts.get(f)!.split("\n").length;
    if (n < large) continue;
    add({ key: `large|${f}`, kind: "large-file", measured: n >= large * 2 ? "high" : "medium", title: `${f} has ${n} lines`, where: [f], files: [f], effort: n >= large * 2 ? "large" : "medium", why: "a file this long holds several jobs: a change in one risks the others, and reviews miss things", fix: "split it by what each part does (components, services, helpers), one change at a time, with tests around it first" });
  }

  // ---- circular imports
  const fileSet = new Set(texts.keys());
  const graph = new Map<string, Set<string>>();
  const external = new Map<string, Set<string>>(); // package name → files that import it
  for (const [f, text] of texts) {
    const to = new Set<string>();
    for (const spec of importsOf(f, text)) {
      const r = resolveImport(f, spec, fileSet);
      if (r && r !== f) to.add(r);
      else if (!spec.startsWith(".") && !spec.startsWith("/") && JS.test(f)) {
        const p = pkgOf(spec.replace(/^node:/, ""));
        (external.get(p) ?? external.set(p, new Set()).get(p)!).add(f);
      }
    }
    graph.set(f, to);
  }
  for (const c of cycles(graph).slice(0, 50)) {
    if (c.every((f) => TEST_FILE.test(f))) continue;
    add({ key: `cycle|${c.join("|")}`, kind: "circular", measured: c.length >= 5 ? "high" : "medium", title: `${c.length} files import each other in a circle`, where: c.slice(0, 12), files: c, effort: c.length >= 5 ? "large" : "medium", why: "none of them can be changed, tested or loaded without the others; the order they load in can leave a value undefined", fix: "move what they share into a new file both import, or make one depend on the other only" });
  }

  // ---- copied blocks
  const copies = copiedBlocks(new Map(app.map((f) => [f, texts.get(f)!])), o.copyLines ?? 12);
  const copyPairs = new Map<string, { a: string; b: string; blocks: typeof copies }>();
  for (const c of copies) {
    const k = [c.a, c.b].sort().join("|");
    const x = copyPairs.get(k) ?? copyPairs.set(k, { a: c.a, b: c.b, blocks: [] }).get(k)!;
    x.blocks.push(c);
  }
  for (const [k, x] of [...copyPairs].slice(0, 100)) {
    const n = x.blocks.reduce((s, b) => s + b.lines, 0);
    const same = x.a === x.b;
    add({
      key: `copy|${k}`,
      kind: "copied",
      measured: n >= 40 ? "medium" : "low",
      title: same ? `${n} lines appear twice in ${x.a}` : `${n} lines copied between ${x.a} and ${x.b}`,
      where: x.blocks.slice(0, 5).flatMap((b) => [`${b.a}:${b.aFrom}`, `${b.b}:${b.bFrom}`]),
      files: [...new Set([x.a, x.b])],
      effort: n >= 80 ? "medium" : "small",
      why: "a fix made in one copy is easily missed in the other",
      fix: "move the shared part into one function or component and use it in both places",
    });
  }

  // ---- notes
  const byFolder = new Map<string, { at: string[]; fix: number }>();
  for (const f of app) {
    texts.get(f)!.split(/\r?\n/).forEach((line, i) => {
      const m = line.match(/(?:\/\/|\/\*|#|\*|<!--)\s*(TODO|FIXME|HACK|XXX)\b/);
      if (!m) return;
      const folder = f.split("/").slice(0, Math.min(2, f.split("/").length - 1)).join("/") || ".";
      const x = byFolder.get(folder) ?? byFolder.set(folder, { at: [], fix: 0 }).get(folder)!;
      x.at.push(`${f}:${i + 1}`);
      if (m[1] !== "TODO") x.fix++;
    });
  }
  for (const [folder, x] of byFolder) {
    add({ key: `notes|${folder}`, kind: "notes", measured: x.fix >= 5 ? "medium" : "low", title: `${x.at.length} TODO or FIXME note(s) in ${folder}${x.fix ? ` (${x.fix} FIXME, HACK or XXX)` : ""}`, where: x.at.slice(0, 10), files: [...new Set(x.at.map((a) => a.replace(/:\d+$/, "")))], effort: "small", why: "known work left in the code, often without a ticket", fix: "turn each into a ticket or fix it; delete the ones that are done" });
  }

  // ---- packages
  const mans = await manifests(o.repo, ignore);
  const dirsOf = mans.map((m) => m.dir).sort((a, b) => b.length - a.length);
  const ownerOf = (file: string) => dirsOf.find((d) => d === "." || file.startsWith(d + "/")) ?? ".";
  const used = new Map<string, Set<string>>(); // manifest dir → packages its files import
  for (const [p, files] of external) for (const f of files) (used.get(ownerOf(f)) ?? used.set(ownerOf(f), new Set()).get(ownerOf(f))!).add(p);
  const configText = new Map<string, string>();
  for (const m of mans) {
    const cfgs = await fg(["*.{js,cjs,mjs,ts,json}", ".*rc", ".*rc.{js,cjs,json}"], { cwd: path.join(o.repo, m.dir), dot: true, onlyFiles: true, ignore: ["package.json", "package-lock.json"] });
    const t = await Promise.all(cfgs.slice(0, 40).map((c) => readFile(path.join(o.repo, m.dir, c), "utf8").catch(() => "")));
    configText.set(m.dir, t.join("\n"));
  }
  const versions = new Map<string, Map<string, string[]>>();
  for (const m of mans) {
    // in a workspace an app often declares what its libraries import (they are bundled into it): any file counts
    const imported = new Set<string>(mans.length > 1 ? external.keys() : []);
    for (const [d, ps] of used) if (d === m.dir || d.startsWith(m.dir === "." ? "" : m.dir + "/")) for (const p of ps) imported.add(p);
    for (const [name, range] of m.deps) {
      (versions.get(name) ?? versions.set(name, new Map()).get(name)!).set(range, [...(versions.get(name)?.get(range) ?? []), m.file]);
      const u = UNSUPPORTED.find((x) => x.name === name && (!x.major || (majorOf(range) !== undefined && x.major(majorOf(range)!))));
      if (u) add({ key: `unsupported|${name}|${m.file}`, kind: u.level === "critical" ? "unsupported" : "deprecated", measured: u.level, title: `${name}@${range} is ${u.level === "critical" ? "no longer supported" : "deprecated"} (${m.file})`, where: [m.file], files: [m.file], effort: u.level === "critical" ? "large" : "medium", why: u.why, fix: u.fix });
      if (name.startsWith("@types/") || IMPLICIT.has(name) || imported.has(name) || m.scripts.includes(name) || configText.get(m.dir)!.includes(name)) continue;
      if (!app.some((f) => ownerOf(f) === m.dir || f.startsWith(m.dir === "." ? "" : m.dir + "/"))) continue; // a manifest with no code beside it
      add({ key: `unused|${name}|${m.file}`, kind: "unused-package", measured: "low", title: `${name} is a dependency of ${m.file} but no file imports it`, where: [m.file], files: [m.file], effort: "small", why: "an unused package still has to be installed, updated and checked for security problems", fix: `check that nothing loads it by name (plugins, config), then remove it: npm uninstall ${name}` });
    }
  }
  for (const [name, ranges] of versions) {
    if (ranges.size < 2) continue;
    const list = [...ranges].map(([r, fs]) => `${r} in ${fs.join(", ")}`);
    const majors = new Set([...ranges.keys()].map(majorOf).filter((x) => x !== undefined));
    add({ key: `versions|${name}`, kind: "versions", measured: majors.size >= 2 ? "medium" : "low", title: `${name} at ${ranges.size} versions across the packages`, where: list, files: [...ranges.values()].flat(), effort: majors.size >= 2 ? "medium" : "small", why: "parts of the app run different versions of the same library: it behaves differently and is installed twice", fix: `use one version of ${name} in every package (a workspace catalog or overrides)` });
  }
  const depCount = new Set(mans.flatMap((m) => [...m.deps.keys()])).size;
  if ([...texts.keys()].some((f) => f.endsWith(".py")) && existsSync(path.join(o.repo, "requirements.txt"))) notes.push("Python packages (requirements.txt, pyproject) are not checked for use yet; only JavaScript and TypeScript packages are");

  // ---- online: outdated and deprecated, public packages only
  if (o.online) {
    const pub = await publicNames(o.repo);
    const asked = [...versions.keys()].filter((n) => (!n.startsWith("@") || pub?.has(n)) && !mans.some((m) => m.deps.get(n)?.startsWith("workspace:"))).slice(0, 300);
    if (!pub) notes.push("online: no package-lock.json, so scoped packages (@org/name) were not asked about (they may be private)");
    const f = o.fetch ?? ((u: string) => fetch(u, { headers: { accept: "application/vnd.npm.install-v1+json" }, signal: AbortSignal.timeout(10_000) }));
    let failed = 0;
    for (let i = 0; i < asked.length; i += 8)
      await Promise.all(
        asked.slice(i, i + 8).map(async (name) => {
          try {
            const r = await f(`https://registry.npmjs.org/${name.replace("/", "%2F")}`);
            if (!r.ok) return void failed++;
            const j = (await r.json()) as { "dist-tags"?: { latest?: string }; versions?: Record<string, { deprecated?: string }> };
            const latest = j["dist-tags"]?.latest;
            const latestMajor = latest ? majorOf(latest) : undefined;
            const dep = latest ? j.versions?.[latest]?.deprecated : undefined;
            for (const [range, files] of versions.get(name)!) {
              if (dep) add({ key: `deprecated|${name}`, online: true, kind: "deprecated", measured: "high", title: `${name} is deprecated on npm`, where: files, files, effort: "medium", why: `its authors say: ${dep.slice(0, 200)}`, fix: "replace it with what its authors advise" });
              const mj = majorOf(range);
              if (latestMajor !== undefined && mj !== undefined && latestMajor - mj >= 2)
                add({ key: `outdated|${name}|${range}`, online: true, kind: "outdated", measured: latestMajor - mj >= 4 ? "high" : "medium", title: `${name}@${range} is ${latestMajor - mj} major versions behind (latest ${latest})`, where: files, files, effort: latestMajor - mj >= 4 ? "large" : "medium", why: "old major versions stop getting fixes, and each skipped version makes the upgrade bigger", fix: `upgrade ${name} one major version at a time, with its migration notes` });
            }
          } catch {
            failed++;
          }
        }),
      );
    if (failed) notes.push(`online: ${failed} package(s) could not be asked about`);
  } else if (o.keepOnline) notes.push(`outdated packages as the npm registry said on ${o.keepOnline.onlineAt ?? o.keepOnline.generatedAt.slice(0, 10)}: kbx debt --online asks again`);
  else notes.push("outdated packages were not checked: run kbx debt --online (asks the npm registry about public package names only)");

  // ---- from the KB: workflows without tests, endpoints nothing calls
  const tested = new Set<string>();
  for (const n of o.nodes) if (n.fm.type === "TestCase") for (const id of n.fm.edges.verifies ?? []) tested.add(id);
  const partsOf = new Map<string, string[]>();
  for (const n of o.nodes) for (const f of n.fm.edges.implements ?? []) (partsOf.get(f) ?? partsOf.set(f, []).get(f)!).push(n.fm.id);
  for (const n of o.nodes) {
    if (n.fm.type !== "Feature" || n.fm.status === "deprecated") continue;
    const kind = String(n.fm.attrs.kind ?? "");
    if (["system", "technical", "navigation", "display"].includes(kind)) continue;
    if (tested.has(n.fm.id) || (partsOf.get(n.fm.id) ?? []).some((p) => tested.has(p))) continue;
    const changes = kind === "workflow" || kind === "change" || kind === "access";
    add({ key: `untested|${n.fm.id}`, kind: "untested", measured: changes ? "medium" : "low", title: `"${n.fm.title}" has no test`, where: [n.fm.id], files: [], kb: [n.fm.id], effort: "medium", why: changes ? "it changes data: a change elsewhere can break it unnoticed" : "a change elsewhere can break it unnoticed", fix: `write a journey test for it (kbx journeys generate ${n.fm.id}) or a unit test of its rules` });
  }
  const called = new Set<string>();
  for (const n of o.nodes) {
    for (const id of n.fm.edges.calls ?? []) called.add(id);
    if (n.fm.type === "UserFlow") for (const s of (Array.isArray(n.fm.attrs.steps) ? n.fm.attrs.steps : []) as { endpoint?: string }[]) if (s.endpoint) called.add(s.endpoint);
  }
  const fromCode = o.nodes.some((n) => n.fm.type === "Interaction" && (n.fm.edges.calls ?? []).length);
  if (fromCode)
    for (const n of o.nodes) {
      if (n.fm.type !== "Endpoint" || n.fm.status === "deprecated" || called.has(n.fm.id) || tested.has(n.fm.id)) continue;
      const p = String(n.fm.attrs.path ?? "");
      if (/webhook|callback|health|metrics|oauth|auth|cron|internal|\.well-known/i.test(p)) continue;
      add({ key: `endpoint|${n.fm.id}`, kind: "unused-endpoint", measured: "low", title: `${n.fm.title}: no screen, recording or test calls it`, where: (n.fm.evidence.code ?? []).slice(0, 2), files: (n.fm.evidence.code ?? []).map((e) => e.replace(/#.*$/, "")), kb: [n.fm.id], effort: "small", why: "code nobody calls still has to be kept working and secure", fix: "check whether another system or a mobile app calls it (server logs); if not, remove it" });
    }
  else notes.push("endpoints nothing calls: not checked, the scan found no calls from screens (run kbx map)");

  // ---- level by how often the files change; decisions
  const decisions = o.decisions ?? {};
  const fileKinds = new Set<DebtKind>(["large-file", "circular", "copied", "notes"]);
  const findings: DebtFinding[] = [...drafts.values()].map((d) => {
    const changes = churn ? d.files.reduce((n, f) => n + (churn.get(f) ?? 0), 0) : undefined;
    let measured = d.measured;
    if (changes !== undefined && fileKinds.has(d.kind) && d.files.length) {
      if (changes >= OFTEN) measured = LEVEL_UP(measured);
      else if (changes === 0 && measured !== "low") measured = LEVEL_DOWN(measured);
    }
    const id = findingId("DEBT", d.key);
    const dec = decisions[id];
    const { key: _k, files: _f, measured: _m, ...rest } = d;
    return { id, ...rest, measured, level: dec?.level ?? measured, ...(changes !== undefined ? { changes } : {}), status: dec?.status ?? "open", ...(dec?.note ? { note: dec.note } : {}), seen: true };
  });
  const have = new Set(findings.map((f) => f.id));
  for (const f of o.keepOnline?.findings ?? [])
    if (f.seen && f.online && !have.has(f.id)) findings.push({ ...f, level: decisions[f.id]?.level ?? f.measured, status: decisions[f.id]?.status ?? "open", ...(decisions[f.id]?.note ? { note: decisions[f.id]!.note } : {}) }), have.add(f.id);
  for (const f of o.previous?.findings ?? []) if (!have.has(f.id) && decisions[f.id]) findings.push({ ...f, level: decisions[f.id]!.level ?? f.measured, status: decisions[f.id]!.status ?? f.status, seen: false });
  const effortRank: Record<Effort, number> = { small: 0, medium: 1, large: 2 };
  findings.sort((a, b) => Number(b.seen) - Number(a.seen) || rankOf(a.level) - rankOf(b.level) || (b.changes ?? 0) - (a.changes ?? 0) || effortRank[a.effort] - effortRank[b.effort] || a.title.localeCompare(b.title));
  const counts = { critical: 0, high: 0, medium: 0, low: 0 } as Record<Level, number>;
  for (const f of findings) if (f.seen && f.status !== "fixed" && f.status !== "ignored") counts[f.level]++;
  if (!churn) notes.push("not a git repository: findings are not ranked by how often their files change");
  const at = (o.now ?? new Date()).toISOString();
  return { kbxDebt: 1, generatedAt: at, files: texts.size, lines: lineCount, packages: depCount, online: !!o.online || !!o.keepOnline, ...(o.online ? { onlineAt: at.slice(0, 10) } : o.keepOnline?.onlineAt ? { onlineAt: o.keepOnline.onlineAt } : {}), git: !!churn, findings, counts, notes };
}

// ---------------------------------------------------------------- the report as a page

const KIND_TITLE: Record<DebtKind, string> = {
  unsupported: "No longer supported",
  deprecated: "Deprecated",
  outdated: "Outdated",
  "unused-package": "Unused package",
  versions: "Several versions",
  "large-file": "Large file",
  circular: "Circular imports",
  copied: "Copied code",
  notes: "TODO and FIXME",
  untested: "No test",
  "unused-endpoint": "Endpoint nothing calls",
};

export function debtMarkdown(r: DebtReport): string {
  const L: string[] = [];
  L.push("# Technical debt report", "");
  L.push(`Read from the code on this machine: ${r.files} source files (${r.lines} lines), ${r.packages} packages, without a model${r.online ? "; package versions asked of the npm registry" : " and without the network"}. Levels: **critical**, a framework that gets no more fixes; **high**, a deprecated package, or a very large or circular part that changes often; **medium**, large files, circular imports, copied blocks, changing workflows without tests; **low**, unused packages, notes, endpoints nothing calls. Within a level, what changed most often in the last 12 months comes first${r.git ? "" : " (not a git repository: not known here)"}.`, "");
  L.push(`| Critical | High | Medium | Low |`, `|---|---|---|---|`, `| ${r.counts.critical} | ${r.counts.high} | ${r.counts.medium} | ${r.counts.low} |`, "");
  for (const n of r.notes) L.push(`- ${n}`);
  if (r.notes.length) L.push("");
  const open = r.findings.filter((f) => f.seen);
  for (const level of LEVELS) {
    const fs = open.filter((f) => f.level === level);
    if (!fs.length) continue;
    L.push(`## ${level[0]!.toUpperCase()}${level.slice(1)} (${fs.length})`, "");
    for (const f of fs) {
      L.push(`### ${f.id}: ${f.title}`, "");
      L.push(`- **Kind:** ${KIND_TITLE[f.kind]} · **effort:** ${f.effort}${f.changes !== undefined && f.where.length ? ` · **changed** ${f.changes} time(s) in 12 months` : ""}`);
      L.push(`- **Status:** ${f.status}${f.note ? `: ${f.note}` : ""}${f.level !== f.measured ? ` (level set by a person; measured: ${f.measured})` : ""}`);
      L.push(`- **Why it matters:** ${f.why}`);
      L.push(`- **Suggested fix:** ${f.fix}`);
      if (f.where.length) L.push(`- **Where:** ${f.where.map((w) => `\`${w}\``).join(", ")}`);
      L.push("");
    }
  }
  const gone = r.findings.filter((f) => !f.seen);
  if (gone.length) {
    L.push("## Not found any more", "", "Decided on before, not found now: fixed, or the code moved. Mark one fixed with `kbx debt set <id> --status fixed`.", "");
    for (const f of gone) L.push(`- ${f.id}: ${f.title} (${f.status})`);
    L.push("");
  }
  L.push("To change a finding: `kbx debt set <id> --status accepted|fixed|ignored|open --level critical|high|medium|low --note \"why\"`. Decisions are kept in `kb/_reports/decisions.json`.", "");
  return L.join("\n");
}
