/**
 * The speed (SLA) report: how long the app's API calls and screens took in the recordings made on
 * this machine, against targets, with each problem ranked (critical, high, medium, low), its likely
 * causes, a suggested fix and the recording steps that show it.
 *
 * A local measurement: the app ran on this machine (or a test system), with the recorder running.
 * Production is faster or slower; the report shows where the time goes, not a promise.
 *
 * Levels: critical = a recorded workflow failed or timed out; high = over twice the target; medium =
 * over the target; low = close to it (closeRatio). A person's level and status are kept (decisions).
 */
import type { KbNode } from "@kbx/spec";
import { matchRoute, type Routable } from "../runtime/routes.js";
import type { CallInfo, RecordedSession, SessionStep } from "../record/session.js";
import { findingId, rankOf, type Decision, type FindingStatus, type Level } from "./decisions.js";

export interface SlaTargets {
  /** An API call should answer within this (ms). An NFR linked to the endpoint wins. */
  apiMs: number;
  /** A screen should be ready this long after a step (ms). */
  screenMs: number;
  /** "Close to the target" from this share of it (low). */
  closeRatio: number;
  /** Layout shift from which the screen moves noticeably (0.1 is Google's "needs improvement"). */
  shift: number;
  /** Long tasks in one step from which the page's script is a cause (ms in all). */
  longTaskMs: number;
}

export const DEFAULT_SLA: SlaTargets = { apiMs: 1000, screenMs: 2000, closeRatio: 0.8, shift: 0.1, longTaskMs: 300 };

/** A call that took this long, or failed with a timeout, timed out the workflow. */
const TIMEOUT_MS = 15_000;

export type SlaKind = "failed" | "timeout" | "slow-api" | "slow-screen" | "repeated-call" | "layout-shift" | "busy-script";

export interface SlaEvidence {
  /** The session folder's name. */
  session: string;
  step: number;
  what: string;
}

export interface SlaFinding {
  id: string;
  kind: SlaKind;
  /** The level in force: a person's, or else the measured one. */
  level: Level;
  measured: Level;
  title: string;
  /** What it is about: "GET /api/users/me", "Show orders on /orders". */
  subject: string;
  ms?: number;
  targetMs?: number;
  /** Where the target comes from: "sla.apiMs", an NFR id. */
  targetFrom?: string;
  samples: number;
  workflows: { title: string; id?: string; mode: string }[];
  endpoint?: string;
  page?: string;
  causes: string[];
  fix: string;
  evidence: SlaEvidence[];
  status: FindingStatus;
  note?: string;
  /** False: not in the latest recordings (fixed, or not recorded again). */
  seen: boolean;
}

export interface SlaWorkflow {
  title: string;
  id?: string;
  mode: string;
  role?: string;
  session: string;
  recordedAt: string;
  /** Steps with a measured ready time. */
  timed: number;
  /** All ready times added up: how long the person waited for the app in this workflow. */
  waitMs: number;
  slowest?: { step: number; what: string; ms: number };
  failed: number;
  worst?: Level;
}

export interface SlaReport {
  kbxSla: 1;
  generatedAt: string;
  targets: SlaTargets;
  sessions: number;
  timedSteps: number;
  /** Sessions recorded before kbx measured screens (no ready times). */
  withoutTimes: number;
  workflows: SlaWorkflow[];
  findings: SlaFinding[];
  counts: Record<Level, number>;
}

export interface SlaInput {
  sessions: { name: string; session: RecordedSession }[];
  nodes: KbNode[];
  targets?: Partial<SlaTargets>;
  decisions?: Record<string, Decision>;
  /** The report before this one: findings no longer measured are kept while someone decided on them. */
  previous?: SlaReport;
  now?: Date;
}

