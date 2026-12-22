/**
 * kbx understand: a model reads the code of each workflow of an approved capability and says what happens, which
 * rules apply, what is stored and who may do it. Every claim names a file and lines and copies the code it rests on;
 * kbx checks that the copied code is really on those lines and drops every claim where it is not.
 *
 * The model never gets the repository: kbx picks the code (the pages, actions, APIs and data the workflow touches),
 * masks secret-shaped values, and sends numbered excerpts. It may ask once for up to three more files; kbx sends
 * them only when they are inside the repository and are not secrets, tests or generated folders.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { appendAutoBlock, hasAutoBlock, setAutoBlock, type KbNode, type KbStore } from "@kbx/spec";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { footprint } from "./capabilities/plugin.js";
import fg from "fast-glob";
import { importsOf } from "./reports/debt.js";
import { maskSecrets } from "./reports/security.js";

/** Bump when a prompt changes: earlier answers are asked again. */
export const UNDERSTAND_PROMPT_VERSION = "understand-1";

export const CLAIM_KINDS = ["step", "rule", "data", "permission", "error", "integration"] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

export interface Claim {
  text: string;
  kind: ClaimKind;
  /** "file:from-to" (or "file:line"), as the KB shows it. */
  at: string;
  file: string;
  from: number;
  to: number;
  /** The code the claim rests on, copied from those lines (secrets masked). */
  quote: string;
}

export interface Dropped {
  text: string;
  why: string;
}

export interface WorkflowUnderstanding {
  id: string;
  title: string;
  /** A recorded or tested workflow, or the capability's code when it has no workflow yet. */
  source: "workflow" | "code";
  claims: Claim[];
  dropped: Dropped[];
  /** Files shown to the model. */
  files: string[];
  /** Files the model asked for, and whether they were sent. */
  asked: { file: string; sent: boolean; why?: string }[];
  /** Lines of code shown. */
  lines: number;
  at: string;
}

export interface CapabilityUnderstanding {
  id: string;
  title: string;
  workflows: string[];
}

export interface Understanding {
  kbxUnderstanding: 1;
  generatedAt: string;
  model?: string;
  capabilities: CapabilityUnderstanding[];
  workflows: Record<string, WorkflowUnderstanding>;
}

export interface UnderstandOptions {
  store: KbStore;
  repo: string;
  /** Writer: reads the code and makes the claims. */
  llm: LlmProvider;
  /** Optional second model: drops claims their lines do not support. */
  critic?: LlmProvider;
  /** Where answers are cached (kbx's work folder). */
  workDir: string;
  /** Capability or workflow ids; unset: every approved capability. */
  only?: string[];
  /** Proposed capabilities too (default: approved and verified only). */
  proposed?: boolean;
  /** Lines of code shown per workflow (default 700). */
  maxLines?: number;
  /** Folders and files never shown (globs as in static.exclude; kb and work folders are always left out). */
  exclude?: string[];
  /** The result of the run before: workflows not asked this time are kept. */
  previous?: Understanding;
  onProgress?: (title: string, i: number, total: number) => void;
}

export interface UnderstandResult {
  understanding: Understanding;
  asked: string[];
  skipped: { id: string; title: string; why: string }[];
  warnings: string[];
}

const SYSTEM = `You explain how one workflow of an application works, from its code.
You get numbered excerpts of the code. Every line starts with its line number and "| ".
Answer with JSON only, in this shape:
{"claims":[{"text":"...","kind":"step","at":"path/to/file.ts:12-14","quote":"..."}],"need":[]}
Rules:
- 4 to 15 claims. Each claim is one plain sentence a business analyst can read: what happens, which rule or check applies, what is stored or read, who may do it, what fails and how, which outside service is used.
- kind is one of: step, rule, data, permission, error, integration.
- "at" names one file shown below and the lines the claim rests on (at most 15 lines).
- "quote" is code copied exactly from those lines, without the line number (one line, or part of one). It is checked: a claim whose quote is not on its lines is dropped.
- State only what the code shows. No guesses ("likely", "probably", "typically", "may"). Say nothing about code you were not shown.
- "need": at most 3 more files of this repository you must see to explain the workflow, as "path/to/file.ts" or "path/to/file.ts:40" (for example a function called here and written elsewhere). Leave it empty when the code shown is enough.`;

