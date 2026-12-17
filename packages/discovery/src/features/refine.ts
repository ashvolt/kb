/**
 * Refining the features found in code: small models name a feature per endpoint or per screen, so one user
 * goal arrives in pieces ("Request password reset", "Reset password", "Show reset password page") and
 * screens that only lead somewhere arrive as features ("Navigate to settings").
 *
 *   1. Kind, from the code: every feature is labelled by what it does. access, workflow, change, system and
 *      read are features; navigation, display and technical are not (they are part of a page, or of the
 *      service), unless a merge folds them into a feature.
 *   2. Merges, proposed by a model and judged like a discriminator: the features of a merge must share code
 *      (a screen, an API, data, or linked parts), must not mix a person's action with a system's, and must
 *      not be contradicted by the recorded sessions (both used in sessions, never in the same one). A critic
 *      model may reject it as well. Sessions are not in the prompt: a new recording rechecks the cached
 *      proposals without a model call.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAutoBlock, SUMMARY_PLACEHOLDER, type KbNode } from "@kbx/spec";
import { cacheId, type LlmProvider } from "@kbx/llm";
import { jsonList } from "../intake/extract.js";

export const REFINE_PROMPT_VERSION = "refine-1";

export type FeatureKind = "access" | "workflow" | "change" | "system" | "read" | "navigation" | "display" | "technical";
/** Kinds that are not features on their own: part of a page, or of the service. */
export const NOT_A_FEATURE: ReadonlySet<FeatureKind> = new Set(["navigation", "display", "technical"]);

export const KIND_LABEL: Record<FeatureKind, string> = {
  access: "access (sign up, log in, credentials)",
  workflow: "workflow step (a record moves to another state)",
  change: "changes data",
  system: "system action (no person: webhook, job)",
  read: "purposeful read (list, details, download)",
  navigation: "navigation only",
  display: "shows something on a page",
  technical: "technical (health, errors, tests)",
};

/** What a feature touches, in the KB and in its members' code. */
export interface Shape {
  id: string;
  title: string;
  summary: string;
  module?: string;
  members: Set<string>;
  pages: Set<string>;
  endpoints: Set<string>;
  writes: Set<string>;
  reads: Set<string>;
  journeys: Set<string>;
  signals: { write: boolean; read: boolean; navigate: boolean; form: boolean };
  kind: FeatureKind;
  /** Why it got its kind: the code facts, in a few words. */
  because: string;
  /** The title only says it opens or shows something. */
  navTitle: boolean;
}