const BLOCKED = /blocked/i;
const sec = (ms: number) => (ms >= 1000 ? `${(Math.round(ms / 100) / 10).toFixed(1)} s` : `${Math.round(ms)} ms`);
const mb = (b: number) => (b >= 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.round(b / 1000)} kB`);
const p95 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]!;
};

/** Over the target by how much: the level, or undefined when within it. */
export function levelOf(ms: number, target: number, close = DEFAULT_SLA.closeRatio): Level | undefined {
  if (ms > target * 2) return "high";
  if (ms > target) return "medium";
  if (ms >= target * close) return "low";
  return undefined;
}

/** "Show orders" on /orders, or the screen /orders. */
function stepWhat(s: SessionStep, screen: string | undefined): string {
  if (s.kind === "open" || s.kind === "see") return `opening ${s.path ?? screen ?? "a screen"}`;
  const label = s.target?.label ? `"${s.target.label}"` : s.kind;
  return `${label} on ${screen ?? "?"}`;
}

const callName = (c: Pick<CallInfo, "method" | "path">) => `${c.method} ${c.path}`;
const TIMED_OUT = /time[d ]?out|ERR_TIMED_OUT/i;
const failedCall = (c: CallInfo) => (c.failed && !BLOCKED.test(c.failed)) || (c.status !== undefined && c.status >= 500);
const timedOut = (c: CallInfo) => (c.durationMs ?? 0) >= TIMEOUT_MS || (!!c.failed && TIMED_OUT.test(c.failed)) || c.status === 504 || c.status === 408;

/** Calls that ran one after another (each started after the one before answered): the chain that waited longest. */
export function serialChain(calls: CallInfo[]): CallInfo[] {
  const cs = calls.filter((c) => c.durationMs !== undefined).sort((a, b) => a.startT - b.startT).slice(0, 200);
  // the heaviest chain ending at each call
  const best = cs.map((c) => ({ ms: c.durationMs!, from: -1 }));
  for (let j = 0; j < cs.length; j++)
    for (let i = 0; i < j; i++)
      if (cs[j]!.startT >= cs[i]!.startT + cs[i]!.durationMs! - 20 && best[i]!.ms + cs[j]!.durationMs! > best[j]!.ms) best[j] = { ms: best[i]!.ms + cs[j]!.durationMs!, from: i };
  let end = -1;
  for (let j = 0; j < cs.length; j++) if (best[j]!.from >= 0 && (end < 0 || best[j]!.ms > best[end]!.ms)) end = j;
  const out: CallInfo[] = [];
  for (let k = end; k >= 0; k = best[k]!.from) out.unshift(cs[k]!);
  return out.length >= 2 ? out : [];
}

/** Same call asked more than once in one step. */
export function repeatedCalls(calls: CallInfo[]): { name: string; count: number; ms: number }[] {
  const by = new Map<string, { name: string; count: number; ms: number }>();
  for (const c of calls) {
    const k = callName(c);
    const x = by.get(k) ?? by.set(k, { name: k, count: 0, ms: 0 }).get(k)!;
    x.count++;
    x.ms += c.durationMs ?? 0;
  }
  return [...by.values()].filter((x) => x.count >= 2).sort((a, b) => b.count - a.count || b.ms - a.ms);
}

/** Why a step was slow, most likely first, from what the recording measured; and the fix for the first. */
export function causesOf(s: SessionStep, t: SlaTargets): { causes: string[]; fixes: string[] } {
  const causes: string[] = [];
  const fixes: string[] = [];
  const p = s.perf ?? {};
  const ready = p.readyMs ?? 0;
  const calls = s.calls ?? [];
  const longest = calls.filter((c) => c.durationMs !== undefined).sort((a, b) => b.durationMs! - a.durationMs!)[0];
  const chain = serialChain(calls);
  const chainMs = chain.length ? chain[chain.length - 1]!.startT + chain[chain.length - 1]!.durationMs! - chain[0]!.startT : 0;
  if (chain.length && chainMs > ready * 0.4) {
    causes.push(`${chain.length} calls one after another (${chain.map(callName).join(" → ")}), ${sec(chainMs)} in all: each waits for the one before`);
    fixes.push("ask for the data at the same time (Promise.all) or in one call, if one answer is not needed for the next question");
  }
  if (longest && longest.durationMs! > ready * 0.25 && longest.durationMs! > 200) {
    causes.push(`waiting for the server: ${callName(longest)} took ${sec(longest.durationMs!)}`);
    fixes.push(`look at what the server does for ${callName(longest)} (database queries, calls to other services); cache the answer if it rarely changes`);
  }
  for (const r of repeatedCalls(calls).slice(0, 3)) {
    causes.push(`${r.name} asked ${r.count} times`);
    fixes.push(`ask for ${r.name} once and share the answer (a store or a cache in the app)`);
  }
  if (p.load) {
    if ((p.load.ttfbMs ?? 0) > 800) {
      causes.push(`the server took ${sec(p.load.ttfbMs!)} before it sent the page`);
      fixes.push("make the page's server rendering faster, or send the page first and load the data after");
    }
    if ((p.load.lcpMs ?? 0) > 2500) causes.push(`the main content was painted ${sec(p.load.lcpMs!)} after the page was asked for`);
  }
  const d = p.downloads;
  if (d && (d.bytes > 1_000_000 || (d.slowest && d.slowest.ms > ready * 0.4 && d.slowest.ms > 300))) {
    causes.push(`downloads: ${mb(d.bytes)} in ${d.count} file(s)${d.slowest ? `, the slowest ${d.slowest.file} (${sec(d.slowest.ms)}, ${mb(d.slowest.bytes)})` : ""}`);
    fixes.push("make the files smaller (compress images, split the code so a screen loads only what it needs) or let the browser cache them");
  }
  const lt = p.longTasks;
  if (lt && (lt.totalMs >= t.longTaskMs || lt.totalMs > ready * 0.3)) {
    causes.push(`the page's script kept the browser busy ${sec(lt.totalMs)} (${lt.count} long task(s), the longest ${sec(lt.longestMs)})`);
    fixes.push("do less at once in the browser: draw fewer rows (paging, a virtual list), avoid repeated re-renders, move heavy work off the main thread");
  }
  const callsEnd = calls.length ? Math.max(...calls.map((c) => c.startT + (c.durationMs ?? 0))) - s.t : 0;
  if (calls.length && ready - callsEnd > 1000) {
    causes.push(`the screen kept changing ${sec(ready - callsEnd)} after the last answer arrived (drawing, animations or code after the data)`);
    fixes.push("check what runs after the data arrives: rendering, effects that fetch again, timers or animations that hold the screen");
  }
  if ((p.shift ?? 0) >= t.shift) causes.push(`the screen moved by itself (layout shift ${p.shift})`);
  if (p.busy) causes.push("the screen had not settled when the next step came: the time is the least it took");
  return { causes, fixes };
}