const CRITIC = `You check claims about code. Each claim cites lines of code, shown under it.
A claim is unsupported when its lines do not show what it says, or it says more than they show.
Answer with JSON only: {"unsupported":[{"n":2,"why":"..."}]}. An empty list when every claim is supported.`;

const MAX_ANSWER_TOKENS = 2400;
const RANGE_LINES = 80;
const SERVED_LINES = 160;
const MAX_CLAIM_LINES = 30;

/** Never shown to a model: secrets, keys, generated and dependency folders, the KB and kbx's own folder. */
const SECRET_FILE = /(^|\/)\.env(\.|$)|\.(pem|key|p12|pfx|jks|keystore|crt|cer)$|(^|\/)id_(rsa|dsa|ecdsa|ed25519)|(^|\/)\.npmrc$|(^|\/)\.netrc$|credentials|secrets?\.(json|ya?ml|toml)$/i;
const NEVER_DIR = /(^|\/)(node_modules|\.git|\.next|\.nuxt|dist|build|out|coverage|vendor|\.venv|venv|__pycache__|\.turbo|\.cache)(\/|$)/;
const TEST_FILE = /(^|\/)(e2e|tests?|__tests__|__mocks__|spec|cypress|playwright)\/|\.(test|spec|stories)\.[a-z]+$/i;
/** The history of a database's shape: the schema says the same, once. */
const MIGRATION = /(^|\/)(migrations?|alembic\/versions)\//i;
const GUESS = /\b(likely|probably|presumably|possibly|perhaps|typically|it seems|appears to|might)\b/i;

// ---------------------------------------------------------------------------- what to read

export interface Target {
  capability: KbNode;
  workflows: { id: string; title: string; source: "workflow" | "code"; nodes: string[] }[];
}

/** The capabilities to understand and their workflows: recorded or tested journeys that touch their features. */
export function understandTargets(nodes: KbNode[], o: { only?: string[]; proposed?: boolean } = {}): { targets: Target[]; skipped: { id: string; title: string; why: string }[] } {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const ok = (n: KbNode) => n.fm.status === "approved" || n.fm.status === "verified" || (o.proposed && n.fm.status === "proposed");
  const only = o.only?.length ? new Set(o.only) : undefined;
  const skipped: { id: string; title: string; why: string }[] = [];
  const targets: Target[] = [];
  for (const cap of nodes.filter((n) => n.fm.type === "Capability")) {
    if (!ok(cap)) {
      if (!only || only.has(cap.fm.id)) skipped.push({ id: cap.fm.id, title: cap.fm.title, why: `${cap.fm.status}, not approved (kbx review approve ${cap.fm.id})` });
      continue;
    }
    const feats = nodes.filter((n) => n.fm.type === "Feature" && (n.fm.edges.realizes ?? []).includes(cap.fm.id));
    const prints = feats.map((f) => footprint(f, nodes, byId));
    const flowIds = [...new Set(prints.flatMap((p) => [...p.journeys]))].sort();
    const inScope = new Set(prints.flatMap((p) => [...p.members, ...p.pages, ...p.endpoints, ...p.entities]));
    let workflows: Target["workflows"] = flowIds.map((id) => ({ id, title: byId.get(id)?.fm.title ?? id, source: "workflow" as const, nodes: workflowNodes(byId.get(id)!, byId, inScope) }));
    if (!workflows.length && inScope.size) workflows = [{ id: cap.fm.id, title: `${cap.fm.title} (from the code)`, source: "code", nodes: order([...inScope], byId, inScope) }];
    if (only && !only.has(cap.fm.id)) workflows = workflows.filter((w) => only.has(w.id));
    if (only && !only.has(cap.fm.id) && !workflows.length) continue;
    if (!workflows.length) {
      skipped.push({ id: cap.fm.id, title: cap.fm.title, why: "no features with code, and no recorded workflow" });
      continue;
    }
    targets.push({ capability: cap, workflows });
  }
  return { targets, skipped };
}

const TYPE_ORDER = ["Endpoint", "Interaction", "Form", "Component", "Page", "Entity", "Event", "Integration", "Feature"];

