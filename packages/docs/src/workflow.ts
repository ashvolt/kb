import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { KbNode } from "@kbx/spec";
import { firstSentence, summaryOf } from "./query.js";

/**
 * The workflow report: one recorded session (or walk, or test run) told twice from the same steps. For
 * business readers: the parts of the workflow, what was entered, what the app did. For developers: every
 * event with its element, code links, screen changes, and API calls with what they carried.
 *
 * The KB has masked values and field names. Real values, API data and screenshots are in the recording's
 * folder on the machine that made it; `local` brings them in, and the server passes it only to its own user.
 */
export interface ReportCall {
  method: string;
  path: string;
  /** get: asks for data; send: sends or changes data. */
  way: "get" | "send";
  /** The data it is about, in words ("order lines"). */
  about: string;
  /** Who is signed in, settings, tokens: every screen asks; of no interest to a business reader. */
  routine?: true;
  status?: number;
  ms?: number;
  /** It failed: the reason, or its error status. */
  failed?: string;
  endpoint?: { id: string; title: string; summary?: string };
  query?: string[];
  sends?: string[];
  returns?: string[];
  /** Real data, on the recording machine only. */
  url?: string;
  request?: unknown;
  response?: unknown;
}

export interface ReportStep {
  n: number;
  kind: string;
  /** ms from Start. */
  t?: number;
  tab?: number;
  /** What the person did, as a sentence. */
  action: string;
  /** fill, select, check: the field and what was entered. */
  field?: string;
  value?: string;
  screen?: { id?: string; title: string };
  interaction?: { id: string; title: string };
  /** How the element is found: role, test id, form control, selector. */
  target?: Record<string, string>;
  /** What the screen did. */
  effects: string[];
  /** Messages the app showed. */
  shows: string[];
  calls: ReportCall[];
  /** Where its screenshot is served. */
  shot?: string;
  unmatched?: true;
}

export interface ReportPart {
  title: string;
  /** mark: the person named it while recording; auto: a business step kbx found (what was done, from the steps, the buttons and the data sent). */
  by: "mark" | "auto";
  /** auto: what happened in it, in a line ("On Sign in: enters Email, Password; clicks “Sign in”"). */
  detail?: string;
  /** Something in it did not work: an API call failed or a field showed an error. */
  failed?: string;
  steps: ReportStep[];
}

export interface WorkflowReport {
  id: string;
  title: string;
  kind: "test" | "session" | "autopilot";
  role?: string;
  at?: string;
  durationMs?: number;
  outcome?: { status: string; error?: string };
  start: string;
  end: string;
  /** What this report shows, and whether real values can be asked for. */
  values: "real" | "masked";
  realAvailable: boolean;
  parts: ReportPart[];
  /** What was entered, last value per field and screen. */
  entered: { field: string; value: string; screen?: string; step: number }[];
  /** Data asked for and sent, in words, with how often. */
  data: { way: "get" | "send"; about: string; times: number; failed: number }[];
  counts: { steps: number; calls: number; failed: number; tabs: number; screens: number };
  slowest?: { step: number; method: string; path: string; ms: number };
  background: { method: string; path: string; status?: number; count: number; p95Ms?: number }[];
}

type Ui = { what: string; name?: string; value?: string; text?: string; from?: number; to?: number; tab?: number };
interface FlowStep {
  n: number;
  kind: string;
  text: string;
  page?: string;
  interaction?: string;
  endpoint?: string;
  unmatched?: boolean;
  status?: number;
  causedBy?: number;
  t?: number;
  ms?: number;
  failed?: string;
  shot?: string;
  screen?: string;
  mark?: string;
  shows?: string[];
  value?: string;
  key?: string;
  ui?: Ui[];
  tab?: number;
  query?: string[];
  sends?: string[];
  returns?: string[];
  /** Merged walks: which one (attrs.parts), and the step's number there. */
  from?: { part: number; n: number };
}
interface RealStep {
  n: number;
  label?: string;
  title?: string;
  heading?: string;
  value?: string;
  shows?: string[];
  ui?: Ui[];
}

/** What the recording's own folder adds. */
export interface LocalRecording {
  dir: string;
  steps: { n: number; target?: Record<string, unknown>; shot?: string; value?: string; ui?: Ui[]; /** its recording's folder, for merged walks */ dir?: string }[];
  details?: { steps: RealStep[]; calls: { step: number; url?: string; request?: unknown; response?: unknown }[] };
}