interface Draft {
  key: string;
  kind: SlaKind;
  measured: Level;
  title: string;
  subject: string;
  ms?: number;
  targetMs?: number;
  targetFrom?: string;
  samples: number;
  workflows: Map<string, { title: string; id?: string; mode: string }>;
  endpoint?: string;
  page?: string;
  causes: string[];
  fix: string;
  evidence: SlaEvidence[];
}

export function slaReport(o: SlaInput): SlaReport {
  const t: SlaTargets = { ...DEFAULT_SLA, ...(o.targets ?? {}) };
  const byId = new Map(o.nodes.map((n) => [n.fm.id, n]));
  const endpoints: Routable[] = o.nodes
    .filter((n) => n.fm.type === "Endpoint" && typeof n.fm.attrs.path === "string" && n.fm.status !== "deprecated")
    .map((n) => ({ id: n.fm.id, template: n.fm.attrs.path as string, method: String(n.fm.attrs.method ?? "").toUpperCase() || undefined }));
  const pages: Routable[] = o.nodes.filter((n) => n.fm.type === "Page" && typeof n.fm.attrs.route === "string").map((n) => ({ id: n.fm.id, template: n.fm.attrs.route as string }));
  const nfr = nfrTargets(o.nodes, byId);
  const flowOf = (name: string) => o.nodes.find((n) => n.fm.type === "UserFlow" && (n.fm.evidence.runtime ?? []).some((e) => e.includes(name)))?.fm.id;

  // the newest recording of each workflow by a person or a test; every walk (they cover different pages)
  const latest = new Map<string, { name: string; session: RecordedSession }>();
  const walks: { name: string; session: RecordedSession }[] = [];
  for (const x of o.sessions) {
    if (x.session.mode === "auto") {
      walks.push(x);
      continue;
    }
    const k = `${x.session.mode}|${x.session.title}|${x.session.role ?? ""}`;
    const had = latest.get(k);
    if (!had || had.session.startedAt < x.session.startedAt) latest.set(k, x);
  }
  // walks: each screen as its newest walk in the role shows it; older walks of it are left out
  const claimed = new Set<string>();
  const keepSteps = new Map<string, Set<number>>();
  for (const x of [...walks].sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt))) {
    const mine = new Set<string>();
    const keep = new Set<number>();
    let screen: string | undefined;
    for (const s of x.session.steps) {
      if (s.path) screen = s.path;
      const k = `${x.session.role ?? ""}|${screen ?? ""}`;
      if (claimed.has(k)) continue;
      keep.add(s.n);
      mine.add(k);
    }
    for (const k of mine) claimed.add(k);
    keepSteps.set(x.name, keep);
  }
  const used = [...latest.values(), ...walks.filter((w) => keepSteps.get(w.name)!.size)].sort((a, b) => a.session.startedAt.localeCompare(b.session.startedAt));
  const repeats = new Map<string, Map<string, { count: number; ms: number }>>();

  const drafts = new Map<string, Draft>();
  const draft = (key: string, d: Omit<Draft, "key" | "workflows" | "evidence" | "samples">, wf: { title: string; id?: string; mode: string }, ev: SlaEvidence) => {
    let x = drafts.get(key);
    if (!x) drafts.set(key, (x = { ...d, key, workflows: new Map(), evidence: [], samples: 0 }));
    else if (rankOf(d.measured) < rankOf(x.measured) || (d.measured === x.measured && (d.ms ?? 0) > (x.ms ?? 0))) Object.assign(x, d);
    x.samples++;
    x.workflows.set(`${wf.mode}|${wf.title}`, wf);
    if (x.evidence.length < 5 && !x.evidence.some((e) => e.session === ev.session && e.step === ev.step)) x.evidence.push(ev);
  };

  // API calls: every time each endpoint was called, then judged once per endpoint
  const apiTimes = new Map<string, { ms: number[]; ev: { ev: SlaEvidence; wf: { title: string; id?: string; mode: string }; ms: number }[]; call: CallInfo }>();
  const workflows: SlaWorkflow[] = [];
  let timedSteps = 0;
  let withoutTimes = 0;
  for (const { name, session } of used) {
    const people = session.mode !== "auto";
    const wf = { title: session.title, id: flowOf(name), mode: session.mode };
    const keep = keepSteps.get(name);
    const row: SlaWorkflow = { title: wf.title, ...(wf.id ? { id: wf.id } : {}), mode: session.mode, ...(session.role ? { role: session.role } : {}), session: name, recordedAt: session.startedAt, timed: 0, waitMs: 0, failed: 0 };
    let screen: string | undefined;
    if (!session.steps.some((s) => s.perf && (!keep || keep.has(s.n)))) withoutTimes++;
    for (const s of session.steps) {
      if (s.path) screen = s.path;
      if (keep && !keep.has(s.n)) continue;
      const what = stepWhat(s, screen);
      const ev: SlaEvidence = { session: name, step: s.n, what };
      const page = screen ? matchRoute(screen, pages)?.id : undefined;
      for (const c of s.calls ?? []) {
        const k = callName(c);
        if (timedOut(c)) {
          row.failed++;
          draft(
            `timeout|${k}`,
            { kind: "timeout", measured: people ? "critical" : "high", title: `${k} timed out`, subject: k, ...(c.durationMs ? { ms: c.durationMs, targetMs: t.apiMs, targetFrom: "sla.apiMs" } : {}), endpoint: matchRoute(c.path, endpoints, c.method)?.id, page, causes: [`no answer in time during ${what}${c.durationMs ? ` (${sec(c.durationMs)})` : ""}`], fix: `find what ${k} waits for on the server (a lock, a slow query, another service that does not answer); give it a time limit and an error the person can act on` },
            wf,
            ev,
          );
          continue;
        }
        if (failedCall(c)) {
          row.failed++;
          draft(
            `failed|${k}|${c.status ?? c.failed}`,
            {
              kind: "failed",
              measured: people ? "critical" : "high",
              title: `${k} ${c.status !== undefined && c.status >= 500 ? `answered ${c.status}` : `failed (${c.failed})`}`,
              subject: k,
              endpoint: matchRoute(c.path, endpoints, c.method)?.id,
              page,
              causes: [c.status !== undefined ? `the server answered ${c.status} during ${what}` : `the call did not complete (${c.failed}) during ${what}`],
              fix: `read the server log for ${k} at the time of the recording; a failure in a recorded workflow stops the person`,
            },
            wf,
            ev,
          );
        }
        if (c.durationMs === undefined || failedCall(c)) continue;
        const x = apiTimes.get(k) ?? apiTimes.set(k, { ms: [], ev: [], call: c }).get(k)!;
        x.ms.push(c.durationMs);
        x.ev.push({ ev, wf, ms: c.durationMs });
      }
      const p = s.perf;
      if (!p?.readyMs && p?.readyMs !== 0) continue;
      timedSteps++;
      row.timed++;
      row.waitMs += p.readyMs;
      if (!row.slowest || p.readyMs > row.slowest.ms) row.slowest = { step: s.n, what, ms: p.readyMs };
      const subject = what;
      const key = `screen|${s.kind === "open" || s.kind === "see" ? "open" : "act"}|${screen ?? ""}|${s.target?.label ?? s.kind}`;
      const { causes, fixes } = causesOf(s, t);
      const lvl = levelOf(p.readyMs, t.screenMs, t.closeRatio);
      if (lvl) {
        draft(key, { kind: "slow-screen", measured: lvl, title: `${subject} took ${sec(p.readyMs)}${p.busy ? " or more" : ""}`, subject, ms: p.readyMs, targetMs: t.screenMs, targetFrom: "sla.screenMs", page, causes, fix: fixes[0] ?? "open the recording (kbx record --open) and look at what the browser did while the screen was not ready" }, wf, ev);
        continue;
      }
      // not slow, but something to fix before it is: repeated calls, a moving screen, a busy script
      for (const r of repeatedCalls(s.calls ?? []))
        if (r.count >= 3 || r.ms >= 300) {
          const on = repeats.get(r.name) ?? repeats.set(r.name, new Map()).get(r.name)!;
          const was = on.get(screen ?? "?");
          if (!was || was.count < r.count) on.set(screen ?? "?", { count: r.count, ms: Math.round(r.ms) });
          draft(`repeat|${r.name}`, { kind: "repeated-call", measured: r.count >= 4 || r.ms >= 1000 ? "medium" : "low", title: `${r.name} asked ${r.count} times on ${screen ?? "one screen"}`, subject: r.name, ms: Math.round(r.ms), page, causes: [`${r.count} calls during ${what}, ${sec(r.ms)} in all`], fix: `ask for ${r.name} once and share the answer (a store or a cache in the app)` }, wf, ev);
        }
      if ((p.shift ?? 0) >= t.shift)
        draft(`shift|${screen ?? ""}`, { kind: "layout-shift", measured: p.shift! >= t.shift * 2.5 ? "medium" : "low", title: `${screen ?? "a screen"} moves while it loads (layout shift ${p.shift})`, subject: screen ?? "?", page, causes: [`layout shift ${p.shift} during ${what}`], fix: "reserve the space for what arrives later: width and height on images, a minimum height for lists and banners" }, wf, ev);
      const lt = p.longTasks;
      if (lt && lt.totalMs >= t.longTaskMs * 2)
        draft(`busy|${key}`, { kind: "busy-script", measured: lt.longestMs >= 500 ? "medium" : "low", title: `${subject}: the page's script blocked the browser ${sec(lt.totalMs)}`, subject, ms: lt.totalMs, page, causes: [`${lt.count} long task(s), the longest ${sec(lt.longestMs)}`], fix: "do less at once in the browser: draw fewer rows, avoid repeated re-renders, move heavy work off the main thread" }, wf, ev);
    }
    workflows.push(row);
  }

  // one finding per repeated call, with every screen it is repeated on
  for (const [name, on] of repeats) {
    const d = drafts.get(`repeat|${name}`)!;
    const list = [...on].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
    const most = list[0]![1].count;
    d.title = list.length > 1 ? `${name} asked up to ${most} times per screen, on ${list.length} screens` : `${name} asked ${most} times on ${list[0]![0]}`;
    d.ms = Math.max(...list.map(([, x]) => x.ms));
    d.page = undefined;
    d.causes = list.slice(0, 10).map(([screen, x]) => `${screen}: ${x.count} times, ${sec(x.ms)} in all`).concat(list.length > 10 ? [`and ${list.length - 10} more screens`] : []);
  }

  // background calls (polling) count for their endpoint too
  for (const { name, session } of used)
    for (const b of session.background ?? []) {
      if (b.p95Ms === undefined) continue;
      const k = `${b.method} ${b.path}`;
      const x = apiTimes.get(k) ?? apiTimes.set(k, { ms: [], ev: [], call: { method: b.method, path: b.path, startT: 0 } }).get(k)!;
      x.ms.push(b.p95Ms);
      x.ev.push({ ev: { session: name, step: 0, what: `in the background (${b.count} times)` }, wf: { title: session.title, mode: session.mode }, ms: b.p95Ms });
    }
  for (const [k, x] of apiTimes) {
    const ep = matchRoute(x.call.path, endpoints, x.call.method)?.id;
    const target = (ep && nfr.get(ep)) || { ms: t.apiMs, from: "sla.apiMs" };
    const ms = Math.round(x.ms.length >= 5 ? p95(x.ms) : Math.max(...x.ms));
    const lvl = levelOf(ms, target.ms, t.closeRatio);
    if (!lvl) continue;
    const worst = [...x.ev].sort((a, b) => b.ms - a.ms);
    const d: Omit<Draft, "key" | "workflows" | "evidence" | "samples"> = {
      kind: "slow-api",
      measured: lvl,
      title: `${k} took ${sec(ms)}${x.ms.length >= 5 ? " (95th percentile)" : ""}`,
      subject: k,
      ms,
      targetMs: target.ms,
      targetFrom: target.from,
      endpoint: ep,
      causes: [`${x.ms.length} call(s), from ${sec(Math.min(...x.ms))} to ${sec(Math.max(...x.ms))}`, "the time is the server's answer as the browser saw it: the server's own work, the database, other services it calls, the network"],
      fix: `look at what the server does for ${k}: slow database queries (an index, fewer rows), calls to other services, work that could be cached`,
    };
    for (const w of worst) draft(`api|${k}`, d, w.wf, w.ev);
    drafts.get(`api|${k}`)!.samples = x.ms.length;
  }

  // ---- findings, with what people decided
  const decisions = o.decisions ?? {};
  const findings: SlaFinding[] = [...drafts.values()].map((d) => {
    const id = findingId("SLA", d.key);
    const dec = decisions[id];
    return {
      id,
      kind: d.kind,
      level: dec?.level ?? d.measured,
      measured: d.measured,
      title: d.title,
      subject: d.subject,
      ...(d.ms !== undefined ? { ms: d.ms } : {}),
      ...(d.targetMs !== undefined ? { targetMs: d.targetMs } : {}),
      ...(d.targetFrom ? { targetFrom: d.targetFrom } : {}),
      samples: d.samples,
      workflows: [...d.workflows.values()].map((w) => ({ title: w.title, ...(w.id ? { id: w.id } : {}), mode: w.mode })),
      ...(d.endpoint ? { endpoint: d.endpoint } : {}),
      ...(d.page ? { page: d.page } : {}),
      causes: d.causes,
      fix: d.fix,
      evidence: d.evidence,
      status: dec?.status ?? "open",
      ...(dec?.note ? { note: dec.note } : {}),
      seen: true,
    };
  });
  // a finding someone decided on that the recordings no longer show stays, marked not seen
  const have = new Set(findings.map((f) => f.id));
  for (const f of o.previous?.findings ?? [])
    if (!have.has(f.id) && decisions[f.id]) findings.push({ ...f, level: decisions[f.id]!.level ?? f.measured, status: decisions[f.id]!.status ?? f.status, ...(decisions[f.id]!.note ? { note: decisions[f.id]!.note } : {}), seen: false });
  findings.sort((a, b) => Number(b.seen) - Number(a.seen) || rankOf(a.level) - rankOf(b.level) || (b.ms ?? 0) - (a.ms ?? 0) || a.id.localeCompare(b.id));

  for (const w of workflows) {
    const mine = findings.filter((f) => f.seen && f.status !== "ignored" && f.status !== "fixed" && f.evidence.some((e) => e.session === w.session));
    const worst = mine.sort((a, b) => rankOf(a.level) - rankOf(b.level))[0];
    if (worst) w.worst = worst.level;
  }
  const counts = { critical: 0, high: 0, medium: 0, low: 0 } as Record<Level, number>;
  for (const f of findings) if (f.seen && f.status !== "fixed" && f.status !== "ignored") counts[f.level]++;
  return { kbxSla: 1, generatedAt: (o.now ?? new Date()).toISOString(), targets: t, sessions: used.length, timedSteps, withoutTimes, workflows, findings, counts };
}