/** What a workflow touches: its screens, the actions on them, the components, the APIs they call and the data. */
export function workflowNodes(flow: KbNode, byId: Map<string, KbNode>, inScope: Set<string> = new Set()): string[] {
  const ids = new Set<string>();
  const add = (xs: unknown) => {
    if (Array.isArray(xs)) for (const x of xs) if (typeof x === "string" && byId.has(x)) ids.add(x);
  };
  add(flow.fm.edges.navigates_to);
  add(flow.fm.edges.performs);
  add(flow.fm.edges.calls);
  for (const s of (flow.fm.attrs.steps ?? []) as { page?: string; interaction?: string; calls?: string[] }[]) add([s.page, s.interaction, ...(s.calls ?? [])]);
  for (const id of [...ids]) {
    const n = byId.get(id)!;
    if (n.fm.type === "Interaction") add(n.fm.edges.part_of), add(n.fm.edges.calls);
    if (n.fm.type === "Page") add(n.fm.edges.renders), add(n.fm.edges.calls);
  }
  for (const id of [...ids]) if (byId.get(id)!.fm.type === "Component") add(byId.get(id)!.fm.edges.calls);
  for (const id of [...ids]) if (byId.get(id)!.fm.type === "Endpoint") add(byId.get(id)!.fm.edges.reads), add(byId.get(id)!.fm.edges.writes);
  return order([...ids], byId, inScope);
}

