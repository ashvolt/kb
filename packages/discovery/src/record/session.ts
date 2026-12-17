/**
 * Recorded sessions (`kbx record`): what a person (or the autopilot, or a journey test) did in the
 * running app, as a scrubbed, deterministic file: `<dir>/<date>-<slug>/<slug>.kbx-session.json`.
 *
 * Kept: which element was used (label, role, test id, form control, a short selector), route
 * templates, page titles, and per API call its method, route template, status and duration.
 * Never kept: typed or selected values, file names, request or response bodies, headers, cookies,
 * hosts (except the base URL's origin when it is local), query strings.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { scrubPath } from "../journeys/steps.js";

export const SESSION_VERSION = 1;
export const SESSION_SUFFIX = ".kbx-session.json";

export interface SessionTarget {
  label?: string;
  role?: string;
  testId?: string;
  /** Form control name (formcontrolname, ng-reflect-name, name). */
  control?: string;
  selector?: string;
  tag?: string;
  /** A password or payment field: its identity is kept, nothing else. */
  sensitive?: true;
}

export interface CallInfo {
  method: string;
  /** Route template (ids, emails and tokens are :param; no host, no query). */
  path: string;
  status?: number;
  /** ms from Start. */
  startT: number;
  durationMs?: number;
  /** Why it failed (net::ERR_…, "blocked"), when it did. */
  failed?: string;
}

export type SessionStepKind = "open" | "see" | "click" | "fill" | "check" | "select" | "submit";

export interface SessionStep {
  n: number;
  kind: SessionStepKind;
  /** ms from Start. */
  t: number;
  /** open / see: the route template. */
  path?: string;
  /** open / see: the page title and first heading, as screen labels. */
  title?: string;
  heading?: string;
  target?: SessionTarget;
  /** Screenshot after the step settled, relative to the session folder. */
  shot?: string;
  /** API calls this step caused. */
  calls?: CallInfo[];
  /** Messages the app showed after the step (toasts, alerts), emails and long numbers scrubbed. */
  shows?: string[];
}

export interface BackgroundCall {
  method: string;
  path: string;
  status?: number;
  count: number;
  p95Ms?: number;
}

export interface RecordedSession {
  kbxSession: 1;
  title: string;
  /** manual: a person clicked; auto: the autopilot walked it; test: a journey test run. */
  mode: "manual" | "auto" | "test";
  role?: string;
  /** Origin only, and only for local or test environments. */
  baseUrl?: string;
  startedAt: string;
  durationMs: number;
  kbxVersion?: string;
  marks: { atStep: number; label: string }[];
  steps: SessionStep[];
  /** Calls no step caused (polling, prefetch), by method and route. */
  background: BackgroundCall[];
  /** Autopilot: pages it could not reach, and why. */
  unreached?: { path: string; why: string }[];
  /** Module the autopilot walked. */
  module?: string;
}

// ---------------------------------------------------------------- building a session from raw capture

/** What the page script reports (times are epoch ms). */
export interface RawEvent {
  kind: "click" | "fill" | "check" | "select" | "submit" | "route" | "message";
  /** message: what the app showed (a toast, an alert). */
  text?: string;
  t: number;
  target?: SessionTarget & Record<string, unknown>;
  /** route: location.pathname (scrubbed here). */
  path?: string;
  title?: string;
  heading?: string;
}

/** A request seen by the browser (times are epoch ms). */
export interface RawCall {
  method: string;
  url: string;
  resourceType: string;
  t: number;
  durationMs?: number;
  status?: number;
  failed?: string;
}

export interface BuildOptions {
  title: string;
  mode?: RecordedSession["mode"];
  role?: string;
  baseUrl: string;
  /** Other origins the app's API lives on. Local origins (localhost, 127.0.0.1) always count. */
  apiOrigins?: string[];
  startedAt: number;
  stoppedAt: number;
  events: RawEvent[];
  calls: RawCall[];
  marks?: { t: number; label: string }[];
  /** Event index -> screenshot path in the session folder. */
  shots?: Map<number, string>;
  /** A call belongs to the last step when it starts within this many ms of it (default 1500). */
  correlateMs?: number;
  kbxVersion?: string;
  unreached?: { path: string; why: string }[];
  module?: string;
  /** Keep the base URL even when it is not local (record.keepBaseUrl). */
  keepBaseUrl?: boolean;
}