/** Endpoint id → its time target from a linked NFR. */
function nfrTargets(nodes: KbNode[], byId: Map<string, KbNode>): Map<string, { ms: number; from: string }> {
  const out = new Map<string, { ms: number; from: string }>();
  const msOf = (v: unknown) => {
    if (typeof v === "number") return v;
    const m = typeof v === "string" ? v.match(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|seconds?)\b/i) : null;
    return m ? (/^m/i.test(m[2]!) ? Number(m[1]) : Number(m[1]) * 1000) : undefined;
  };
  for (const n of nodes) {
    if (n.fm.type !== "NFR") continue;
    const ms = msOf(n.fm.attrs.target);
    if (ms === undefined) continue;
    for (const ids of Object.values(n.fm.edges)) for (const id of ids ?? []) if (byId.get(id)?.fm.type === "Endpoint") out.set(id, { ms, from: n.fm.id });
  }
  for (const n of nodes)
    if (n.fm.type === "Endpoint")
      for (const ids of Object.values(n.fm.edges))
        for (const id of ids ?? []) {
          const x = byId.get(id);
          const ms = x?.fm.type === "NFR" ? msOf(x.fm.attrs.target) : undefined;
          if (ms !== undefined) out.set(n.fm.id, { ms, from: x!.fm.id });
        }
  return out;
}