/** The capability's own parts first, then by kind: APIs hold the rules, entities the data. */
function order(ids: string[], byId: Map<string, KbNode>, inScope: Set<string>): string[] {
  const rank = (id: string) => {
    const t = TYPE_ORDER.indexOf(byId.get(id)?.fm.type ?? "");
    return (inScope.has(id) ? 0 : 100) + (t < 0 ? 50 : t);
  };
  return ids.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// ---------------------------------------------------------------------------- the code shown

interface Shown {
  /** file -> line numbers shown */
  lines: Map<string, Set<number>>;
  /** file -> its masked text, split into lines */
  text: Map<string, string[]>;
  excerpt: string;
  count: number;
}

/** "a/b.ts#L10-L20", "a/b.ts#L10", "a/b.ts" -> file and range. */
export function parseRef(ref: string): { file: string; from?: number; to?: number } {
  const m = ref.match(/^(.*?)(?:#L(\d+)(?:-L?(\d+))?)?$/)!;
  return { file: m[1]!.replace(/\\/g, "/"), from: m[2] ? Number(m[2]) : undefined, to: m[3] ? Number(m[3]) : m[2] ? Number(m[2]) : undefined };
}

/** A repository file that may be shown; the reason when it may not. */
export function refusal(file: string, exclude: RegExp[] = []): string | undefined {
  const f = file.replace(/\\/g, "/");
  if (!f || path.isAbsolute(f) || /^[a-z]:/i.test(f) || f.split("/").includes("..")) return "outside the repository";
  if (SECRET_FILE.test(f)) return "may hold secrets";
  if (NEVER_DIR.test(f)) return "a dependency or generated folder";
  if (exclude.some((r) => r.test(f))) return "excluded in the settings";
  return undefined;
}

/** static.exclude globs ("kb/**", "*.min.js") as patterns. */
export function globsToRegex(globs: string[]): RegExp[] {
  return globs.map((g) => {
    const s = g
      .replace(/\\/g, "/")
      .replace(/[.+^${}()|[\]]/g, "\\$&")
      .replace(/\*\*\/?/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      .replace(/\u0000/g, ".*");
    return new RegExp(`^${s}$|^${s}/`);
  });
}

async function fileLines(repo: string, file: string, cache: Map<string, string[] | null>): Promise<string[] | undefined> {
  if (cache.has(file)) return cache.get(file) ?? undefined;
  let out: string[] | null = null;
  try {
    const abs = path.join(repo, file);
    const rel = path.relative(repo, abs);
    if (!rel.startsWith("..") && !path.isAbsolute(rel) && (await stat(abs)).size < 400_000) out = maskSecrets(await readFile(abs, "utf8")).split(/\r?\n/);
  } catch {
    out = null;
  }
  cache.set(file, out);
  return out ?? undefined;
}

/** Numbered excerpts of the code behind the nodes, up to maxLines, tests and secret files left out. */
/** A file this short only passes something on (a re-export, a wrapper): the code it imports is shown after it. */
const THIN_LINES = 20;
const FOLLOW_DEPTH = 2;
const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"];

/** Package name -> folder, for the packages of a monorepo (package.json files outside dependency folders). */
export async function workspacePackages(repo: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const files = await fg("**/package.json", { cwd: repo, ignore: ["**/node_modules/**", "**/.git/**", "**/dist/**", "**/build/**"], deep: 5, suppressErrors: true });
  for (const f of files) {
    try {
      const name = (JSON.parse(await readFile(path.join(repo, f), "utf8")) as { name?: unknown }).name;
      if (typeof name === "string" && name) out.set(name, path.posix.dirname(f) === "." ? "" : path.posix.dirname(f));
    } catch {
      // not JSON: skipped
    }
  }
  return out;
}

/** The repository file an import names: relative, or a package of this monorepo (`@acme/lib/stripe/x`). */
export function followImport(from: string, spec: string, packages: Map<string, string>, exists: (f: string) => boolean): string | undefined {
  const s = spec.split("?")[0]!;
  const bases: string[] = [];
  if (s.startsWith(".")) bases.push(path.posix.normalize(path.posix.join(path.posix.dirname(from), s)));
  else {
    const name = [...packages.keys()].filter((n) => s === n || s.startsWith(`${n}/`)).sort((a, b) => b.length - a.length)[0];
    if (name === undefined) return undefined;
    const dir = packages.get(name)!;
    const rest = s.slice(name.length).replace(/^\//, "");
    const join = (...p: string[]) => path.posix.join(...p.filter(Boolean));
    bases.push(rest ? join(dir, rest) : join(dir, "index"), rest ? join(dir, "src", rest) : join(dir, "src", "index"));
  }
  for (const b of bases) {
    if (b.startsWith("..")) continue;
    const stem = b.replace(/\.(m?js|cjs|jsx)$/, "");
    for (const base of [b, stem]) for (const e of EXTS) if (exists(base + e)) return base + e;
    for (const e of EXTS.slice(1)) if (exists(`${b}/index${e}`)) return `${b}/index${e}`;
  }
  return undefined;
}

export async function codeFor(nodeIds: string[], byId: Map<string, KbNode>, repo: string, o: { maxLines: number; exclude: RegExp[]; files?: Map<string, string[] | null>; packages?: Map<string, string> }): Promise<Shown> {
  const files = o.files ?? new Map();
  const ranges = new Map<string, [number, number][]>();
  const why = new Map<string, string[]>();
  for (const id of nodeIds) {
    const n = byId.get(id);
    if (!n) continue;
    for (const ref of n.fm.evidence.code) {
      const r = parseRef(ref);
      if (refusal(r.file, o.exclude) || TEST_FILE.test(r.file) || MIGRATION.test(r.file)) continue;
      const from = Math.max(1, r.from ?? 1);
      const to = Math.min(Math.max(from, r.to ?? from + RANGE_LINES - 1), from + RANGE_LINES - 1);
      (ranges.get(r.file) ?? ranges.set(r.file, []).get(r.file)!).push([from, to]);
      const w = why.get(r.file) ?? why.set(r.file, []).get(r.file)!;
      const label = `${n.fm.type} ${n.fm.title}`;
      if (!w.includes(label)) w.push(label);
    }
  }
  const shown: Shown = { lines: new Map(), text: new Map(), excerpt: "", count: 0 };
  const parts: string[] = [];
  const queue = [...ranges.keys()].map((file) => ({ file, depth: 0 }));
  const isFile = (f: string) => {
    try {
      return existsSync(path.join(repo, f)) && !refusal(f, o.exclude) && !TEST_FILE.test(f) && !f.endsWith("/");
    } catch {
      return false;
    }
  };
  for (let qi = 0; qi < queue.length; qi++) {
    const { file, depth } = queue[qi]!;
    const rs = ranges.get(file)!;
    if (shown.count >= o.maxLines) break;
    const src = await fileLines(repo, file, files);
    if (!src) continue;
    // a re-export or wrapper: the code it passes on comes right after it
    if (src.length <= THIN_LINES && depth < FOLLOW_DEPTH && o.packages) {
      const next: { file: string; depth: number }[] = [];
      for (const spec of importsOf(file, src.join("\n"))) {
        const t = followImport(file, spec, o.packages, isFile);
        if (!t || ranges.has(t)) continue;
        ranges.set(t, [[1, RANGE_LINES]]);
        why.set(t, [`imported by ${file}`]);
        next.push({ file: t, depth: depth + 1 });
      }
      queue.splice(qi + 1, 0, ...next);
    }
    const merged = mergeRanges(rs.map(([a, b]) => [a, Math.min(b, src.length)] as [number, number]).filter(([a, b]) => a <= b));
    const blocks: string[] = [];
    for (const [a, b] of merged) {
      const end = Math.min(b, a + (o.maxLines - shown.count) - 1);
      if (end < a) break;
      blocks.push(numbered(src, a, end, shown, file));
      if (end < b) break;
    }
    if (!blocks.length) continue;
    shown.text.set(file, src);
    parts.push(`### ${file} (${why.get(file)!.slice(0, 3).join("; ")})\n${blocks.join("\n...\n")}`);
  }
  shown.excerpt = parts.join("\n\n");
  return shown;
}

function numbered(src: string[], a: number, b: number, shown: Shown, file: string): string {
  const set = shown.lines.get(file) ?? shown.lines.set(file, new Set()).get(file)!;
  const out: string[] = [];
  for (let i = a; i <= b; i++) {
    if (!set.has(i)) shown.count++;
    set.add(i);
    out.push(`${i}| ${(src[i - 1] ?? "").slice(0, 400)}`);
  }
  return out.join("\n");
}

export function mergeRanges(rs: [number, number][]): [number, number][] {
  const s = [...rs].sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const r of s) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 3) last[1] = Math.max(last[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

// ---------------------------------------------------------------------------- checking claims

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Code compared without its layout: no whitespace, one kind of quote mark, no comma before a closing bracket. */
export const squash = (s: string) => s.replace(/["'`]/g, "'").replace(/\s+/g, "").replace(/,(?=[)}\]])/g, "");

/** A quote's parts, split where the model left code out ("..."), each squashed. */
function partsOf(quote: string): string[] {
  return quote.split(/\.\.\.|\u2026/).map(squash).filter((p) => p.length >= 4);
}

function inOrder(hay: string, parts: string[]): boolean {
  let k = 0;
  for (const p of parts) {
    const i = hay.indexOf(p, k);
    if (i < 0) return false;
    k = i + p.length;
  }
  return true;
}

/**
 * A claim is kept only when its quote is on the lines it cites, in a file that was shown. Layout does not count
 * (a statement over several lines may be quoted on one, with either quote mark), and "..." may stand for code left
 * out, as long as every part is there in order. A quote found once on other shown lines of the same file (models
 * miscount lines) moves the claim there. When several places are cited, the first that holds the quote is kept.
 */
export function checkClaim(raw: unknown, shown: Pick<Shown, "lines" | "text">): { claim?: Claim; why?: string; text: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = typeof r.text === "string" ? norm(r.text) : "";
  if (text.length < 12) return { text, why: "no sentence" };
  if (text.length > 400) return { text, why: "too long for one claim" };
  if (GUESS.test(text)) return { text, why: `a guess ("${text.match(GUESS)![0]}")` };
  const kind = (CLAIM_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as ClaimKind) : "step";
  const at = typeof r.at === "string" ? r.at.trim().replace(/\\/g, "/") : "";
  const refs = at
    .split(/\s*[,;]\s*(?=\S+:\d)/)
    .map((x) => x.trim().replace(/^\.\//, "").match(/^(.+?):(\d+)(?:\s*-\s*(\d+))?$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ file: m[1]!, from: Number(m[2]), to: Math.max(Number(m[2]), Number(m[3] ?? m[2])) }));
  if (!refs.length) return { text, why: `no file and lines ("${at.slice(0, 80)}")` };
  const quote = typeof r.quote === "string" ? norm(r.quote.replace(/^\s*\d+\|\s?/gm, "")) : "";
  const parts = partsOf(quote);
  if (parts.join("").length < 6) return { text, why: "no code quoted" };
  if (/\[masked\]/.test(quote) && squash(quote.replace(/\[masked\]|\.\.\./g, "")).length < 6) return { text, why: "quotes only a masked value" };
  const done = (file: string, from: number, to: number) => {
    to = Math.min(to, from + MAX_CLAIM_LINES);
    return { text, claim: { text, kind, at: `${file}:${from}${to > from ? `-${to}` : ""}`, file, from, to, quote } };
  };
  const span = (src: string[], a: number, b: number) => squash(src.slice(Math.max(0, a - 1), b).join("\n"));
  const shownFiles = refs.filter((x) => shown.lines.has(x.file) && shown.text.has(x.file));
  if (!shownFiles.length) return { text, why: `cites ${refs[0]!.file}, which was not shown` };
  const lead = parts[0]!.slice(0, 12);
  for (const x of shownFiles) {
    const lines = shown.lines.get(x.file)!;
    const src = shown.text.get(x.file)!;
    if (!lines.has(x.from)) continue;
    // the quote starts at the cited line, give or take two (the nearest such line), and ends where its last part does
    const starts = [0, -1, 1, -2, 2].map((d) => x.from + d).filter((i) => i >= 1 && lines.has(i) && squash(src[i - 1] ?? "").includes(lead));
    for (const s of starts) {
      if (!inOrder(span(src, s, s + MAX_CLAIM_LINES), parts)) continue;
      let e = s;
      while (!inOrder(span(src, s, e), parts)) e++;
      return done(x.file, s, e);
    }
    // a quote whose first part spans lines: the cited lines hold it all
    if (inOrder(span(src, x.from, Math.min(x.to, x.from + MAX_CLAIM_LINES)), parts)) return done(x.file, x.from, x.to);
  }
  // where it really is: a shown line that starts the quote, in the first file cited
  const x = shownFiles[0]!;
  const src = shown.text.get(x.file)!;
  const hits: { from: number; to: number }[] = [];
  for (const i of [...shown.lines.get(x.file)!].sort((p, q) => p - q)) {
    if (!squash(src[i - 1] ?? "").includes(lead) || !inOrder(span(src, i, i + MAX_CLAIM_LINES), parts)) continue;
    let e = i;
    while (e < i + MAX_CLAIM_LINES && !inOrder(span(src, i, e), parts)) e++;
    hits.push({ from: i, to: e });
  }
  if (hits.length !== 1) {
    const c = refs[0]!;
    return { text, why: hits.length ? "its quote is on several shown lines, none of them the cited ones" : `its quote is not on ${c.file}:${c.from}${c.to > c.from ? `-${c.to}` : ""}` };
  }
  return done(x.file, hits[0]!.from, hits[0]!.to);
}

function parseAnswer(raw: string): { claims: unknown[]; need: string[] } {
  const t = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b < a) return { claims: [], need: [] };
  try {
    const j = JSON.parse(t.slice(a, b + 1)) as { claims?: unknown; need?: unknown };
    return { claims: Array.isArray(j.claims) ? j.claims : [], need: Array.isArray(j.need) ? j.need.filter((x): x is string => typeof x === "string").slice(0, 3) : [] };
  } catch {
    return { claims: [], need: [] };
  }
}

// ---------------------------------------------------------------------------- the run

async function cached(llm: LlmProvider, dir: string, system: string, prompt: string): Promise<string> {
  const key = createHash("sha1").update(`${UNDERSTAND_PROMPT_VERSION}\n${cacheId(llm)}\n${system}\n${prompt}`).digest("hex").slice(0, 24);
  const file = path.join(dir, `${key}.txt`);
  if (existsSync(file)) return readFile(file, "utf8");
  const out = await llm.complete({ system, prompt, maxTokens: MAX_ANSWER_TOKENS });
  await mkdir(dir, { recursive: true });
  await writeFile(file, out, "utf8");
  return out;
}

/** Ask, serve the files the model needs (once), check every claim, then let the critic drop unsupported ones. */
export async function understandWorkflow(
  w: Target["workflows"][number],
  byId: Map<string, KbNode>,
  o: Pick<UnderstandOptions, "repo" | "llm" | "critic"> & { cacheDir: string; maxLines: number; exclude: RegExp[]; files: Map<string, string[] | null>; packages?: Map<string, string> },
): Promise<WorkflowUnderstanding> {
  const shown = await codeFor(w.nodes, byId, o.repo, { maxLines: o.maxLines, exclude: o.exclude, files: o.files, packages: o.packages });
  const result: WorkflowUnderstanding = { id: w.id, title: w.title, source: w.source, claims: [], dropped: [], files: [...shown.text.keys()], asked: [], lines: shown.count, at: new Date().toISOString() };
  if (!shown.count) {
    result.dropped.push({ text: "", why: "no code could be shown for this workflow" });
    return result;
  }
  const flow = byId.get(w.id);
  const steps = ((flow?.fm.attrs.steps ?? []) as { text?: string }[]).map((s) => s.text).filter(Boolean).slice(0, 40);
  const head = [`Workflow: ${w.title}`, steps.length ? `Steps people took:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "", `Code:\n\n${shown.excerpt}`].filter(Boolean).join("\n\n");
  let answer = parseAnswer(await cached(o.llm, o.cacheDir, SYSTEM, `${head}\n\nGive the claims now.`));

  if (answer.need.length) {
    const more: string[] = [];
    for (const want of answer.need) {
      const m = want.trim().replace(/\\/g, "/").replace(/^\.\//, "").match(/^(.+?)(?::(\d+))?$/)!;
      const file = m[1]!;
      const no = refusal(file, o.exclude) ?? (TEST_FILE.test(file) ? "a test" : undefined);
      const src = no ? undefined : await fileLines(o.repo, file, o.files);
      if (no || !src) {
        result.asked.push({ file, sent: false, why: no ?? "not in the repository" });
        continue;
      }
      const around = m[2] ? Math.max(1, Number(m[2]) - 20) : 1;
      const end = Math.min(src.length, around + SERVED_LINES - 1);
      shown.text.set(file, src);
      more.push(`### ${file}\n${numbered(src, around, end, shown, file)}`);
      result.asked.push({ file, sent: true });
    }
    if (more.length) {
      result.files = [...shown.text.keys()];
      result.lines = shown.count;
      const again = await cached(o.llm, o.cacheDir, SYSTEM, `${head}\n\nThe files you asked for:\n\n${more.join("\n\n")}\n\nGive the claims now. "need" must be empty.`);
      const second = parseAnswer(again);
      if (second.claims.length) answer = second;
    }
  }

  const seen = new Set<string>();
  for (const raw of answer.claims.slice(0, 30)) {
    const c = checkClaim(raw, shown);
    if (!c.claim) {
      result.dropped.push({ text: c.text, why: c.why! });
      continue;
    }
    const key = `${c.claim.at}|${c.claim.text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.claims.push(c.claim);
  }

  if (o.critic && result.claims.length) {
    const list = result.claims.map((c, i) => `${i + 1}. ${c.text}\n   ${c.at}:\n${shown.text.get(c.file)!.slice(c.from - 1, c.to).map((l, k) => `   ${c.from + k}| ${l.slice(0, 300)}`).join("\n")}`).join("\n\n");
    try {
      const raw = await cached(o.critic, o.cacheDir, CRITIC, `Workflow: ${w.title}\n\nClaims:\n\n${list}`);
      const t = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
      const j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as { unsupported?: { n?: unknown; why?: unknown }[] };
      const out = new Map<number, string>();
      for (const u of j.unsupported ?? []) {
        if (typeof u.n !== "number" || u.n < 1 || u.n > result.claims.length) continue;
        const why = typeof u.why === "string" ? u.why : "not supported by its lines";
        const c = result.claims[u.n - 1]!;
        // a reason that names numbers or code the claim and its lines do not hold is about something else
        if (offFacts(why, `${c.text}\n${shown.text.get(c.file)!.slice(c.from - 1, c.to).join("\n")}`).length) continue;
        out.set(u.n - 1, why);
      }
      // a critic that rejects everything is not judging the lines: keep the checked claims and say so
      if (out.size && out.size < result.claims.length) {
        for (const [i, why] of out) result.dropped.push({ text: result.claims[i]!.text, why: `the critic: ${norm(why).slice(0, 200)}` });
        result.claims = result.claims.filter((_, i) => !out.has(i));
      }
    } catch {
      // no verdict: the claims passed kbx's own check
    }
  }
  return result;
}

/** Numbers and code (`x`, a.b, f(), snake_case) that a critic's reason names and the facts do not hold. */
export function offFacts(why: string, facts: string): string[] {
  const f = squash(facts).toLowerCase();
  const tokens = [...(why.match(/`([^`]+)`/g) ?? []).map((t) => t.slice(1, -1)), ...(why.match(/\b\d{2,}\b/g) ?? []), ...(why.match(/\b[A-Za-z_$][\w$]*(?:\.[\w$]+)+\b|\b[A-Za-z_$][\w$]*\(\)|\b[a-z]+_[a-z_]+\b/g) ?? [])];
  return [...new Set(tokens)].filter((t) => !f.includes(squash(t).toLowerCase().replace(/\(\)$/, "")));
}

export async function understand(o: UnderstandOptions): Promise<UnderstandResult> {
  const { nodes } = await o.store.loadAll();
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const { targets, skipped } = understandTargets(nodes, { only: o.only, proposed: o.proposed });
  const exclude = globsToRegex(o.exclude ?? []);
  const files = new Map<string, string[] | null>();
  const packages = await workspacePackages(o.repo);
  const cacheDir = path.join(o.workDir, "understand");
  const warnings: string[] = [];
  const todo = new Map<string, Target["workflows"][number]>();
  for (const t of targets) for (const w of t.workflows) todo.set(w.id, w);

  let i = 0;
  const done = await mapPool([...todo.values()], concurrencyOf(o.llm), async (w) => {
    o.onProgress?.(w.title, ++i, todo.size);
    try {
      return await understandWorkflow(w, byId, { repo: o.repo, llm: o.llm, critic: o.critic, cacheDir, maxLines: o.maxLines ?? 700, exclude, files, packages });
    } catch (e) {
      warnings.push(`${w.title}: ${(e as Error).message}`);
      return undefined;
    }
  });

  const prev = o.previous;
  const workflows: Record<string, WorkflowUnderstanding> = o.only?.length && prev ? { ...prev.workflows } : {};
  for (const w of done) if (w) workflows[w.id] = w;
  const caps = new Map((o.only?.length && prev ? prev.capabilities : []).map((c) => [c.id, c]));
  for (const t of targets) caps.set(t.capability.fm.id, { id: t.capability.fm.id, title: t.capability.fm.title, workflows: t.workflows.map((w) => w.id) });
  const understanding: Understanding = { kbxUnderstanding: 1, generatedAt: new Date().toISOString(), model: cacheId(o.llm), capabilities: [...caps.values()].sort((a, b) => a.title.localeCompare(b.title)), workflows };

  // the pages: each workflow its claims, each capability its workflows'
  for (const w of done) {
    const n = w && byId.get(w.id);
    if (n && n.fm.type === "UserFlow") await writeBlock(o.store, n, workflowMarkdown(w));
  }
  for (const t of targets) {
    const ws = t.workflows.map((w) => workflows[w.id]).filter((w): w is WorkflowUnderstanding => !!w);
    if (ws.length) await writeBlock(o.store, t.capability, ws.map((w) => `### ${w.title}\n\n${workflowMarkdown(w)}`).join("\n\n"));
  }
  return { understanding, asked: [...todo.keys()], skipped, warnings };
}

const BLOCK = "understand";

async function writeBlock(store: KbStore, n: KbNode, content: string) {
  const body = hasAutoBlock(n.body, BLOCK) ? setAutoBlock(n.body, BLOCK, content) : appendAutoBlock(n.body, BLOCK, "How it works in the code", content);
  if (body === n.body) return;
  n.body = body;
  await store.write(n);
}

const KIND_LABEL: Record<ClaimKind, string> = { step: "Step", rule: "Rule", data: "Data", permission: "Permission", error: "Error", integration: "Outside service" };

export function workflowMarkdown(w: WorkflowUnderstanding): string {
  if (!w.claims.length) return `_No claim could be checked against the code (${w.dropped.length} dropped). Run kbx understand again after the code or the workflow changed._`;
  const lines = w.claims.map((c) => `- **${KIND_LABEL[c.kind]}.** ${c.text} (\`${c.at}\`)`);
  const note = w.dropped.length ? `\n\n_${w.dropped.length} more claim${w.dropped.length === 1 ? " was" : "s were"} dropped: the code ${w.dropped.length === 1 ? "it quoted was" : "they quoted was"} not on the lines cited, or the lines did not support ${w.dropped.length === 1 ? "it" : "them"}. The reasons are in kb/_understand/understanding.json._` : "";
  return `${lines.join("\n")}${note}`;
}

/** The whole run as one Markdown page (kb/_understand/understanding.md). */
export function understandingMarkdown(u: Understanding): string {
  const out = ["# How the application works in the code", "", `Each claim names the file and lines it rests on; kbx checked that the code it quotes is there. Written ${u.generatedAt.slice(0, 10)}${u.model ? ` with ${u.model}` : ""}.`, ""];
  for (const c of u.capabilities) {
    out.push(`## ${c.title}`, "");
    for (const id of c.workflows) {
      const w = u.workflows[id];
      if (!w) continue;
      out.push(`### ${w.title}`, "", workflowMarkdown(w), "");
    }
  }
  if (!u.capabilities.length) out.push("_No approved capability yet. Approve capabilities with kbx review, then run kbx understand._", "");
  return out.join("\n");
}