/** The framework's own page-data and dev requests (Next.js, Nuxt, Vite, webpack): not the app's API. */
const FRAMEWORK = /^\/(_next|_nuxt|__nextjs|@vite|@fs|__vite|sockjs-node|__webpack_hmr)\b/;
const ASSET = /\.(m?js|css|map|png|jpe?g|gif|svg|ico|woff2?|ttf|otf|eot|webp|avif|mp4|webm|mp3|wasm|txt|html?)$/i;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i;
const TARGET_KEYS = ["label", "role", "testId", "control", "selector", "tag"] as const;

const clip = (s: unknown, n = 80) => (typeof s === "string" && s.trim() ? s.replace(/\s+/g, " ").trim().slice(0, n) : undefined);

/** Only the known fields of a target, trimmed. Whatever else the page sent is dropped. */
export function cleanTarget(t: RawEvent["target"]): SessionTarget | undefined {
  if (!t) return undefined;
  const out: SessionTarget = {};
  for (const k of TARGET_KEYS) {
    const v = clip(t[k], k === "selector" ? 120 : 80);
    if (v) out[k] = v;
  }
  if (t.sensitive) out.sensitive = true;
  return Object.keys(out).length ? out : undefined;
}

function isLocalOrigin(origin: string): boolean {
  try {
    return LOCAL.test(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/** The request is an API call of the app: fetch/xhr to its own origin, a configured API origin or a local one. */
function apiCall(c: RawCall, allowed: Set<string>): { method: string; path: string } | undefined {
  if (!/^(fetch|xhr|eventsource)$/.test(c.resourceType)) return undefined;
  let u: URL;
  try {
    u = new URL(c.url);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(u.protocol)) return undefined;
  if (!allowed.has(u.origin) && !LOCAL.test(u.hostname)) return undefined;
  if (ASSET.test(u.pathname) || FRAMEWORK.test(u.pathname)) return undefined;
  return { method: c.method.toUpperCase(), path: scrubPath(u.pathname) };
}

const p95 = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
};

/**
 * Turn raw capture into a session: steps from the page's events (route changes become open / see,
 * repeated fills of one field collapse), each API call attached to the step that caused it (it
 * started within `correlateMs` after the step and before the next one), the rest as background.
 */
export function buildSession(o: BuildOptions): RecordedSession {
  const correlate = o.correlateMs ?? 1500;
  const rel = (t: number) => Math.max(0, Math.round(t - o.startedAt));
  const base = new URL(o.baseUrl);
  const allowed = new Set([base.origin, ...(o.apiOrigins ?? []).map((x) => new URL(x).origin)]);

  // ---- steps
  const evs = o.events.map((e, i) => ({ e, i })).filter(({ e }) => e.t >= o.startedAt - 50 && e.t <= o.stoppedAt + 50).sort((a, b) => a.e.t - b.e.t || a.i - b.i);
  const steps: (SessionStep & { at: number; ev: number })[] = [];
  for (const { e, i } of evs) {
    const prev = steps[steps.length - 1];
    if (e.kind === "message") {
      // to the step it answered: shown within a few seconds of it
      const text = clip(e.text?.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>").replace(/\d{4,}/g, "#"), 120);
      if (prev && text && e.t - prev.at <= correlate * 3 && !(prev.shows ?? []).includes(text)) (prev.shows ??= []).push(text);
      continue;
    }
    if (e.kind === "route") {
      if (!e.path) continue;
      const p = scrubPath(e.path);
      // the same screen reported twice (full load + init script, replaceState): keep the first, fill in labels
      const lastScreen = [...steps].reverse().find((s) => s.kind === "open" || s.kind === "see");
      if (lastScreen?.path === p && (prev === lastScreen || e.t - lastScreen.at < 1000)) {
        lastScreen.title ??= clip(e.title);
        lastScreen.heading ??= clip(e.heading);
        if (!lastScreen.shot && o.shots?.has(i)) lastScreen.shot = o.shots.get(i);
        continue;
      }
      const s: SessionStep & { at: number; ev: number } = { n: 0, kind: lastScreen ? "see" : "open", t: rel(e.t), path: p, at: e.t, ev: i };
      const title = clip(e.title);
      const heading = clip(e.heading);
      if (title) s.title = title;
      if (heading) s.heading = heading;
      if (o.shots?.has(i)) s.shot = o.shots.get(i);
      steps.push(s);
      continue;
    }
    const target = cleanTarget(e.target);
    // one fill per field: typing, then changing the same field again, is one step
    if (e.kind === "fill" && prev?.kind === "fill" && JSON.stringify(prev.target) === JSON.stringify(target)) continue;
    // a click on a submit button followed by the form's submit is one step: keep the submit, with the button's name
    if (e.kind === "submit" && prev?.kind === "click" && e.t - prev.at < 300) {
      prev.kind = "submit";
      if (!prev.shot && o.shots?.has(i)) prev.shot = o.shots.get(i);
      continue;
    }
    const s: SessionStep & { at: number; ev: number } = { n: 0, kind: e.kind, t: rel(e.t), at: e.t, ev: i };
    if (target) s.target = target;
    if (o.shots?.has(i)) s.shot = o.shots.get(i);
    steps.push(s);
  }
  if (!steps.length || (steps[0]!.kind !== "open" && steps[0]!.kind !== "see")) {
    // the screen the recording started on
    const first = o.events.find((e) => e.kind === "route" && e.path);
    if (first) steps.unshift({ n: 0, kind: "open", t: 0, path: scrubPath(first.path!), ...(clip(first.title) ? { title: clip(first.title) } : {}), at: o.startedAt, ev: -1 });
  } else steps[0]!.kind = "open";
  steps.forEach((s, i) => (s.n = i + 1));

  // ---- calls: to the step that caused them, or background
  const bg = new Map<string, { method: string; path: string; statuses: number[]; ms: number[]; count: number }>();
  // calls before Start count only to recognise polling; they are never written
  const every = o.calls
    .map((c) => ({ c, api: apiCall(c, allowed) }))
    .filter((x): x is { c: RawCall; api: { method: string; path: string } } => !!x.api)
    .sort((a, b) => a.c.t - b.c.t);
  const calls = every.filter(({ c }) => c.t >= o.startedAt && c.t <= o.stoppedAt);
  const ownerOf = (c: RawCall) => {
    for (let k = steps.length - 1; k >= 0; k--) {
      const s = steps[k]!;
      if (s.at > c.t) continue;
      const next = steps[k + 1];
      return c.t - s.at <= correlate && (!next || c.t < next.at) ? s : undefined;
    }
    return undefined;
  };
  // polling: a call that repeats at a steady pace, or repeats and also happens when no step could
  // have caused it, is background everywhere
  const seen = new Map<string, { ts: number[]; loose: number }>();
  for (const { c, api } of every) {
    const k = `${api.method} ${api.path}`;
    const x = seen.get(k) ?? seen.set(k, { ts: [], loose: 0 }).get(k)!;
    x.ts.push(c.t);
    if (c.t >= o.startedAt && c.t <= o.stoppedAt && !ownerOf(c)) x.loose++;
  }
  const steady = (ts: number[]) => {
    if (ts.length < 3) return false;
    const d = ts.slice(1).map((t, i) => t - ts[i]!);
    const mean = d.reduce((a, b) => a + b, 0) / d.length;
    const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
    return mean > 0 && sd / mean < 0.3;
  };
  const polling = new Set([...seen].filter(([, x]) => (x.ts.length >= 3 && x.loose >= 1) || steady(x.ts)).map(([k]) => k));
  for (const { c, api } of calls) {
    const owner = polling.has(`${api.method} ${api.path}`) ? undefined : ownerOf(c);
    if (owner) {
      const info: CallInfo = { method: api.method, path: api.path, startT: rel(c.t) };
      if (c.status !== undefined && c.status > 0) info.status = c.status;
      if (c.durationMs !== undefined && c.durationMs >= 0) info.durationMs = Math.round(c.durationMs);
      if (c.failed) info.failed = clip(c.failed, 60);
      (owner.calls ??= []).push(info);
    } else {
      const k = `${api.method} ${api.path}`;
      const b = bg.get(k) ?? bg.set(k, { ...api, statuses: [], ms: [], count: 0 }).get(k)!;
      b.count++;
      if (c.status) b.statuses.push(c.status);
      if (c.durationMs !== undefined && c.durationMs >= 0) b.ms.push(Math.round(c.durationMs));
    }
  }
  const background: BackgroundCall[] = [...bg.values()]
    .map((b) => {
      const x: BackgroundCall = { method: b.method, path: b.path, count: b.count };
      const st = b.statuses[b.statuses.length - 1];
      if (st) x.status = st;
      const q = p95(b.ms);
      if (q !== undefined) x.p95Ms = q;
      return x;
    })
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

  const marks = (o.marks ?? [])
    .map((m) => ({ atStep: steps.find((s) => s.at >= m.t)?.n ?? steps.length + 1, label: clip(m.label, 120) ?? "" }))
    .filter((m) => m.label);

  const session: RecordedSession = {
    kbxSession: SESSION_VERSION,
    title: clip(o.title, 120) ?? "Recorded session",
    mode: o.mode ?? "manual",
    startedAt: new Date(o.startedAt).toISOString(),
    durationMs: Math.max(0, Math.round(o.stoppedAt - o.startedAt)),
    marks,
    steps: steps.map(({ at: _a, ev: _e, ...s }) => s),
    background,
  };
  if (o.role) session.role = o.role;
  if (o.keepBaseUrl || isLocalOrigin(base.origin)) session.baseUrl = base.origin;
  if (o.kbxVersion) session.kbxVersion = o.kbxVersion;
  // route templates from the KB (/reports/:reportId): kept as written; anything else is scrubbed
  // unreached paths are the KB's own route templates (/documents/:id, /404): kept as written
  if (o.unreached?.length) session.unreached = o.unreached.map((u) => ({ path: clip(u.path, 200)!, why: clip(u.why, 160) ?? "" }));
  if (o.module) session.module = o.module;
  return session;
}

// ---------------------------------------------------------------- files

/** JSON with sorted keys: the same session always gives the same bytes. */
export function canonicalJson(v: unknown): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(sort) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, sort((x as Record<string, unknown>)[k])])) : x;
  return JSON.stringify(sort(v), null, 2) + "\n";
}