/** Is it something that ran, with steps a report can be made of? */
export const isRun = (n: KbNode) => n.fm.type === "UserFlow" && ["trace", "recording", "har"].includes(String(n.fm.attrs.source ?? ""));
export const runKind = (n: KbNode): WorkflowReport["kind"] =>
  n.fm.attrs.source === "trace" && (n.fm.attrs.mode === "test" || /^Test run:/.test(n.fm.title)) ? "test" : n.fm.attrs.mode === "auto" ? "autopilot" : "session";

/** The recording a flow page was made from, when it is in this machine's recordings folder and still the same one. */
export async function localRecording(flow: KbNode, recordingsDir: string | undefined): Promise<LocalRecording | undefined> {
  if (!recordingsDir || flow.fm.attrs.source !== "recording") return undefined;
  const shown = ((flow.fm.attrs.steps ?? []) as FlowStep[]).filter((x) => x.kind !== "call");
  const parts = flow.fm.attrs.parts as { file: string; recordedAt: string }[] | undefined;
  if (!parts) {
    const r = await oneRecording(String(flow.fm.attrs.file ?? ""), flow.fm.attrs.recordedAt, recordingsDir);
    return r?.steps.length === shown.length ? r : undefined;
  }
  // merged walks: each step from the walk it came from, all of them on this machine
  const all = await Promise.all(parts.map((p) => oneRecording(p.file, p.recordedAt, recordingsDir)));
  if (all.some((r) => !r)) return undefined;
  const out: LocalRecording = { dir: recordingsDir, steps: [] };
  const details = all.every((r) => r!.details) ? { steps: [] as RealStep[], calls: [] as NonNullable<LocalRecording["details"]>["calls"] } : undefined;
  shown.forEach((s, i) => {
    const r = s.from && all[s.from.part];
    if (!r) return;
    const step = r.steps.find((x) => x.n === s.from!.n);
    if (step) out.steps.push({ ...step, n: i + 1, dir: r.dir });
    const real = r.details?.steps.find((x) => x.n === s.from!.n);
    if (details && real) details.steps.push({ ...real, n: i + 1 });
    if (details) details.calls.push(...r.details!.calls.filter((c) => c.step === s.from!.n).map((c) => ({ ...c, step: i + 1 })));
  });
  return { ...out, ...(details ? { details } : {}) };
}

async function oneRecording(file: string, recordedAt: unknown, recordingsDir: string): Promise<LocalRecording | undefined> {
  const name = path.posix.basename(path.posix.dirname(file.replace(/\\/g, "/")));
  if (!/^[\w-]+$/.test(name)) return undefined;
  const dir = path.join(recordingsDir, name);
  try {
    const f = (await readdir(dir)).find((x) => x.endsWith(".kbx-session.json"));
    if (!f) return undefined;
    const s = JSON.parse(await readFile(path.join(dir, f), "utf8")) as { startedAt?: string; steps?: LocalRecording["steps"] };
    if (!Array.isArray(s.steps) || (recordedAt && s.startedAt !== recordedAt)) return undefined;
    const raw = path.join(dir, "raw", "details.json");
    const details = existsSync(raw) ? (JSON.parse(await readFile(raw, "utf8")) as LocalRecording["details"]) : undefined;
    return { dir, steps: s.steps, ...(details?.steps && details.calls ? { details } : {}) };
  } catch {
    return undefined;
  }
}

/** The file of a step's screenshot in the recording's folder. */
export function shotFile(local: LocalRecording, n: number): string | undefined {
  const step = local.steps.find((s) => s.n === n);
  const rel = step?.shot;
  if (!rel || !/^shots\/[\w-]+\.jpe?g$/.test(rel)) return undefined;
  const f = path.join(step!.dir ?? local.dir, rel);
  return existsSync(f) ? f : undefined;
}

const words = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_.]+/g, " ")
    .trim()
    .toLowerCase();

/** What a call is about, from its path: `/api/orders/:id/lines` → "order lines". */
export function aboutOf(p: string): string {
  const segs = p.split("/").filter((s) => s && !/^(api|rest|v\d+|trpc|graphql|rpc)$/i.test(s));
  const named = segs.filter((s) => !s.startsWith(":")).map(words).filter(Boolean);
  if (!named.length) return "data";
  const last = named[named.length - 1]!;
  // a part of one thing is named with it
  const owner = segs.length >= 3 && segs[segs.length - 2]!.startsWith(":") && !segs[segs.length - 1]!.startsWith(":") ? named[named.length - 2] : undefined;
  return owner ? `${owner.replace(/ies$/, "y").replace(/([^s])s$/, "$1")} ${last}` : last;
}

