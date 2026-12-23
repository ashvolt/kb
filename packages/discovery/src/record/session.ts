/**
 * Recorded sessions (`kbx record`): what a person (or the autopilot, or a journey test) did in the
 * running app, as a scrubbed, deterministic file: `<dir>/<date>-<slug>/<slug>.kbx-session.json`.
 *
 * Kept: which element was used (label, role, test id, form control, a short selector), route
 * templates, page titles, and per API call its method, route template, status and duration.
 * Values (typed, chosen, filled in by the app) are kept masked, request and response bodies as field
 * names and types. Never kept: headers, cookies, hosts (except the base URL's origin when it is local).
 * The real values and bodies go to `raw/details.json` next to it, which stays on this machine.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { scrubPath } from "../journeys/steps.js";
import { perfOf } from "./perf.js";
import { DataWords, fieldsOf, isSensitiveName, localBody, maskValue } from "./mask.js";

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
  /**
   * Where on the screen it happened, outermost first: a dialog, the open tab, the stepper's current step, a form,
   * the menu, a named part (landmark or card). Names are the app's words, masked when they look like data.
   */
  within?: { kind: string; name?: string }[];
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
  /** Names of the query parameters. */
  query?: string[];
  /** Fields sent and returned, with their types ("items[].id: number"). Never their values. */
  sends?: string[];
  returns?: string[];
}

/** Something that changed on the screen after a step. */
export interface UiChange {
  what: "dialog-open" | "dialog-close" | "field-error" | "filled" | "rows" | "enabled" | "disabled";
  /** The dialog, field, table or button. */
  name?: string;
  /** filled: what the app put in the field (masked unless it is one of the app's own choices). */
  value?: string;
  /** field-error: the message. */
  text?: string;
  /** rows: how many there were (absent: the table just appeared) and are. */
  from?: number;
  to?: number;
  /** The tab it happened in, when that is not the step's own. */
  tab?: number;
}

/** How fast the screen answered a step, as the browser measured it (kbx sla). Times in ms. */
export interface StepPerf {
  /** From the step until the screen stopped changing: its calls answered and drawn. */
  readyMs?: number;
  /** The screen was still changing when the next step came (or after 15 s): readyMs is the least it took. */
  busy?: true;
  /** A full page load, from its start: first byte, first paint, largest paint, document ready, loaded. */
  load?: { ttfbMs?: number; fcpMs?: number; lcpMs?: number; domMs?: number; loadMs?: number };
  /** Moments the page's script kept the browser busy (over 50 ms each). */
  longTasks?: { count: number; totalMs: number; longestMs: number };
  /** How much the screen moved by itself (cumulative layout shift; 0.1 is noticeable). */
  shift?: number;
  /** Files downloaded (scripts, styles, images, fonts): how many, how big, and the slowest. */
  downloads?: { count: number; bytes: number; slowest?: { file: string; kind?: string; ms: number; bytes: number } };
}

export type SessionStepKind = "open" | "see" | "click" | "dblclick" | "fill" | "check" | "select" | "press" | "submit";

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
  /** Messages the app showed after the step (toasts, alerts), data in them masked. */
  shows?: string[];
  /** fill, select, check: what was entered or chosen (typed text is masked). */
  value?: string;
  /** press: the key. submit: "Enter" when it was sent with the keyboard. */
  key?: string;
  /** What changed on the screen after the step. */
  ui?: UiChange[];
  /** The browser tab (1 is the first), when the session used more than one. */
  tab?: number;
  /** see: the screen opened in a new tab. */
  opened?: true;
  /** see: the person went to a tab that was already open. */
  switched?: true;
  /** see, with switched: the tab they closed to get there. */
  closed?: number;
  /** see: another site, by name only. Nothing done there is recorded. */
  site?: string;
  /** How fast the screen answered (recordings made with kbx 2.3 and later). */
  perf?: StepPerf;
}