export const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "session";

/** A new, unused folder for a session: <dir>/<yyyy-mm-dd>-<slug>[-n]. */
export function newSessionDir(dir: string, title: string, at = new Date()): string {
  const base = `${at.toISOString().slice(0, 10)}-${slugOf(title)}`;
  let name = base;
  for (let i = 2; existsSync(path.join(dir, name)); i++) name = `${base}-${i}`;
  return path.join(dir, name);
}

export async function writeSession(sessionDir: string, s: RecordedSession): Promise<string> {
  await mkdir(sessionDir, { recursive: true });
  const file = path.join(sessionDir, `${slugOf(s.title)}${SESSION_SUFFIX}`);
  await writeFile(file, canonicalJson(s), "utf8");
  return file;
}

export function parseSessionJson(text: string): RecordedSession {
  const s = JSON.parse(text) as RecordedSession;
  if (s?.kbxSession !== SESSION_VERSION) throw new Error(`not a kbx session (kbxSession: ${String((s as { kbxSession?: unknown })?.kbxSession)})`);
  if (!Array.isArray(s.steps)) throw new Error("a session needs steps");
  return { ...s, marks: s.marks ?? [], background: s.background ?? [], mode: s.mode ?? "manual" };
}

export async function readSession(file: string): Promise<RecordedSession> {
  return parseSessionJson(await readFile(file, "utf8"));
}

export interface SessionListing {
  /** Folder name, e.g. 2026-12-17-create-project. */
  name: string;
  dir: string;
  file: string;
  session?: RecordedSession;
  error?: string;
  /** Raw artefacts kept next to it. */
  raw: { trace: boolean; har: boolean; video: boolean };
}

/** The sessions in a recordings folder, newest first. */
export async function listSessions(dir: string): Promise<SessionListing[]> {
  if (!existsSync(dir)) return [];
  const out: SessionListing[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sdir = path.join(dir, e.name);
    const files = await readdir(sdir);
    const f = files.find((x) => x.endsWith(SESSION_SUFFIX));
    if (!f) continue;
    const rawDir = path.join(sdir, "raw");
    const raws = existsSync(rawDir) ? await readdir(rawDir) : [];
    const item: SessionListing = {
      name: e.name,
      dir: sdir,
      file: path.join(sdir, f),
      raw: { trace: raws.includes("trace.zip"), har: raws.includes("session.har"), video: raws.some((x) => x.endsWith(".webm")) },
    };
    try {
      item.session = await readSession(item.file);
    } catch (err) {
      item.error = (err as Error).message;
    }
    out.push(item);
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}