/** A field known only by its name in the code, in words: `signers.1.email` → "signers 2 email". */
const spoken = (s: string | undefined) =>
  s && /^[A-Za-z][\w-]*([.[\]-]|_|[a-z][A-Z])[\w.[\]-]*$/.test(s) && !/\s/.test(s) ? words(s.replace(/[.[](\d+)\]?/g, (_m, d: string) => ` ${Number(d) + 1} `)).replace(/\s+/g, " ") : s;

const ROUTINE = /\/(me|session|auth|csrf|token|refresh|config|settings\/public|feature-?flags?|health|providers)$/i;

const q = (s: string | undefined, other: string) => (s ? `“${s}”` : other);

/** A screen change in words. */
export function effectOf(u: Ui): string {
  const s = changeOf({ ...u, name: spoken(u.name) });
  return u.tab ? `In tab ${u.tab}: ${s}` : s;
}

function changeOf(u: Ui): string {
  switch (u.what) {
    case "dialog-open":
      return u.name ? `The “${u.name}” dialog opens` : "A dialog opens";
    case "dialog-close":
      return u.name ? `The “${u.name}” dialog closes` : "The dialog closes";
    case "field-error":
      return u.text ? `${q(u.name, "A field")} shows the error “${u.text}”` : `${q(u.name, "A field")} is marked as invalid`;
    case "filled":
      if (u.value === "ticked" || u.value === "unticked") return `The app ${u.value === "ticked" ? "ticks" : "unticks"} ${q(u.name, "a box")}`;
      return u.value ? `The app fills ${q(u.name, "a field")} with “${u.value}”` : u.value === "" ? `The app empties ${q(u.name, "a field")}` : `The app fills in ${q(u.name, "a field")}`;
    case "rows":
      return u.from === undefined ? `${q(u.name, "The list")} shows ${u.to} row${u.to === 1 ? "" : "s"}` : `${q(u.name, "The list")} goes from ${u.from} to ${u.to} rows`;
    case "enabled":
      return `${q(u.name, "A button")} becomes available`;
    case "disabled":
      return `${q(u.name, "A button")} is no longer available`;
    default:
      return u.name ?? u.what;
  }
}

function actionOf(s: FlowStep, label: string | undefined, value: string | undefined, screen: string): string {
  const el = q(label, /^(click|dblclick|submit)$/.test(s.kind) ? "something without a name" : "a field without a name");
  switch (s.kind) {
    case "open":
      return `Starts on ${screen}`;
    case "see": {
      if (/^see “/.test(s.text)) return `Sees ${el}`;
      const back = s.text.match(/^(?:close tab (\d+), back|switch) to tab (\S+):/);
      if (back) return back[1] ? `Closes tab ${back[1]} and goes back to tab ${back[2]}: ${screen}` : `Goes to tab ${back[2]}: ${screen}`;
      const tab = s.text.match(/ in a new tab(?: \((tab \d+)\))?/);
      return tab ? `${screen} opens in a new tab${tab[1] ? ` (${tab[1]})` : ""}` : `Arrives at ${screen}`;
    }
    case "click":
      return `Clicks ${el}`;
    case "dblclick":
      return `Double-clicks ${el}`;
    case "press":
      return `Presses ${s.key ?? "a key"} in ${el}`;
    case "submit":
      return `Submits with ${el}${s.key ? ` (${s.key} key)` : ""}`;
    case "check":
      return value === "unticked" ? `Unticks ${el}` : value === "ticked" ? `Ticks ${el}` : `Changes ${el}`;
    case "select":
      return value ? `Chooses “${value}” in ${el}` : `Chooses in ${el}`;
    case "fill":
      return value ? `Enters “${value}” in ${el}` : value === "" ? `Empties ${el}` : `Fills in ${el}`;
    default:
      return s.text;
  }
}

export interface ReportOptions {
  local?: LocalRecording;
  values?: "real" | "masked";
  /** Addresses of a screenshot in the recording's folder, and of one in the KB's assets. */
  shotUrl?: (n: number) => string;
  assetUrl?: (p: string) => string;
}