/** The real values of a session, on the machine that recorded it only. */
export interface SessionDetails {
  kbxDetails: 1;
  steps: { n: number; label?: string; title?: string; heading?: string; value?: string; shows?: string[]; ui?: UiChange[] }[];
  /** Calls the steps caused, in order. Passwords and payment fields are taken out. */
  calls: { step: number; method: string; url: string; status?: number; startT: number; request?: unknown; response?: unknown }[];
}
export const DETAILS_FILE = "details.json";

/** A page the autopilot walked: where its part of the session starts, and what it tried there. */
export interface WalkedPage {
  /** The page's id in the KB. */
  page: string;
  /** all: the whole page; rest: only actions not tried before; helper: only to find an id for another page; miss: it did not come up. */
  how: "all" | "rest" | "helper" | "miss";
  /** ms from Start. */
  from: number;
  /** Not stopped halfway. */
  done: boolean;
  /** Actions clicked, and those not found on the page (their ids). */
  clicked: string[];
  absent: string[];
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
  /** `code`: the page's fingerprint at that time. */
  unreached?: { path: string; why: string; page?: string; code?: string }[];
  /** Module the autopilot walked. */
  module?: string;
  /** Autopilot: the pages walked, in order. */
  walk?: WalkedPage[];
  /** A fingerprint of the code behind each page when this was recorded (codePrints). */
  code?: Record<string, string>;
}

// ---------------------------------------------------------------- building a session from raw capture

/** What the page script reports (times are epoch ms). */
export interface RawEvent {
  kind: "click" | "dblclick" | "fill" | "check" | "select" | "press" | "submit" | "route" | "message" | "value" | "ui" | "perf";
  /** perf: what the browser measured (times are epoch ms). */
  items?: PerfItem[];
  /** message: what the app showed (a toast, an alert). */
  text?: string;
  t: number;
  target?: SessionTarget & Record<string, unknown>;
  /** route: location.pathname (scrubbed here). */
  path?: string;
  title?: string;
  heading?: string;
  /** fill, value: which field on which page load (typed text follows its fill as a "value"). */
  fid?: string;
  value?: string;
  valueType?: "text" | "choice" | "file";
  key?: string;
  /** ui: what changed on the screen. */
  ui?: UiChange & { valueType?: string };
  /** The tab it came from. */
  tab?: number;
  /** route: see SessionStep. */
  opened?: boolean;
  switched?: boolean;
  closed?: number;
  site?: string;
}

/** One thing the browser measured: a screen change, a long task, a layout shift, a paint, a file, a page load. */
export interface PerfItem {
  type: "change" | "long" | "shift" | "fcp" | "lcp" | "res" | "nav";
  t: number;
  ms?: number;
  v?: number;
  bytes?: number;
  kind?: string;
  url?: string;
  ttfb?: number;
  dcl?: number;
  load?: number;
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
  tab?: number;
  /** Parsed bodies (JSON or form fields). */
  request?: unknown;
  response?: unknown;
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
  unreached?: RecordedSession["unreached"];
  module?: string;
  walk?: WalkedPage[];
  code?: Record<string, string>;
  /** Keep the base URL even when it is not local (record.keepBaseUrl). */
  keepBaseUrl?: boolean;
  /** Tells data from the app's own words; what the calls returned and the person typed is added to it. */
  words?: DataWords;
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
  if (t.sensitive || (isSensitiveName(out.control) && /^(input|textarea)$/.test(out.tag ?? "input"))) out.sensitive = true;
  const within = Array.isArray(t.within)
    ? (t.within as { kind?: unknown; name?: unknown }[])
        .filter((w) => typeof w?.kind === "string" && /^(dialog|tab|form|nav|header|side|part|step)$/.test(w.kind))
        .slice(0, 6)
        .map((w) => ({ kind: w.kind as string, ...(typeof w.name === "string" && clip(w.name, 80) ? { name: clip(w.name, 80)! } : {}) }))
    : [];
  if (within.length) out.within = within;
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
  return buildRecording(o).session;
}