// ---------------------------------------------------------------- the report as a page

const LEVEL_TITLE: Record<Level, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export function slaMarkdown(r: SlaReport): string {
  const L: string[] = [];
  const t = r.targets;
  L.push("# Speed report (SLA)", "");
  L.push(`> **Local measurement.** Timed on the machine that recorded the workflows, with kbx's recorder running, on ${r.sessions} recording(s). It shows where the time goes; production can be faster or slower.`, "");
  L.push(`Targets: an API call answers within ${sec(t.apiMs)}, a screen is ready within ${sec(t.screenMs)} (an NFR linked to an endpoint wins). Change them in \`kbx.config.json\` under \`"sla"\`. Levels: **critical**, a recorded workflow failed or timed out; **high**, over twice the target; **medium**, over the target; **low**, close to it.`, "");
  L.push(`| Critical | High | Medium | Low |`, `|---|---|---|---|`, `| ${r.counts.critical} | ${r.counts.high} | ${r.counts.medium} | ${r.counts.low} |`, "");
  if (r.withoutTimes) L.push(`${r.withoutTimes} recording(s) were made before kbx measured screens: they count for API times only. Record them again for screen times.`, "");
  const open = r.findings.filter((f) => f.seen);
  if (!open.length) L.push("Nothing over or close to its target in the recordings.", "");
  for (const level of ["critical", "high", "medium", "low"] as Level[]) {
    const fs = open.filter((f) => f.level === level);
    if (!fs.length) continue;
    L.push(`## ${LEVEL_TITLE[level]} (${fs.length})`, "");
    for (const f of fs) {
      L.push(`### ${f.id}: ${f.title}`, "");
      const status = f.status === "open" ? "open" : `${f.status}${f.note ? `: ${f.note}` : ""}`;
      L.push(`- **Status:** ${status}${f.level !== f.measured ? ` (level set by a person; measured: ${f.measured})` : ""}`);
      if (f.ms !== undefined && f.targetMs !== undefined) L.push(`- **Measured:** ${sec(f.ms)}, target ${sec(f.targetMs)}${f.targetFrom && f.targetFrom !== "sla.apiMs" && f.targetFrom !== "sla.screenMs" ? ` from ${f.targetFrom}` : ""}, ${f.samples} time(s)`);
      L.push(`- **Workflow:** ${f.workflows.map((w) => (w.id ? `${w.title} (${w.id})` : w.title)).join(", ")}`);
      if (f.endpoint || f.page) L.push(`- **In the KB:** ${[f.endpoint, f.page].filter(Boolean).join(", ")}`);
      if (f.causes.length) L.push(`- **Likely causes:**`, ...f.causes.map((c) => `  - ${c}`));
      L.push(`- **Suggested fix:** ${f.fix}`);
      L.push(`- **Seen in:** ${f.evidence.map((e) => `${e.session}${e.step ? ` step ${e.step}` : ""} (${e.what})`).join("; ")}`, "");
    }
  }
  if (r.workflows.length) {
    L.push("## Workflows", "", "How long the person waited for the app in each recording: the ready times of its steps added up (time spent reading or typing is not counted).", "");
    L.push("| Workflow | Recorded | Steps timed | Waiting in all | Slowest step | Failed calls | Worst |", "|---|---|---|---|---|---|---|");
    for (const w of r.workflows)
      L.push(`| ${w.title}${w.id ? ` (${w.id})` : ""}${w.role ? ` (${w.role})` : ""} | ${w.recordedAt.slice(0, 10)} | ${w.timed} | ${w.timed ? sec(w.waitMs) : "-"} | ${w.slowest ? `${sec(w.slowest.ms)}, step ${w.slowest.step}: ${w.slowest.what.replace(/\|/g, "/")}` : "-"} | ${w.failed} | ${w.worst ? LEVEL_TITLE[w.worst] : "-"} |`);
    L.push("");
  }
  const gone = r.findings.filter((f) => !f.seen);
  if (gone.length) {
    L.push("## Not in the latest recordings", "", "Decided on before, not measured now: fixed, or not recorded again. Mark one fixed with `kbx sla set <id> --status fixed`.", "");
    for (const f of gone) L.push(`- ${f.id}: ${f.title} (${f.status})`);
    L.push("");
  }
  L.push("To change a finding: `kbx sla set <id> --status accepted|fixed|ignored|open --level critical|high|medium|low --note \"why\"`. Decisions are kept in `kb/_reports/decisions.json`.", "");
  return L.join("\n");
}