export interface ShapeInput {
  id: string;
  title: string;
  description: string;
  module?: string;
  members: string[];
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const TECH = /(^|\/)(health|healthz|readyz?|livez?|ping|metrics|test[-\w]*|debug|_error|404|500|_app|_document)(\/|$)/i;
const SYSTEMISH = /(^|\/)(webhooks?|cron|jobs?|queues?|workers?|callbacks?|hooks?)(\/|$)/i;
const ACCESS = /\b(auth|login|log ?in|logout|log ?out|sign ?in|sign ?up|signup|signin|register|registration|password|session|verify|verification|2fa|otp|mfa|sso|oauth)\b/i;
const WORKFLOW_VERBS = new Set(["send", "sign", "approve", "reject", "complete", "submit", "publish", "cancel", "resend", "archive", "accept", "decline", "confirm", "assign", "close", "reopen", "start", "finish", "void", "refund"]);
const NAV_TITLE = /^(navigate|go to|go back|redirect|display|show|open)\b/i;
const READ_TITLE = /^(view|see|browse|list|download|export|fetch|get|search|find|read|track|check)\b/i;
const CODE_WRITE = /\bmethod\s*:\s*['"`](POST|PUT|PATCH|DELETE)\b|\.(post|put|patch|delete)\s*\(|\buseMutation\b|\.mutate(Async)?\s*\(|\bnew FormData\b|type=["']file["']|\.(create|update|upsert|delete)(Many)?\s*\(/i;
const CODE_FORM = /\bonSubmit\b|\bhandleSubmit\b|<form\b/;
const CODE_READ = /\bfetch\s*\(|\buseQuery\b|\buseSWR\b|getServerSideProps|getStaticProps|\.find(Many|Unique|First)\s*\(|\baxios\.get\b/;
const CODE_NAV = /\brouter\.(push|replace)\b|<Link\b|\bhref=|\bredirect\s*\(|NextResponse\.redirect|\bdestination\s*:/;

const routeOf = (n: KbNode | undefined) => String(n?.fm.attrs.path ?? n?.fm.attrs.route ?? "");

/**
 * Read every member's source file once; the code says what a screen does when the static graph missed a call.
 * Helpers the screen imports from the app's own code (relative files, workspace packages) are followed, through
 * re-exports, to the function's own body: `import { signup } from "@acme/lib/api"` finds the fetch in signup().
 */
export class SourceCache {
  private files = new Map<string, Promise<string>>();
  private packages?: Promise<Map<string, { dir: string; main: string }>>;
  constructor(private repo: string) {}

  private read(abs: string): Promise<string> {
    if (path.relative(this.repo, abs).startsWith("..")) return Promise.resolve("");
    let p = this.files.get(abs);
    if (!p) this.files.set(abs, (p = readFile(abs, "utf8").then((s) => s.slice(0, 200_000), () => "")));
    return p;
  }

  of(n: KbNode | undefined): Promise<string> {
    const ref = n?.fm.evidence.code[0]?.replace(/#.*$/, "");
    return ref ? this.read(path.resolve(this.repo, ref)) : Promise.resolve("");
  }

  /** The member's code plus the bodies of the app's own helpers it imports and calls. */
  async traced(n: KbNode | undefined): Promise<string> {
    const ref = n?.fm.evidence.code[0]?.replace(/#.*$/, "");
    if (!ref) return "";
    const file = path.resolve(this.repo, ref);
    const code = await this.read(file);
    const out = [code];
    for (const { names, spec } of importsOf(code)) {
      const used = names.filter((x) => new RegExp(`\\b${x}\\s*\\(`).test(code));
      if (!used.length) continue;
      const target = await this.resolve(spec, file);
      if (!target) continue;
      for (const name of used.slice(0, 12)) out.push(await this.body(target, name, 3));
    }
    return out.join("\n");
  }

  private async body(file: string, name: string, depth: number): Promise<string> {
    const code = await this.read(file);
    if (!code) return "";
    const def = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function\\s*\\*?\\s*${name}\\b|(?:const|let|var)\\s+${name}\\b)`).exec(code);
    if (def) {
      const rest = code.slice(def.index + def[0].search(/\S/));
      const end = rest.slice(1).search(/\n(?:export\s|function\s|const\s\w+\s*=\s*(?:async\s*)?\()/);
      return rest.slice(0, end < 0 ? 4000 : Math.min(end + 1, 4000));
    }
    if (depth <= 0) return "";
    for (const m of code.matchAll(/export\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      const hit = m[1]!.split(",").map((x) => x.trim().split(/\s+as\s+/)).find((p) => (p[1] ?? p[0]) === name);
      if (!hit) continue;
      const t = await this.resolve(m[2]!, file);
      return t ? this.body(t, hit[0]!, depth - 1) : "";
    }
    for (const m of code.matchAll(/export\s*\*\s*from\s*["']([^"']+)["']/g)) {
      const t = await this.resolve(m[1]!, file);
      const b = t ? await this.body(t, name, depth - 1) : "";
      if (b) return b;
    }
    return "";
  }

  private async resolve(spec: string, from: string): Promise<string | undefined> {
    let base: string | undefined;
    if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
    else {
      const pkgs = await (this.packages ??= workspacePackages(this.repo));
      const name = [...pkgs.keys()].filter((k) => spec === k || spec.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
      if (!name) return undefined; // a library from node_modules: not the app's own code
      const pkg = pkgs.get(name)!;
      base = spec === name ? path.join(pkg.dir, pkg.main) : path.join(pkg.dir, spec.slice(name.length + 1));
    }
    for (const ext of ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"]) {
      const f = base + ext;
      if (await stat(f).then((x) => x.isFile(), () => false)) return f;
    }
    return undefined;
  }
}

function importsOf(code: string): { names: string[]; spec: string }[] {
  const out: { names: string[]; spec: string }[] = [];
  for (const m of code.matchAll(/import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g)) {
    const names = [...(m[1] ? [m[1]] : []), ...(m[2] ?? "").split(",").map((x) => x.trim().split(/\s+as\s+/).pop()!.replace(/^type\s+/, "")).filter((x) => /^\w+$/.test(x))];
    if (names.length) out.push({ names, spec: m[3]! });
  }
  return out;
}

/** The repo's own packages (monorepo workspaces): name -> folder and entry file. */
async function workspacePackages(repo: string): Promise<Map<string, { dir: string; main: string }>> {
  const out = new Map<string, { dir: string; main: string }>();
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    if (entries.some((e) => e.isFile() && e.name === "package.json")) {
      const pkg = JSON.parse((await readFile(path.join(dir, "package.json"), "utf8").catch(() => "{}")) || "{}") as { name?: string; main?: string; types?: string };
      if (pkg.name && dir !== repo) out.set(pkg.name, { dir, main: pkg.types ?? pkg.main ?? "index" });
    }
    if (depth <= 0) return;
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && !["node_modules", "dist", "build", "out", "coverage"].includes(e.name)) await walk(path.join(dir, e.name), depth - 1);
  };
  await walk(repo, 3);
  return out;
}

/** Endpoint paths as they appear in code: "/api/documents/${id}/send" for /api/documents/:param/send. */
export function endpointPatterns(nodes: KbNode[]): { id: string; re: RegExp }[] {
  const out: { id: string; re: RegExp }[] = [];
  for (const n of nodes) {
    if (n.fm.type !== "Endpoint") continue;
    const p = routeOf(n);
    const segs = p.split("/").filter(Boolean);
    if (segs.filter((s) => !s.startsWith(":") && !s.startsWith("{")).length < 2) continue; // "/api/:param" says nothing
    const body = segs.map((s) => (s.startsWith(":") || s.startsWith("{") ? "[^'\"`/\\s?]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/");
    out.push({ id: n.fm.id, re: new RegExp(`['"\`]/${body}/?(?:\\?[^'"\`]*)?['"\`]`) });
  }
  return out;
}

export async function shapeOf(f: ShapeInput, nodes: KbNode[], byId: Map<string, KbNode>, src: SourceCache, patterns: { id: string; re: RegExp }[]): Promise<Shape> {
  const s: Shape = {
    id: f.id,
    title: f.title,
    summary: f.description,
    module: f.module,
    members: new Set(f.members),
    pages: new Set(),
    endpoints: new Set(),
    writes: new Set(),
    reads: new Set(),
    journeys: new Set(),
    signals: { write: false, read: false, navigate: false, form: false },
    kind: "display",
    because: "",
    navTitle: NAV_TITLE.test(f.title),
  };
  let navigates = false;
  for (const m of f.members) {
    const n = byId.get(m);
    if (!n) continue;
    if (n.fm.type === "Page") s.pages.add(m);
    if (n.fm.type === "Endpoint") s.endpoints.add(m);
    for (const e of n.fm.edges.calls ?? []) if (byId.get(e)?.fm.type === "Endpoint") s.endpoints.add(e);
    if ((n.fm.edges.navigates_to ?? []).length) navigates = true;
    const code = n.fm.type === "Endpoint" ? "" : await src.traced(n);
    if (code) {
      if (CODE_WRITE.test(code)) s.signals.write = true;
      if (CODE_FORM.test(code)) s.signals.form = true;
      if (CODE_READ.test(code)) s.signals.read = true;
      if (CODE_NAV.test(code)) s.signals.navigate = true;
      for (const p of patterns) if (p.re.test(code)) s.endpoints.add(p.id);
    }
  }
  for (const n of nodes) {
    if (n.fm.type === "Page" && (n.fm.edges.renders ?? []).some((c) => s.members.has(c))) s.pages.add(n.fm.id);
    if (n.fm.type === "Interaction" && (n.fm.edges.part_of ?? []).some((c) => s.members.has(c))) {
      for (const e of n.fm.edges.calls ?? []) s.endpoints.add(e);
      if ((n.fm.edges.navigates_to ?? []).length) navigates = true;
    }
  }
  for (const e of s.endpoints) {
    const n = byId.get(e);
    const method = String(n?.fm.attrs.method ?? "").toUpperCase();
    for (const t of n?.fm.edges.writes ?? []) s.writes.add(t);
    for (const t of n?.fm.edges.reads ?? []) s.reads.add(t);
    // an endpoint without read/write edges still says what it touches through its method
    if (!(n?.fm.edges.writes ?? []).length && WRITE_METHODS.has(method)) for (const t of n?.fm.edges.reads ?? []) s.writes.add(t);
  }
  for (const n of nodes) {
    if (n.fm.type !== "UserFlow" || n.fm.attrs.mode === "auto" || n.fm.origin !== "discovery.journeys") continue;
    if ((n.fm.edges.navigates_to ?? []).some((p) => s.pages.has(p)) || (n.fm.edges.calls ?? []).some((e) => s.endpoints.has(e))) s.journeys.add(n.fm.id);
  }
  if (navigates) s.signals.navigate = true;
  [s.kind, s.because] = kindOf(s, byId);
  return s;
}

function kindOf(s: Shape, byId: Map<string, KbNode>): [FeatureKind, string] {
  const eps = [...s.endpoints].map((e) => byId.get(e)).filter((n): n is KbNode => !!n);
  const routes = [...[...s.pages].map((p) => routeOf(byId.get(p))), ...eps.map(routeOf)].filter(Boolean);
  const method = (n: KbNode) => String(n.fm.attrs.method ?? "").toUpperCase();
  const writeEps = eps.filter((n) => WRITE_METHODS.has(method(n)) || (method(n) === "ANY" && s.signals.write));
  const readEps = eps.filter((n) => method(n) === "GET" || method(n) === "ANY");
  const members = [...s.members].map((m) => byId.get(m)).filter((n): n is KbNode => !!n);
  const hasUi = members.some((n) => n.fm.type !== "Endpoint");

  if (routes.length && routes.every((r) => TECH.test(r))) return ["technical", `only ${routes.slice(0, 2).join(", ")}`];
  if (!hasUi && eps.length && eps.every((n) => SYSTEMISH.test(routeOf(n)))) return ["system", `called by another system: ${eps.map(routeOf).slice(0, 2).join(", ")}`];
  const writes = writeEps.length > 0 || s.writes.size > 0 || s.signals.write || s.signals.form;
  const what = writeEps.length ? writeEps.map((n) => `${method(n)} ${routeOf(n)}`).slice(0, 2).join(", ") : s.signals.form ? "a form" : s.signals.write ? "its code saves data" : [...s.writes].join(", ");
  // access: the title says so, or it writes through an auth API (not a page that merely sits under /settings/password)
  if (writes && (ACCESS.test(s.title) || writeEps.some((n) => ACCESS.test(routeOf(n).replace(/[-_]?session\b/i, ""))))) return ["access", what];
  // a page often does several things: a title that reads ("View documents") picks the read when the code reads
  const reads = readEps.length > 0 || s.reads.size > 0 || s.signals.read;
  if (READ_TITLE.test(s.title) && reads) return ["read", readEps.length ? readEps.map((n) => `GET ${routeOf(n)}`).slice(0, 2).join(", ") : "its code loads data"];
  const verbEp = writeEps.find((n) => WORKFLOW_VERBS.has(routeOf(n).split("/").filter((x) => x && !x.startsWith(":")).pop()?.toLowerCase() ?? ""));
  if (verbEp) return ["workflow", `${method(verbEp)} ${routeOf(verbEp)}`];
  const statusful = [...s.writes].some((e) => ((byId.get(e)?.fm.attrs.fields as { name?: string }[] | undefined) ?? []).some((x) => /^(status|state)$/i.test(x.name ?? "")));
  if (writes && statusful && WORKFLOW_VERBS.has(s.title.split(/\s+/)[0]!.toLowerCase())) return ["workflow", `${what}; its data has a status`];
  if (writes) return ["change", what];
  if (reads) return ["read", readEps.length ? readEps.map((n) => `GET ${routeOf(n)}`).slice(0, 2).join(", ") : "its code loads data"];
  if (s.signals.navigate) return ["navigation", "it only leads to other pages"];
  return ["display", "no API, data or form"];
}

// ---------------------------------------------------------------------------- merges

export interface MergeCandidate {
  title: string;
  description: string;
  features: string[];
}

const MERGE_SYSTEM = `You tidy the list of features found in an existing application's code. Small tools split one user goal into pieces, and list screens that only lead somewhere as features.
Merge features into one when they serve ONE goal of ONE actor:
- actions on the same thing on the same screen ("Add a recipient", "Delete a recipient" -> "Manage recipients");
- steps of one task across screens ("Request password reset", "Reset password" -> "Reset a forgotten password");
- the same thing found twice ("Sign up", "Sign up for an account").
Features marked NOT A FEATURE (navigation, display) belong in the feature they are part of: merge them into it when there is one.
Do not merge different goals (uploading a document and signing it are two features). Do not merge a person's action with a system's.
Use only the feature ids given (in square brackets). Each feature in at most one merge. Leave features that are fine alone out of the answer.
Title: starts with a verb, plain words a business reader uses. description: 1-2 plain sentences.

Answer with JSON only:
{"merges":[{"title":"…","description":"…","features":["FEAT-…","FEAT-…"]}]}`;

const MERGE_CRITIC = `You review a proposed merge of features of an existing application into one feature.
You get the features, their kind, what each touches in the code, and how often recorded user sessions use them together.
Accept when they are one goal of one actor:
- actions on the same thing on the same screen are ONE feature (add, edit and delete recipients = "Manage recipients");
- steps of one task across screens are ONE feature (request a reset link, then set a new password);
- the same thing found twice is ONE feature.
Being implemented in separate files or endpoints is normal and is not a reason to reject. Few sessions are recorded: sessions that do not mention the parts are not evidence against.
Reject when they are separate goals a user would name separately (uploading a document and signing it), or when the title does not describe them.
Answer with JSON only: {"verdict":"accept"|"reject","why":"one short sentence"}`;

/** One line per feature for the merge prompt. No session data: a new recording must not change the prompt. */
export function describeShape(s: Shape, byId: Map<string, KbNode>): string {
  const title = (ids: Iterable<string>) => [...ids].map((i) => routeOf(byId.get(i)) || byId.get(i)?.fm.title || i);
  const eps = [...s.endpoints].map((e) => `${String(byId.get(e)?.fm.attrs.method ?? "").toUpperCase()} ${routeOf(byId.get(e))}`.trim());
  const parts = [
    NOT_A_FEATURE.has(s.kind) ? `NOT A FEATURE: ${s.kind}` : s.navTitle ? `${s.kind}, but its title only opens or shows something: probably part of another feature` : s.kind,
    s.module ? `module ${byId.get(s.module)?.fm.title ?? s.module}` : "",
    s.pages.size ? `screens ${title(s.pages).join(", ")}` : "",
    eps.length ? `APIs ${eps.join(", ")}` : "",
    s.writes.size || s.reads.size ? `data ${[...new Set([...s.writes, ...s.reads])].map((e) => byId.get(e)?.fm.title ?? e).join(", ")}` : "",
  ].filter(Boolean);
  return `[${s.id}] "${s.title}" (${parts.join("; ")})${s.summary ? ` - ${s.summary.replace(/\s+/g, " ").slice(0, 160)}` : ""}`;
}

export interface MergeVerdict {
  features: string[];
  dropped: string[];
  ties: string[];
  /** Recorded sessions that used any of the features, and those that used two or more of them. */
  sessions: { any: number; together: number };
}

const shared = <T>(a: Set<T>, b: Set<T>) => [...a].filter((x) => b.has(x));

/** Why two features belong together in the code, or undefined. */
export function mergeTie(a: Shape, b: Shape, adjacency: Map<string, Set<string>>, near: (x: string, y: string, adj: Map<string, Set<string>>, d: number) => boolean, byId: Map<string, KbNode>): string | undefined {
  const name = (i: string) => routeOf(byId.get(i)) || byId.get(i)?.fm.title || i;
  const m = shared(a.members, b.members);
  if (m.length) return `same part ${name(m[0]!)}`;
  const api = shared(a.endpoints, b.endpoints);
  if (api.length) return `same API ${name(api[0]!)}`;
  const pg = shared(a.pages, b.pages);
  if (pg.length) return `same screen ${name(pg[0]!)}`;
  const ent = shared(new Set([...a.writes, ...a.reads]), new Set([...b.writes, ...b.reads]));
  if (ent.length && (a.writes.size || b.writes.size)) return `same data ${name(ent[0]!)}`;
  for (const x of a.members) for (const y of b.members) if (near(x, y, adjacency, 2)) return `linked parts ${name(x)} / ${name(y)}`;
  return undefined;
}

const USER_KINDS = new Set<FeatureKind>(["access", "workflow", "change", "read"]);
const VAGUE = new Set(["view", "views", "manage", "list", "show", "page", "pages", "data", "information", "details", "user", "users", "system", "with", "from", "into", "their", "your", "this", "that", "account"]);

export function judgeMerge(
  m: MergeCandidate,
  shapes: Map<string, Shape>,
  adjacency: Map<string, Set<string>>,
  near: (x: string, y: string, adj: Map<string, Set<string>>, d: number) => boolean,
  byId: Map<string, KbNode>,
): MergeVerdict | { why: string } {
  const ids = [...new Set(m.features)].filter((f) => shapes.has(f));
  if (ids.length < 2) return { why: `names fewer than 2 known features (${m.features.slice(0, 3).join(", ")})` };
  const kinds = ids.map((i) => shapes.get(i)!.kind);
  if (kinds.includes("system") && kinds.some((k) => USER_KINDS.has(k))) return { why: "mixes a system action with a person's" };
  const ties = new Map<string, string>();
  for (const a of ids)
    for (const b of ids) {
      if (a >= b) continue;
      const t = mergeTie(shapes.get(a)!, shapes.get(b)!, adjacency, near, byId);
      if (t) {
        ties.set(`${a}|${b}`, t);
      }
    }
  const tied = ids.filter((i) => ids.some((j) => j !== i && ties.has(i < j ? `${i}|${j}` : `${j}|${i}`)));
  if (tied.length < 2) return { why: "its features share no screen, API, data or linked parts" };
  const dropped = ids.filter((i) => !tied.includes(i));
  if (tied.every((i) => NOT_A_FEATURE.has(shapes.get(i)!.kind))) return { why: "none of its parts is a feature (navigation or display only)" };
  // sessions: both used in recorded sessions, never in the same one, argues against one goal
  const used = tied.filter((i) => shapes.get(i)!.journeys.size);
  const any = new Set(tied.flatMap((i) => [...shapes.get(i)!.journeys]));
  const together = [...any].filter((j) => tied.filter((i) => shapes.get(i)!.journeys.has(j)).length >= 2).length;
  if (used.length >= 2 && !together) return { why: `used in ${any.size} recorded session(s), but never in the same one` };
  // the title must say something its features say
  const text = tied.map((i) => `${shapes.get(i)!.title} ${shapes.get(i)!.summary}`).join(" ").toLowerCase();
  const words = m.title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !VAGUE.has(w));
  if (words.length && !words.some((w) => text.includes(w.slice(0, Math.max(4, w.length - 3))))) return { why: `the title's words do not appear in its features (${m.title})` };
  return { features: tied.sort(), dropped, ties: [...ties.values()], sessions: { any: any.size, together } };
}

export function parseMerges(raw: string): MergeCandidate[] {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return jsonList(raw, "merges")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({ title: str(x.title), description: str(x.description), features: Array.isArray(x.features) ? x.features.map(str).filter(Boolean) : [] }))
    .filter((x) => x.title && x.features.length);
}

async function cachedAsk<T>(llm: LlmProvider, system: string, prompt: string, dir: string, prefix: string, parse: (raw: string) => T): Promise<T> {
  const key = createHash("sha1").update(`${REFINE_PROMPT_VERSION}\n${cacheId(llm)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `${prefix}-${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as T;
  const out = parse(await llm.complete({ system, prompt, maxTokens: 3000 }));
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(out, null, 2));
  return out;
}

export function askMerges(llm: LlmProvider, lines: string[], dir: string): Promise<MergeCandidate[]> {
  return cachedAsk(llm, MERGE_SYSTEM, `Features:\n${lines.join("\n")}`, dir, "merge", parseMerges);
}

/** The critic sees code ties and session counts; its answer is cached by the merge alone, so new sessions re-ask it. */
export function askMergeCritic(llm: LlmProvider, m: MergeCandidate, v: MergeVerdict, shapes: Map<string, Shape>, byId: Map<string, KbNode>, dir: string): Promise<{ verdict: string; why: string }> {
  const prompt = [
    `Proposed feature: "${m.title}" - ${m.description}`,
    `Its parts:\n${v.features.map((f) => `- ${describeShape(shapes.get(f)!, byId)}`).join("\n")}`,
    `Shared in the code: ${v.ties.join("; ") || "nothing"}`,
    `Recorded sessions: ${v.sessions.any ? `${v.sessions.together} of ${v.sessions.any} that used one part used another` : "none use them yet"}`,
  ].join("\n\n");
  return cachedAsk(llm, MERGE_CRITIC, prompt, dir, "mergec", (raw) => {
    const m = raw.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
    try {
      const j = JSON.parse(m?.[0] ?? "{}") as { verdict?: string; why?: string };
      return { verdict: /reject/i.test(String(j.verdict)) ? "reject" : "accept", why: String(j.why ?? "").slice(0, 200) };
    } catch {
      return { verdict: /"?verdict"?\s*:\s*"?reject/i.test(raw) ? "reject" : "accept", why: "" };
    }
  });
}

export function summaryText(n: KbNode | undefined): string {
  const s = n ? getAutoBlock(n.body, "summary") : undefined;
  return s && s !== SUMMARY_PLACEHOLDER ? s.replace(/\s+/g, " ").trim() : "";
}