const UI_KINDS = new Set(["dialog-open", "dialog-close", "field-error", "filled", "rows", "enabled", "disabled"]);
const MAX_UI = 25;

/** The session (masked) and its real values, for the details file on this machine. */
export function buildRecording(o: BuildOptions): { session: RecordedSession; details: SessionDetails } {
  const correlate = o.correlateMs ?? 1500;
  const rel = (t: number) => Math.max(0, Math.round(t - o.startedAt));
  const base = new URL(o.baseUrl);
  const allowed = new Set([base.origin, ...(o.apiOrigins ?? []).map((x) => new URL(x).origin)]);

  // ---- steps
  const evs = o.events.map((e, i) => ({ e, i })).filter(({ e }) => e.t >= o.startedAt - 50 && e.t <= o.stoppedAt + 50).sort((a, b) => a.e.t - b.e.t || a.i - b.i);
  // steps hold real values until the end, where they are split into the session and the details
  type Step = SessionStep & { at: number; ev: number; fid?: string; valueType?: string; row?: boolean };
  const steps: Step[] = [];
  const changes: { at: number; tab?: number; ui: UiChange & { valueType?: string } }[] = [];
  const sameTab = (a: number | undefined, b: number | undefined) => a === undefined || b === undefined || a === b;
  const words = o.words ?? new DataWords();
  const perfs: (PerfItem & { tab?: number })[] = [];
  for (const { e, i } of evs) {
    let prev = steps[steps.length - 1];
    if (e.kind === "perf") {
      for (const x of Array.isArray(e.items) ? e.items : []) if (x && typeof x.t === "number" && typeof x.type === "string") perfs.push({ ...x, ...(e.tab ? { tab: e.tab } : {}) });
      continue;
    }
    if (e.kind === "message") {
      // to the step it answered: shown within a few seconds of it, in its own tab if it can be
      const text = clip(e.text, 120);
      const own = [...steps].reverse().find((s) => sameTab(s.tab, e.tab));
      if (own && e.t - own.at <= correlate * 3) prev = own;
      if (prev && text && e.t - prev.at <= correlate * 3 && !(prev.shows ?? []).includes(text)) (prev.shows ??= []).push(text);
      continue;
    }
    if (e.kind === "value") {
      // what was typed in a field, for its latest fill
      const s = [...steps].reverse().find((x) => x.kind === "fill" && x.fid && x.fid === e.fid);
      if (s && !s.target?.sensitive && typeof e.value === "string") (s.value = e.value.slice(0, 2000)), (s.valueType = e.valueType);
      continue;
    }
    if (e.kind === "ui") {
      if (e.ui && UI_KINDS.has(e.ui.what)) changes.push({ at: e.t, ...(e.tab ? { tab: e.tab } : {}), ui: e.ui });
      continue;
    }
    if (e.kind === "route") {
      if (!e.path && !e.site) continue;
      const p = e.site ? undefined : scrubPath(e.path!);
      const site = e.site ? clip(e.site, 100) : undefined;
      // the same screen reported twice (full load + init script, replaceState): keep the first, fill in labels
      const lastScreen = [...steps].reverse().find((s) => (s.kind === "open" || s.kind === "see") && sameTab(s.tab, e.tab));
      if (lastScreen && !e.switched && !e.opened && lastScreen.path === p && lastScreen.site === site && (prev === lastScreen || e.t - lastScreen.at < 1000)) {
        lastScreen.title ??= clip(e.title);
        lastScreen.heading ??= clip(e.heading);
        if (!lastScreen.shot && o.shots?.has(i)) lastScreen.shot = o.shots.get(i);
        continue;
      }
      const s: Step = { n: 0, kind: steps.some((x) => x.kind === "open" || x.kind === "see") ? "see" : "open", t: rel(e.t), at: e.t, ev: i };
      if (p) s.path = p;
      if (site) s.site = site;
      if (e.tab) s.tab = e.tab;
      if (e.opened) s.opened = true;
      if (e.switched) s.switched = true;
      if (e.closed) s.closed = e.closed;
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
    if (e.kind === "fill" && prev?.kind === "fill" && sameTab(prev.tab, e.tab) && JSON.stringify(prev.target) === JSON.stringify(target)) continue;
    // a click on a submit button followed by the form's submit is one step: keep the submit, with the button's name
    if (e.kind === "submit" && prev?.kind === "click" && e.t - prev.at < 300) {
      prev.kind = "submit";
      if (!prev.shot && o.shots?.has(i)) prev.shot = o.shots.get(i);
      // Enter in a field clicks the form's button by itself
      const before = steps[steps.length - 2];
      if (before?.kind === "press" && prev.at - before.at < 300) steps.splice(steps.length - 2, 1), (prev.key = before.key);
      continue;
    }
    // a double-click is reported after its two clicks
    let shot: string | undefined;
    if (e.kind === "dblclick")
      for (let k = 0; k < 2; k++) {
        const c = steps[steps.length - 1];
        if (c?.kind !== "click" || e.t - c.at > 1000 || JSON.stringify(c.target) !== JSON.stringify(target)) break;
        shot ??= c.shot;
        steps.pop();
      }
    const s: Step = { n: 0, kind: e.kind, t: rel(e.t), at: e.t, ev: i };
    if (e.kind === "submit" && prev?.kind === "press" && e.t - prev.at < 300) (shot = prev.shot), (s.key = prev.key), steps.pop();
    if (shot) s.shot = shot;
    if (e.tab) s.tab = e.tab;
    if (target) s.target = target;
    if (e.target?.row) s.row = true;
    if (e.fid) s.fid = String(e.fid);
    if (e.kind === "press") s.key = "Enter";
    if (typeof e.value === "string" && !target?.sensitive) (s.value = e.value.slice(0, 2000)), (s.valueType = e.valueType);
    if (o.shots?.has(i)) s.shot = o.shots.get(i);
    steps.push(s);
  }
  if (!steps.length || (steps[0]!.kind !== "open" && steps[0]!.kind !== "see")) {
    // the screen the recording started on
    const first = o.events.find((e) => e.kind === "route" && e.path && !e.switched);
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
  // the latest step of the call's own tab, or of any tab
  const latest = (of: Step[], t: number, within: number) => {
    const s = [...of].reverse().find((x) => x.at <= t);
    return s && t - s.at <= within ? s : undefined;
  };
  const inTab = (tab: number | undefined) => (tab === undefined ? steps : steps.filter((s) => sameTab(s.tab, tab)));
  const ownerOf = (c: RawCall) => {
    // a new tab asks for its data before it reports its screen
    const first = c.tab === undefined ? undefined : steps.find((s) => s.tab === c.tab);
    if (first?.opened && c.t < first.at && first.at - c.t <= 3000) return first;
    return latest(inTab(c.tab), c.t, correlate) ?? latest(steps, c.t, correlate);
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
  const real: { owner: Step; end: number; call: Omit<SessionDetails["calls"][number], "step"> }[] = [];
  for (const { c } of every) words.addJson(c.request), words.addJson(c.response);
  const polling = new Set([...seen].filter(([, x]) => (x.ts.length >= 3 && x.loose >= 1) || steady(x.ts)).map(([k]) => k));
  for (const { c, api } of calls) {
    const owner = polling.has(`${api.method} ${api.path}`) ? undefined : ownerOf(c);
    if (owner) {
      const info: CallInfo = { method: api.method, path: api.path, startT: rel(c.t) };
      if (c.status !== undefined && c.status > 0) info.status = c.status;
      if (c.durationMs !== undefined && c.durationMs >= 0) info.durationMs = Math.round(c.durationMs);
      if (c.failed) info.failed = clip(c.failed, 60);
      const url = new URL(c.url);
      const query = [...new Set(url.searchParams.keys())].filter((k) => k.length <= 40 && !/@|^\d+$/.test(k)).slice(0, 20);
      if (query.length) info.query = query;
      const sends = c.request !== undefined ? fieldsOf(c.request) : [];
      if (sends.length) info.sends = sends;
      const returns = c.response !== undefined ? fieldsOf(c.response) : [];
      if (returns.length) info.returns = returns;
      (owner.calls ??= []).push(info);
      for (const k of [...url.searchParams.keys()]) if (isSensitiveName(k)) url.searchParams.set(k, "-");
      real.push({
        owner,
        end: c.t + (c.durationMs ?? 0),
        call: {
          method: api.method,
          url: url.pathname + url.search,
          startT: info.startT,
          ...(info.status !== undefined ? { status: info.status } : {}),
          ...(c.request !== undefined ? { request: localBody(c.request) } : {}),
          ...(c.response !== undefined ? { response: localBody(c.response) } : {}),
        },
      });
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

  // ---- screen changes: to the step before them, while it or a call it made was still going on
  const ended = new Map<Step, number>();
  for (const { owner, end } of real) ended.set(owner, Math.max(ended.get(owner) ?? 0, end));
  for (const { at, tab, ui } of changes) {
    // a choice made in one tab can change another (a picker window fills the form that opened it)
    const near = (of: Step[]) => {
      const s = [...of].reverse().find((x) => x.at <= at + 20);
      return s && at <= Math.max(s.at + correlate * 3, (ended.get(s) ?? 0) + 2000) ? s : undefined;
    };
    const newest = near(steps);
    const s = newest && at - newest.at < 1000 && newest.kind !== "see" && newest.kind !== "open" ? newest : (near(inTab(tab)) ?? newest);
    if (!s) continue;
    if (tab && s.tab && tab !== s.tab) ui.tab = tab;
    const list = (s.ui ??= []);
    // a scan already running when Start is pressed tells the first screen a second time
    if (s === steps[0] && list.some((x) => JSON.stringify(x) === JSON.stringify(ui))) continue;
    // a button that was off while the app worked is not a change
    const undone = ui.what === "enabled" || ui.what === "disabled" ? list.findIndex((x) => x.name === ui.name && x.what === (ui.what === "enabled" ? "disabled" : "enabled")) : -1;
    if (undone >= 0) {
      list.splice(undone, 1);
      continue;
    }
    const last = ui.what === "rows" ? list.find((x) => x.what === "rows" && x.name === ui.name && x.to === ui.from) : undefined;
    if (last) {
      last.to = ui.to;
      if (last.from === last.to) list.splice(list.indexOf(last), 1);
      continue;
    }
    if (list.length < MAX_UI) list.push({ ...ui });
  }
  for (const s of steps) if (s.ui && !s.ui.length) delete s.ui;

  // ---- how fast the screen answered each step
  perfOf(steps, perfs, ended, { startedAt: o.startedAt, stoppedAt: o.stoppedAt, origin: base.origin });

  // ---- tabs: numbered in the order the session used them; one tab needs no number
  const order = [...new Set(steps.map((s) => s.tab).filter((x): x is number => x !== undefined))];
  const nth = (tab: number | undefined) => (order.length > 1 && tab !== undefined && order.includes(tab) ? order.indexOf(tab) + 1 : undefined);
  for (const s of steps) {
    for (const x of [s, ...(s.ui ?? [])] as { tab?: number }[]) {
      const n = nth(x.tab);
      if (n) x.tab = n;
      else delete x.tab;
    }
    const c = nth(s.closed);
    if (c) s.closed = c;
    else delete s.closed;
  }

  // ---- split: masked for the session, real for the details
  for (const s of steps) if (s.value && s.valueType === "text") words.add(s.value);
  const text = (t: string | undefined, row = false) => {
    if (t === undefined || words.isKnown(t)) return t;
    return words
      .mask(t, row)
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
      .replace(/\d{4,}/g, "#");
  };
  const file = (f: string) => maskValue(f.replace(/\.[^.]*$/, "")) + (f.match(/\.\w{1,8}$/)?.[0] ?? "");
  const shown = (v: string, type?: string) => {
    if (!v || (type === "choice" && !words.isData(v))) return v;
    return type === "file" ? v.split(", ").map(file).join(", ") : maskValue(v);
  };
  const uiOf = (u: UiChange & { valueType?: string }, masked: boolean): UiChange => {
    const t = (x: string | undefined, n: number) => (masked ? text(clip(x, n)) : clip(x, n));
    const out: UiChange = { what: u.what };
    const name = t(u.name, 80);
    if (name) out.name = name;
    if (u.what === "filled" && typeof u.value === "string") out.value = masked ? shown(u.value, u.valueType) : u.value.slice(0, 2000);
    if (u.tab) out.tab = u.tab;
    const message = u.what === "field-error" ? t(u.text, 160) : undefined;
    if (message) out.text = message;
    if (u.what === "rows") {
      if (typeof u.from === "number") out.from = u.from;
      out.to = Number(u.to) || 0;
    }
    return out;
  };
  const details: SessionDetails = {
    kbxDetails: 1,
    steps: steps.map((s) => ({
      n: s.n,
      ...(s.target?.label ? { label: s.target.label } : {}),
      ...(s.title ? { title: s.title } : {}),
      ...(s.heading ? { heading: s.heading } : {}),
      ...(s.value !== undefined ? { value: s.value } : {}),
      ...(s.shows ? { shows: [...s.shows] } : {}),
      ...(s.ui ? { ui: s.ui.map((u) => uiOf(u, false)) } : {}),
    })),
    calls: real.map((r) => ({ step: r.owner.n, ...r.call })),
  };
  for (const s of steps) {
    // a field's label is the app's; what a click landed on may be data
    if (s.target?.label && !/^(fill|select|check|press)$/.test(s.kind)) s.target.label = text(s.target.label, s.row);
    if (s.title) s.title = text(s.title);
    if (s.target?.within) s.target.within = s.target.within.map((w) => (w.name ? { ...w, name: text(w.name)! } : w));
    if (s.heading) s.heading = text(s.heading);
    if (s.shows) s.shows = [...new Set(s.shows.map((x) => text(x)!))];
    if (s.value !== undefined) s.value = shown(s.value, s.valueType);
    if (s.ui) s.ui = s.ui.map((u) => uiOf(u, true));
  }

  const session: RecordedSession = {
    kbxSession: SESSION_VERSION,
    title: clip(o.title, 120) ?? "Recorded session",
    mode: o.mode ?? "manual",
    startedAt: new Date(o.startedAt).toISOString(),
    durationMs: Math.max(0, Math.round(o.stoppedAt - o.startedAt)),
    marks,
    steps: steps.map(({ at: _a, ev: _e, fid: _f, valueType: _v, row: _r, ...s }) => s),
    background,
  };
  if (o.role) session.role = o.role;
  if (o.keepBaseUrl || isLocalOrigin(base.origin)) session.baseUrl = base.origin;
  if (o.kbxVersion) session.kbxVersion = o.kbxVersion;
  // route templates from the KB (/reports/:reportId): kept as written; anything else is scrubbed
  // unreached paths are the KB's own route templates (/documents/:id, /404): kept as written
  if (o.unreached?.length) session.unreached = o.unreached.map((u) => ({ path: clip(u.path, 200)!, why: clip(u.why, 160) ?? "", ...(u.page ? { page: u.page } : {}), ...(u.code ? { code: u.code } : {}) }));
  if (o.module) session.module = o.module;
  if (o.walk) session.walk = o.walk;
  if (o.code) session.code = o.code;
  return { session, details };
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
  raw: { trace: boolean; har: boolean; video: boolean; details?: boolean };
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
      raw: { trace: raws.includes("trace.zip"), har: raws.includes("session.har"), video: raws.some((x) => x.endsWith(".webm")), details: raws.includes(DETAILS_FILE) },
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