export function buildReport(flow: KbNode, byId: Map<string, KbNode>, o: ReportOptions = {}): WorkflowReport {
  const a = flow.fm.attrs as Record<string, unknown>;
  const all = (Array.isArray(a.steps) ? a.steps : []) as FlowStep[];
  const actions = all.filter((s) => s.kind !== "call");
  const details = o.values === "real" ? o.local?.details : undefined;
  const callsOf = new Map<number, FlowStep[]>();
  let before = actions[0]?.n ?? 0;
  for (const s of all) {
    if (s.kind !== "call") {
      before = s.n;
      continue;
    }
    // HAR files and traces do not say what caused a call: the step before it
    const by = s.causedBy || before;
    callsOf.set(by, [...(callsOf.get(by) ?? []), s]);
  }
  const ref = (id: string | undefined) => (id && byId.has(id) ? { id, title: byId.get(id)!.fm.title } : undefined);

  const callOf = (c: FlowStep, data: { url?: string; request?: unknown; response?: unknown } | undefined): ReportCall => {
    const [, method = "", p = c.text] = c.text.match(/^([A-Z]+|call) (\S+)/) ?? [];
    const ep = c.endpoint ? byId.get(c.endpoint) : undefined;
    const said = ep ? firstSentence(summaryOf(ep)) : "";
    const failed = c.failed ?? ((c.status ?? 0) >= 400 ? `error ${c.status}` : undefined);
    return {
      method,
      path: p,
      way: /^(GET|HEAD|OPTIONS)$/.test(method) ? "get" : "send",
      about: aboutOf(p),
      ...(/^(GET|HEAD|OPTIONS)$/.test(method) && ROUTINE.test(p) && !failed ? { routine: true } : {}),
      ...(c.status !== undefined ? { status: c.status } : {}),
      ...(c.ms !== undefined ? { ms: c.ms } : {}),
      ...(failed ? { failed } : {}),
      ...(ep ? { endpoint: { id: ep.fm.id, title: ep.fm.title, ...(said ? { summary: said } : {}) } } : {}),
      ...(c.query ? { query: c.query } : {}),
      ...(c.sends ? { sends: c.sends } : {}),
      ...(c.returns ? { returns: c.returns } : {}),
      ...(data?.url ? { url: data.url } : {}),
      ...(data?.request !== undefined ? { request: data.request } : {}),
      ...(data?.response !== undefined ? { response: data.response } : {}),
    };
  };

  /** The screen each tab is on. */
  const screens = new Map<number, ReportStep["screen"]>();
  const marks: ReportPart[] = [];
  const marked = actions.some((s) => s.mark);
  const steps: ReportStep[] = [];
  actions.forEach((s, i) => {
    const n = i + 1;
    const real = details?.steps.find((x) => x.n === n);
    const own = o.local?.steps.find((x) => x.n === n);
    const control = own?.target?.control ?? s.text.match(/^\w+ `([\w.[\]-]+)`$/)?.[1];
    const label = real?.label ?? s.text.match(/“([\s\S]*)”/)?.[1] ?? (typeof control === "string" ? spoken(control) : undefined);
    // the session has the masked value even when the KB was told to keep the real one
    const value = real ? real.value : own ? own.value : s.value;
    const ui = real ? real.ui : own ? own.ui : s.ui;
    const isScreen = (s.kind === "open" || s.kind === "see") && !/^see “/.test(s.text);
    if (isScreen) {
      const at = s.text.match(/(?:^arrive at|^continue on|^open|:) (\S+)/)?.[1];
      const site = /\(another site, not recorded\)/.test(s.text);
      screens.set(s.tab ?? 1, site ? { title: `${at} (another site)` } : (ref(s.page) ?? { title: real?.heading ?? real?.title ?? s.screen ?? at ?? "a screen" }));
    }
    const screen = screens.get(s.tab ?? 1);
    const target = Object.fromEntries(["role", "testId", "control", "selector", "tag"].map((k) => [k, own?.target?.[k]]).filter((x): x is [string, string] => typeof x[1] === "string"));
    const mine = details?.calls.filter((c) => c.step === n) ?? [];
    const interaction = ref(s.interaction);
    // the recording's own screenshots show real data
    const shot = s.shot ? o.assetUrl?.(s.shot) : details && o.local && shotFile(o.local, n) ? o.shotUrl?.(n) : undefined;
    const step: ReportStep = {
      n,
      kind: s.kind,
      ...(s.t !== undefined ? { t: s.t } : {}),
      ...(s.tab ? { tab: s.tab } : {}),
      action: actionOf(s, label, value, screen?.title ?? "the app"),
      ...(/^(fill|select|check)$/.test(s.kind) && label ? { field: label } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(screen ? { screen } : {}),
      ...(interaction ? { interaction } : {}),
      ...(Object.keys(target).length ? { target } : {}),
      effects: (ui ?? []).map(effectOf),
      shows: real?.shows ?? s.shows ?? [],
      calls: (callsOf.get(s.n) ?? []).map((c, k) => callOf(c, mine[k])),
      ...(shot ? { shot } : {}),
      ...(s.unmatched && !isScreen ? { unmatched: true } : {}),
    };
    steps.push(step);
    // the person's own names cut the workflow; without them, kbx finds the business steps
    const last = marks[marks.length - 1];
    if (s.mark || !last) marks.push({ title: s.mark ?? screen?.title ?? "Start", by: s.mark ? "mark" : "auto", steps: [step] });
    else last.steps.push(step);
  });
  const parts = marked ? marks.map((p) => ({ ...p, ...failedOf(p.steps) })) : businessSteps(steps);

  const calls = steps.flatMap((s) => s.calls.map((c) => ({ c, step: s.n })));
  const entered = new Map<string, WorkflowReport["entered"][number]>();
  for (const s of steps) {
    if (!s.field) continue;
    const key = `${s.screen?.title ?? ""}\n${s.field}`;
    entered.delete(key);
    // a password has a step and no value
    entered.set(key, { field: s.field, value: s.value ?? "(not kept)", ...(s.screen ? { screen: s.screen.title } : {}), step: s.n });
  }
  const data = new Map<string, WorkflowReport["data"][number]>();
  for (const { c } of calls) {
    if (c.routine) continue;
    const key = `${c.way} ${c.about}`;
    const d = data.get(key) ?? { way: c.way, about: c.about, times: 0, failed: 0 };
    data.set(key, d);
    d.times++;
    if (c.failed) d.failed++;
  }
  const slow = calls.filter((x) => x.c.ms !== undefined).sort((x, y) => y.c.ms! - x.c.ms!)[0];
  const said = steps.flatMap((s) => s.shows);
  const outcome = a.outcome as WorkflowReport["outcome"] | undefined;
  const count = (xs: unknown[]) => new Set(xs.filter(Boolean)).size;
  return {
    id: flow.fm.id,
    title: flow.fm.title,
    kind: runKind(flow),
    ...(a.role ? { role: String(a.role) } : {}),
    ...(a.recordedAt ? { at: String(a.recordedAt) } : {}),
    ...(typeof a.durationMs === "number" ? { durationMs: a.durationMs } : {}),
    ...(outcome ? { outcome } : {}),
    start: steps[0]?.screen?.title ?? "",
    end: [steps[steps.length - 1]?.screen?.title, said.length ? `last message “${said[said.length - 1]}”` : ""].filter(Boolean).join(", "),
    values: details ? "real" : "masked",
    realAvailable: !!o.local?.details,
    parts,
    entered: [...entered.values()],
    data: [...data.values()],
    counts: { steps: steps.length, calls: calls.length, failed: calls.filter((x) => x.c.failed).length, tabs: Math.max(1, count(steps.map((s) => s.tab))), screens: count(steps.map((s) => s.screen?.title)) },
    ...(slow ? { slowest: { step: slow.step, method: slow.c.method, path: slow.c.path, ms: slow.c.ms! } } : {}),
    background: (Array.isArray(a.background) ? a.background : []) as WorkflowReport["background"],
  };
}

// ---------------------------------------------------------------------------- business steps

/** Words in an API path or a button that say what is done. */
const VERBS = new Set(
  "create add new update edit save delete remove send resend sign approve reject decline cancel complete distribute reset login logout signin signout signup register upload download invite accept archive restore export import publish unpublish submit duplicate move copy share verify confirm enable disable assign pay checkout subscribe unsubscribe rename void close reopen generate".split(" "),
);
const SAID: Record<string, string> = { login: "Sign in", signin: "Sign in", logout: "Sign out", signout: "Sign out", signup: "Sign up", register: "Sign up", checkout: "Check out", new: "Create" };
/** Buttons whose name says nothing about the business step. */
const GENERIC = /^(save|save changes|submit|ok|okay|next|continue|confirm|done|yes|apply|update|go|send|create|add|close|finish|proceed|back|cancel)$/i;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const one = (s: string) => s.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
const verbOf = (w: string) => SAID[w] ?? cap(w);

/** What a call that sends data does, in words: `POST /api/documents/:id/send` → "Send document", `trpc document.createDocument` → "Create document". */
export function callPhrase(method: string, p: string): string {
  const segs = p
    .split("?")[0]!
    .split("/")
    .filter((s) => s && !/^(api|rest|v\d+|trpc|graphql|rpc)$/i.test(s));
  const named = segs.filter((s) => !s.startsWith(":") && !s.startsWith("[")).map((s) => words(s.split(".").pop()!)).filter(Boolean);
  const last = named[named.length - 1] ?? "";
  const ws = last.split(" ");
  const owner = named.length >= 2 ? one(named[named.length - 2]!.split(" ").pop()!) : "";
  const login = ws.join("") in SAID ? ws.join("") : undefined;
  if (login) return SAID[login]!;
  // "create document", "sign envelope"
  if (VERBS.has(ws[0]!) && ws.length > 1) return `${verbOf(ws[0]!)} ${ws.slice(1).join(" ")}`;
  // ".../documents/:id/send"
  if (VERBS.has(ws[ws.length - 1]!)) return [verbOf(ws[ws.length - 1]!), ws.length > 1 ? one(ws.slice(0, -1).join(" ")) : owner].filter(Boolean).join(" ");
  const thing = one(last || "data");
  const verb = method === "DELETE" ? "Delete" : /^(PUT|PATCH)$/.test(method) ? "Update" : owner && segs[segs.length - 2]?.startsWith(":") ? "Add" : "Create";
  return verb === "Add" && owner ? `Add ${thing} to ${owner}` : `${verb} ${thing}`;
}

const labelOf = (s: ReportStep) => s.action.match(/“([^”]*)”/)?.[1];
const isArrival = (s: ReportStep) => (s.kind === "open" || s.kind === "see") && !/^Sees /.test(s.action);
const sends = (s: ReportStep) => s.calls.filter((c) => c.way === "send" && !c.routine);
/** Work: what changes something (fields, data sent, a form submitted); clicks that only move between screens are not. */
const isWork = (s: ReportStep) => /^(fill|select|check|submit)$/.test(s.kind) || sends(s).length > 0;
/** It finishes a business step: data sent, a form submitted, a dialog closed. */
const commits = (s: ReportStep) => s.kind === "submit" || sends(s).length > 0 || (s.effects.some((e) => /dialog closes/.test(e)) && isWork(s));

function failedOf(steps: ReportStep[]): { failed?: string } {
  for (const s of steps) {
    const c = s.calls.find((x) => x.failed);
    if (c) return { failed: `${c.method} ${c.path}: ${c.failed}` };
    const e = s.effects.find((x) => /shows the error|marked as invalid/.test(x));
    if (e) return { failed: e };
  }
  return {};
}

function titleOf(steps: ReportStep[]): string {
  const doer = [...steps].reverse().find((s) => commits(s)) ?? [...steps].reverse().find((s) => isWork(s));
  const call = doer ? sends(doer).find((c) => !c.failed) ?? sends(doer)[0] : undefined;
  const label = doer && /^(click|dblclick|submit|press)$/.test(doer.kind) ? labelOf(doer) : undefined;
  const screen = [...steps].reverse().find((s) => s.screen)?.screen?.title;
  // the button's own name, when it says what is done ("Upload document", "Sign in")
  if (label && !GENERIC.test(label.trim()) && label.split(/\s+/).length <= 5 && !/[@\d]{3,}/.test(label)) return cap(label.trim());
  if (call) return callPhrase(call.method, call.path);
  if (label) return screen ? `${cap(label.trim())} on ${screen}` : cap(label.trim());
  const fields = [...new Set(steps.filter((s) => s.field).map((s) => s.field!))];
  if (fields.length) return `Enter ${fields.slice(0, 3).join(", ")}${fields.length > 3 ? ` and ${fields.length - 3} more` : ""}`;
  const dialog = steps.flatMap((s) => s.effects).map((e) => e.match(/The “(.+)” dialog opens/)?.[1]).find(Boolean);
  if (dialog) return `Open the “${dialog}” dialog`;
  const clicks = steps.map(labelOf).filter((x): x is string => !!x && steps.some((s) => s.kind === "click"));
  if (!steps.some(isArrival) && clicks.length) return `Use ${clicks.slice(0, 2).map((c) => `“${c}”`).join(" and ")}${screen ? ` on ${screen}` : ""}`;
  const visited = visitedOf(steps);
  if (visited.length > 1) return `Go through ${visited.slice(0, 3).join(", ")}${visited.length > 3 ? ` and ${visited.length - 3} more` : ""}`;
  return screen ? `Open ${screen}` : "Start";
}

/** The screens arrived at, in order, each once. */
const visitedOf = (steps: ReportStep[]) => [...new Set(steps.filter(isArrival).map((s) => s.screen?.title).filter((x): x is string => !!x))];

function detailOf(steps: ReportStep[]): string {
  const screens = [...new Set(steps.filter(isWork).map((s) => s.screen?.title).filter(Boolean))];
  const fields = [...new Set(steps.filter((s) => s.field).map((s) => s.field!))];
  const clicks = [...new Set(steps.filter((s) => /^(click|dblclick|submit|press)$/.test(s.kind)).map(labelOf).filter(Boolean))];
  // a call named after what it does (".../send") asks for it; others send data
  const doing = (c: ReportCall) => VERBS.has(c.about.split(" ").pop()!);
  const data = [...new Set(steps.flatMap(sends).filter((c) => !doing(c)).map((c) => c.about))];
  const asks = [...new Set(steps.flatMap(sends).filter(doing).map((c) => callPhrase(c.method, c.path).toLowerCase()))];
  const said = [
    fields.length ? `enters ${fields.slice(0, 5).join(", ")}${fields.length > 5 ? ` and ${fields.length - 5} more` : ""}` : "",
    clicks.length ? `clicks ${clicks.slice(0, 3).map((c) => `“${c}”`).join(", ")}` : "",
    data.length ? `sends ${data.slice(0, 3).join(", ")}` : "",
    asks.length ? `asks the app to ${asks.slice(0, 2).join(" and ")}` : "",
  ].filter(Boolean);
  const visited = visitedOf(steps);
  const where = screens.length ? screens.join(", ") : steps[steps.length - 1]?.screen?.title;
  if (said.length) return `${where ? `On ${where}: ` : ""}${said.join("; ")}`;
  return visited.length > 1 ? `Goes to ${visited.join(", then ")}` : where ? `Goes to ${where}` : "";
}

/**
 * The business steps of a workflow with no names of its own: what a business reader calls the parts
 * ("Sign in", "Upload document", "Add recipient"), found from the steps alone, with no model. A step ends
 * when data is sent, a form is submitted or a dialog with work in it closes; moving to another screen after
 * work starts the next one; clicks that only move between screens join the step they lead to. The name is
 * the button's own when it says what is done, else what the call that sent data does, else the fields entered.
 */
export function businessSteps(steps: ReportStep[]): ReportPart[] {
  const groups: ReportStep[][] = [];
  let cur: ReportStep[] = [];
  const close = () => {
    if (cur.length) groups.push(cur);
    cur = [];
  };
  for (const s of steps) {
    const screen = s.screen?.title;
    const here = [...cur].reverse().find((x) => x.screen)?.screen?.title;
    if (isArrival(s) && cur.some(isWork) && screen !== here) close();
    cur.push(s);
    if (commits(s)) close();
  }
  close();
  const out: ReportPart[] = [];
  for (const g of groups) {
    const title = titleOf(g);
    const prev = out[out.length - 1];
    // the same thing done again at once is one step ("Add recipient" twice)
    if (prev && prev.title === title) {
      prev.steps.push(...g);
      prev.detail = detailOf(prev.steps);
      Object.assign(prev, failedOf(prev.steps));
      continue;
    }
    const detail = detailOf(g);
    out.push({ title, by: "auto", ...(detail ? { detail } : {}), ...failedOf(g), steps: g });
  }
  return out;
}

// ---------------------------------------------------------------------------- the report as a document

const md = (s: string) => s.replace(/([\\`*_[\]|<>])/g, "\\$1").replace(/\n/g, " ");
const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`);

/** The workflow report as Markdown, for Word and PDF: the business view, and with `developer` every event with its API calls. */
/** The business steps of one run as a flow, top to bottom: a step that did not work is red. */
export function runFlow(r: WorkflowReport): string {
  const q = (s: string) => s.replace(/"/g, "'").replace(/[<>]/g, "");
  const lines = ["flowchart TD", `  start(["${q(r.start || "Start")}"])`];
  r.parts.forEach((p, i) => lines.push(`  p${i}("${i + 1}. ${q(p.title)}")${p.failed ? ":::failed" : ""}`));
  lines.push(`  done(["${q(r.outcome?.status === "failed" ? "Did not finish" : r.end || "Done")}"])`);
  const ids = ["start", ...r.parts.map((_p, i) => `p${i}`), "done"];
  for (let i = 1; i < ids.length; i++) lines.push(`  ${ids[i - 1]} --> ${ids[i]}`);
  lines.push("  classDef failed stroke:#c0392b,fill:#fdecea,color:#7f1d1d");
  return lines.join("\n");
}

export function reportMarkdown(r: WorkflowReport, o: { developer?: boolean } = {}): string {
  const kind = { test: "Test run", session: "Recorded session", autopilot: "Walk by the autopilot" }[r.kind];
  const out: string[] = [`# ${md(r.title)}`, ""];
  const facts = [kind, r.at ? `on ${r.at.slice(0, 16).replace("T", " ")}` : "", r.role ? `as ${md(r.role)}` : "", r.durationMs !== undefined ? `${secs(r.durationMs)} long` : "", r.outcome ? `outcome: ${md(r.outcome.status)}` : ""].filter(Boolean);
  out.push(`_${facts.join(", ")}. ${r.values === "real" ? "Shows the real values entered: keep this file on this machine." : "Values are masked as in the knowledge base."}_`, "");
  const data = (way: ReportCall["way"]) => r.data.filter((d) => d.way === way).map((d) => `${md(d.about)}${d.failed ? ` (failed ${d.failed} of ${d.times})` : ""}`).join(", ") || "none";
  out.push("| | |", "|---|---|", `| Starts on | ${md(r.start) || "-"} |`, `| Ends on | ${md(r.end) || "-"} |`, `| Data sent | ${data("send")} |`, `| Data loaded | ${data("get")} |`, `| Steps | ${r.counts.steps} (${r.counts.calls} API calls${r.counts.failed ? `, ${r.counts.failed} failed` : ""}) |`, "");
  if (r.outcome?.error) out.push(`**The run failed:** ${md(r.outcome.error)}`, "");
  out.push("## The workflow", "");
  if (r.parts.length > 1) out.push("```mermaid", runFlow(r), "```", "");
  if (r.parts.every((p) => p.by === "auto")) out.push("_Steps named by kbx from what was done: the buttons, the fields and the data sent._", "");
  r.parts.forEach((p, i) => {
    out.push(`### ${i + 1}. ${md(p.title)}`, "");
    if (p.detail) out.push(`_${md(p.detail)}_`, "");
    if (p.failed) out.push(`**Did not work:** ${md(p.failed)}`, "");
    for (const s of p.steps) {
      const after = [...s.effects, ...s.shows.map((m) => `The app shows “${m}”`)].map(md);
      const failed = s.calls.filter((c) => c.failed).map((c) => `${c.method} ${md(c.path)} failed (${md(c.failed!)})`);
      out.push(`- **${s.n}.** ${md(s.action)}${after.length ? `. ${after.join("; ")}` : ""}${failed.length ? `. **Did not work:** ${failed.join("; ")}` : ""}`);
    }
    out.push("");
  });
  if (r.entered.length) {
    out.push("## Information entered", "", "| Field | Value | Screen |", "|---|---|---|", ...r.entered.map((e) => `| ${md(e.field)} | ${md(e.value) || "(empty)"} | ${md(e.screen ?? "")} |`), "");
  }
  if (o.developer) {
    out.push("## For developers", "", "| Step | Event | Screen after it | API calls |", "|---|---|---|---|");
    for (const s of r.parts.flatMap((p) => p.steps)) {
      const calls = s.calls.filter((c) => !c.routine).map((c) => `\`${c.method} ${c.path}\`${c.status !== undefined ? ` ${c.status}` : ""}${c.ms !== undefined ? `, ${secs(c.ms)}` : ""}${c.endpoint ? ` (${md(c.endpoint.title)})` : ""}${c.failed ? ` **failed: ${md(c.failed)}**` : ""}`);
      const target = s.target ? Object.entries(s.target).map(([k, v]) => `${k}: \`${v.replace(/`/g, "'")}\``).join(", ") : "";
      out.push(`| ${s.n}${s.t !== undefined ? ` (${secs(s.t)})` : ""} | ${md(s.action)}${target ? `<br>${target}` : ""} | ${md(s.screen?.title ?? "")} | ${calls.join("<br>") || "-"} |`);
    }
    out.push("");
    if (r.slowest) out.push(`Slowest call: \`${r.slowest.method} ${r.slowest.path}\`, ${secs(r.slowest.ms)} (step ${r.slowest.step}).`, "");
  }
  return out.join("\n");
}
