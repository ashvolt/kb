/**
 * The process flow of a feature: a living diagram. It is drawn from the code first (kbx map: the feature's
 * screens, what people click or submit there, the checks, what the server saves, where it goes next), then
 * each box is marked by what shows it really happens:
 *
 *   code       found in the code, not seen yet (dashed)
 *   seen       a person did it in a recording, or kbx walked it (solid; how many times)
 *   test       a test run did it (solid, green)
 *   confirmed  a person said it is right (kbx ask, the studio): thick border
 *   edited     a person renamed or added it in the studio
 *   stale      what it stood for is gone from the KB, or deprecated (orange)
 *
 * Recordings also add what the code did not show: moves between screens and actions with no code found.
 * Rules, checks and permissions kbx understand checked against the code become decision points with the
 * lines they rest on. People's edits (kb/_process/<feature>.json) are kept on every redraw; names a model
 * wrote in business words (kb/_process/names.json) are used where nobody edited the box.
 *
 * Never a model's alone: every box stands for a KB page, a recorded step, a checked claim or a person's edit.
 */
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";
import { label, mid } from "./diagrams.js";

/** Where people's edits and the model's names are kept, in the KB. */
export const PROCESS_DIR = "_process";

export const BOX_STATES = ["code", "seen", "test", "confirmed", "edited", "stale"] as const;
export type BoxState = (typeof BOX_STATES)[number];
export type BoxKind = "start" | "end" | "screen" | "action" | "system" | "decision" | "error" | "outcome" | "object";

export interface ProcessBox {
  id: string;
  kind: BoxKind;
  /** In business words (default), or with the API and tables (technical). */
  label: string;
  state: BoxState;
  /** Recordings and walks that went through it; tests apart. */
  seen: number;
  tested: number;
  /** The KB page it stands for (opened by a click in the studio). */
  ref?: string;
  /** file:lines of the rule it shows (decisions from kbx understand). */
  code?: string;
  /** The role that did it most in the recordings (swimlanes). */
  lane?: string;
  /** Who confirmed it, and when. */
  confirmed?: { by?: string; at?: string };
  /** New since the last snapshot (kbx verify keeps one). */
  fresh?: boolean;
}

export interface ProcessLink {
  from: string;
  to: string;
  label?: string;
  /** code: from the code only; seen: a recording or test went this way. */
  state: "code" | "seen";
  /** Median time of the server's answer on this step, in the recordings. */
  ms?: number;
  slow?: boolean;
  /** A business object a step changes: drawn as a dotted line, without an arrow. */
  assoc?: true;
}

export interface ProcessModel {
  feature: string;
  title: string;
  view: "business" | "technical";
  boxes: ProcessBox[];
  links: ProcessLink[];
  /** Boxes left out to keep the diagram readable. */
  hidden: number;
  coverage: { steps: number; seen: number; decisions: number; unconfirmed: number; runs: number };
  /** Paths found in the code that no recording or test took: what to record next. */
  unseen: { box: string; path: string }[];
  /** Edits whose box is no longer drawn, and recorded steps whose page is gone: for kbx verify. */
  outdated: string[];
}

/** A person's changes to one feature's diagram (kb/_process/<feature>.json). */
export interface ProcessEdits {
  rename?: Record<string, string>;
  hide?: string[];
  add?: { id: string; label: string; after: string; kind?: BoxKind }[];
  confirmed?: Record<string, { by?: string; at?: string }>;
  /** Box ids drawn at the last snapshot (kbx verify), to mark what is new. */
  snapshot?: string[];
}

/** Names in business words a model gave (kb/_process/names.json), by feature, then box. */
export type ProcessNames = Record<string, { hash?: string; names: Record<string, string> }>;

export interface ProcessData {
  edits: Record<string, ProcessEdits>;
  names: ProcessNames;
}

export interface ProcessOptions {
  view?: "business" | "technical";
  /** Most boxes drawn (default 24): actions that save come first. */
  maxBoxes?: number;
  data?: ProcessData;
  /** Checked claims (kbx understand), by workflow id. */
  claims?: Record<string, { claims: { text: string; kind: string; at: string }[] }>;
  /** A server answer slower than this (ms) is drawn red (default 1000). */
  slowMs?: number;
}

interface Step {
  n: number;
  kind: string;
  text?: string;
  page?: string;
  interaction?: string;
  endpoint?: string;
  status?: number;
  ms?: number;
  causedBy?: number;
  failed?: string;
  mark?: string;
}

const stepsOf = (n: KbNode) => (Array.isArray(n.fm.attrs.steps) ? (n.fm.attrs.steps as Step[]) : []);
const isRunNode = (n: KbNode) => n.fm.type === "UserFlow" && ["trace", "recording", "har"].includes(String(n.fm.attrs.source ?? ""));
const isTest = (n: KbNode) => n.fm.attrs.source === "trace" && (n.fm.attrs.mode === "test" || /^Test run:/.test(n.fm.title));
const quoted = (s?: string) => s?.match(/“([^”]*)”/)?.[1] ?? s?.replace(/^(click|submit|press|dblclick)\s+/i, "").replace(/["“”]/g, "").trim();
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "x";
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : undefined);

interface ElementAttr {
  label?: string;
  control?: string;
  tag?: string;
}
interface ReactionAttr {
  kind: string;
  text: string;
  branch: "success" | "error";
}
interface RuleAttr {
  field: string;
  rule: string;
  message?: string;
  status?: string;
}

/** The runs (recordings, walks, tests) that show this feature: recorded for it, or visiting its screens. */
export function featureRuns(g: Graph, featureId: string, screens: Set<string>): KbNode[] {
  return g.select("UserFlow").filter((fl) => isRunNode(fl) && ((fl.fm.edges.part_of ?? []).includes(featureId) || stepsOf(fl).some((s) => s.page && screens.has(s.page))));
}

/** The screens of a feature: those that implement it, those that show its components, those its flows visit. */
function screensOf(g: Graph, f: KbNode): KbNode[] {
  const impl = g.in(f.fm.id, "implements").filter((n) => n.fm.type === "Page" || n.fm.type === "Component");
  const comps = new Set(impl.filter((n) => n.fm.type === "Component").map((n) => n.fm.id));
  const hosts = g.select("Page").filter((p) => (p.fm.edges.renders ?? []).some((c) => comps.has(c)));
  const flows = g.in(f.fm.id, "part_of").filter((n) => n.fm.type === "UserFlow");
  const visited = flows.flatMap((fl) => stepsOf(fl).map((s) => s.page).filter((p): p is string => !!p)).map((p) => g.byId.get(p)).filter((n): n is KbNode => n?.fm.type === "Page");
  return [...new Map([...impl, ...hosts, ...visited].map((n) => [n.fm.id, n])).values()];
}

/** The process model of one feature. Undefined when it has no screen in the KB (nothing a person does). */
export function processModel(g: Graph, featureId: string, o: ProcessOptions = {}): ProcessModel | undefined {
  const f = g.byId.get(featureId);
  if (!f || f.fm.type !== "Feature") return undefined;
  const tech = o.view === "technical";
  const edits = o.data?.edits[featureId] ?? {};
  const named = o.data?.names[featureId]?.names ?? {};
  const screens = screensOf(g, f);
  if (!screens.length) return undefined;
  const screenIds = new Set(screens.map((s) => s.fm.id));
  const boxes = new Map<string, ProcessBox>();
  const links = new Map<string, ProcessLink>();
  const box = (b: Omit<ProcessBox, "state" | "seen" | "tested">) => {
    const had = boxes.get(b.id);
    if (had) return had;
    const x: ProcessBox = { ...b, state: "code", seen: 0, tested: 0 };
    boxes.set(b.id, x);
    return x;
  };
  const link = (from: string, to: string, l?: string, state: ProcessLink["state"] = "code") => {
    const k = `${from} ${to}`;
    const had = links.get(k);
    if (had) {
      if (state === "seen") had.state = "seen";
      if (l && !had.label) had.label = l;
      return had;
    }
    const x: ProcessLink = { from, to, ...(l ? { label: l } : {}), state };
    links.set(k, x);
    return x;
  };
  const sid = (p: string) => `S_${mid(p)}`;
  const screenTitle = (p: KbNode) => (tech && typeof p.fm.attrs.route === "string" ? `${p.fm.title}<br/><small>${label(p.fm.attrs.route)}</small>` : p.fm.title);
  const stale = (n?: KbNode) => !n || n.fm.status === "deprecated" || n.fm.status === "stale";

  // ---- from the code: screens, then what people do on each -------------------------------------------
  const runs = featureRuns(g, featureId, screenIds);
  // where it starts: the screen the recordings open first, else one nothing in the feature leads to
  const firstSeen = runs.map((r) => stepsOf(r).find((s) => s.page && screenIds.has(s.page))?.page).filter((p): p is string => !!p);
  const reached = new Set(screens.flatMap((s) => (s.fm.edges.navigates_to ?? []).filter((t) => screenIds.has(t))));
  const entry = (firstSeen[0] && g.byId.get(firstSeen[0])) || screens.find((s) => !reached.has(s.fm.id)) || screens[0]!;
  // in reading order: from the entry along the moves, then the rest
  const order: KbNode[] = [];
  const queue = [entry];
  const seenIds = new Set<string>();
  while (queue.length) {
    const s = queue.shift()!;
    if (seenIds.has(s.fm.id)) continue;
    seenIds.add(s.fm.id);
    order.push(s);
    for (const t of s.fm.edges.navigates_to ?? []) if (screenIds.has(t)) queue.push(g.byId.get(t)!);
  }
  for (const s of screens) if (!seenIds.has(s.fm.id)) order.push(s);

  box({ id: "start", kind: "start", label: "Start" });
  link("start", sid(entry.fm.id));
  const saves: string[] = [];
  /** Steps that only read data: not a business step, left out of the business view. */
  const loads: string[] = [];
  const actionIds: string[] = [];
  for (const s of order) {
    box({ id: sid(s.fm.id), kind: "screen", label: screenTitle(s), ref: s.fm.id });
    const parts = [s, ...g.out(s.fm.id, "renders").filter((c) => c.fm.type === "Component")];
    const acts = parts.flatMap((p) => g.in(p.fm.id, "part_of").filter((n) => n.fm.type === "Interaction"));
    for (const a of [...new Map(acts.map((x) => [x.fm.id, x])).values()]) {
      const el = (a.fm.attrs.element ?? {}) as ElementAttr;
      const calls = g.out(a.fm.id, "calls").filter((n) => n.fm.type === "Endpoint");
      const goes = (a.fm.edges.navigates_to ?? []).filter((t) => g.byId.get(t)?.fm.type === "Page");
      const rules = (Array.isArray(a.fm.attrs.validations) ? a.fm.attrs.validations : []) as RuleAttr[];
      const reactions = (Array.isArray(a.fm.attrs.reactions) ? a.fm.attrs.reactions : []) as ReactionAttr[];
      // a click that does nothing a reader would see (no call, no move, no check) is not a step of the process
      if (!calls.length && !goes.length && !rules.length && !reactions.length) continue;
      const name = el.label ?? el.control ?? (typeof a.fm.attrs.handler === "string" ? a.fm.attrs.handler : undefined) ?? "something";
      const verb = a.fm.attrs.event === "submit" || /submit|save|send|create|confirm/i.test(name) ? "Submits" : "Clicks";
      const aid = `A_${mid(a.fm.id)}`;
      actionIds.push(aid);
      box({ id: aid, kind: "action", label: `${verb} “${short(name, 40)}”`, ref: a.fm.id });
      link(sid(s.fm.id), aid);
      let at = aid;
      if (rules.length) {
        const v = box({ id: `V_${mid(a.fm.id)}`, kind: "decision", label: tech ? `Valid? (${short(rules.map((r) => `${r.field} ${r.rule}`).join(", "), 50)})` : "Filled in correctly?", ref: a.fm.id });
        link(at, v.id);
        const msg = rules.find((r) => r.message)?.message;
        const err = box({ id: `X_${mid(a.fm.id)}_v`, kind: "error", label: msg ? `Shows “${short(msg, 40)}”` : "Shows what to correct", ref: a.fm.id });
        link(v.id, err.id, "no");
        link(err.id, sid(s.fm.id));
        at = v.id;
      }
      for (const e of calls) {
        const writes = g.out(e.fm.id, "writes").map((x) => x.fm.title);
        const reads = g.out(e.fm.id, "reads").map((x) => x.fm.title);
        const what = writes.length ? `Saves ${short(writes.join(", "), 40)}` : reads.length ? `Loads ${short(reads.join(", "), 40)}` : "Sends it to the server";
        const tables = g.out(e.fm.id, "writes").map((x) => String(x.fm.attrs.table ?? x.fm.title));
        const api = tech ? `${what}<br/><small>${label(`${String(e.fm.attrs.method ?? "").replace("ANY", "")} ${e.fm.attrs.path ?? e.fm.title}`.trim())}${tables.length ? `; writes ${label(tables.join(", "))}` : ""}</small>` : what;
        if (!writes.length && reads.length) loads.push(`E_${mid(a.fm.id)}_${mid(e.fm.id)}`);
        const eid = `E_${mid(a.fm.id)}_${mid(e.fm.id)}`;
        box({ id: eid, kind: "system", label: api, ref: e.fm.id });
        link(at, eid, at.startsWith("V_") ? "yes" : undefined);
        if (writes.length) saves.push(eid);
        const server = (Array.isArray(e.fm.attrs.validation) ? e.fm.attrs.validation : []) as RuleAttr[];
        const failMsg = reactions.find((r) => r.branch === "error" && r.kind === "message")?.text;
        if (server.length || failMsg) {
          const d = box({ id: `D_${mid(e.fm.id)}_${mid(a.fm.id)}`, kind: "decision", label: tech && server.length ? `Accepted? (${short(server.map((r) => `${r.field} ${r.rule}`).join(", "), 50)})` : "Accepted?", ref: e.fm.id });
          link(eid, d.id);
          const status = server.find((r) => r.status)?.status;
          const err = box({ id: `X_${mid(e.fm.id)}_${mid(a.fm.id)}`, kind: "error", label: `${failMsg && !/[()[\]{}.]/.test(failMsg) ? `Shows “${short(failMsg, 40)}”` : "Refused"}${tech && status ? `<br/><small>HTTP ${status}</small>` : ""}`, ref: e.fm.id });
          link(d.id, err.id, "no");
          link(err.id, sid(s.fm.id));
          at = d.id;
        } else at = eid;
      }
      const ok = reactions.find((r) => r.branch === "success" && r.kind === "message" && !/[()[\]{}.]/.test(r.text));
      if (ok) {
        const m = box({ id: `M_${mid(a.fm.id)}`, kind: "action", label: `Shows “${short(ok.text, 40)}”`, ref: a.fm.id });
        link(at, m.id, at.startsWith("D_") ? "yes" : undefined);
        at = m.id;
      }
      for (const t of goes) {
        if (!screenIds.has(t)) continue;
        link(at, sid(t), at.startsWith("D_") || at.startsWith("V_") ? "yes" : undefined);
      }
      if (!goes.some((t) => screenIds.has(t)) && saves.includes(at.startsWith("E_") ? at : "") ) link(at, "end");
      else if (!goes.some((t) => screenIds.has(t)) && (at.startsWith("D_") || at.startsWith("M_")) && calls.some((e) => g.out(e.fm.id, "writes").length)) link(at, "end", at.startsWith("D_") ? "yes" : undefined);
    }
  }
  // moves between screens the code shows (links, not clicks of a drawn action)
  for (const s of order) for (const t of s.fm.edges.navigates_to ?? []) if (screenIds.has(t) && t !== s.fm.id && ![...links.values()].some((l) => l.to === sid(t) && l.from !== "start")) link(sid(s.fm.id), sid(t));

  // ---- decisions from the code's rules that kbx understand checked ------------------------------------
  const flows = g.in(featureId, "part_of").filter((n) => n.fm.type === "UserFlow").map((n) => n.fm.id);
  const claims = flows.flatMap((id) => o.claims?.[id]?.claims ?? []).filter((c) => /^(rule|permission|error)$/.test(c.kind));
  const byFile = (file: string) => [...boxes.values()].filter((b) => b.ref && (g.byId.get(b.ref)?.fm.evidence.code ?? []).some((c) => c.split(":")[0] === file));
  for (const c of [...new Map(claims.map((x) => [x.text, x])).values()].slice(0, 6)) {
    const file = c.at.split(":")[0]!;
    const host = byFile(file).sort((a, b) => (a.kind === "system" ? -1 : 0) - (b.kind === "system" ? -1 : 0))[0];
    if (!host) continue;
    const did = `R_${mid(host.id)}_${slug(c.text)}`;
    const d = box({ id: did, kind: "decision", label: `${short(c.text.replace(/\.$/, ""), 70)}${tech ? `<br/><small>${label(c.at)}</small>` : ""}`, ref: host.ref, code: c.at });
    // the rule sits after the box it is about, before what came next
    const next = [...links.values()].filter((l) => l.from === host.id);
    for (const l of next) {
      links.delete(`${l.from} ${l.to}`);
      link(d.id, l.to, l.label ?? "yes", l.state);
    }
    link(host.id, d.id);
  }

  // ---- what the runs show: marks, moves and actions the code did not show, timings, roles -------------
  const timing = new Map<string, number[]>();
  const roles = new Map<string, Map<string, number>>();
  const mark = (id: string, test: boolean, role?: string) => {
    const b = boxes.get(id);
    if (!b) return;
    if (test) b.tested++;
    else b.seen++;
    if (role && !test) {
      const m = roles.get(id) ?? new Map<string, number>();
      m.set(role, (m.get(role) ?? 0) + 1);
      roles.set(id, m);
    }
  };
  for (const r of runs) {
    const test = isTest(r);
    const role = typeof r.fm.attrs.role === "string" ? r.fm.attrs.role : undefined;
    const steps = stepsOf(r);
    const byN = new Map(steps.map((s) => [s.n, s]));
    const marked = new Set<string>();
    const once = (id: string) => {
      if (marked.has(id)) return;
      marked.add(id);
      mark(id, test, role);
    };
    let page: string | undefined;
    let last: string | undefined;
    let click = "";
    if (steps.some((s) => s.page && screenIds.has(s.page))) once("start");
    for (const s of steps) {
      if (s.page && g.byId.get(s.page)?.fm.type === "Page") {
        if (screenIds.has(s.page)) {
          once(sid(s.page));
          if (last && last !== s.page && screenIds.has(last)) {
            const from = [...links.values()].find((l) => l.to === sid(s.page!) && boxes.get(l.from)?.ref && [...marked].includes(l.from) && l.from !== sid(last!));
            if (!from) link(sid(last), sid(s.page), click || undefined, "seen");
            else from.state = "seen";
          }
          last = s.page;
        }
        page = s.page;
      }
      if (/^(click|submit|press|dblclick)$/.test(s.kind)) {
        click = short(quoted(s.text) ?? "", 30);
        const drawn = s.interaction && boxes.has(`A_${mid(s.interaction)}`) ? `A_${mid(s.interaction)}` : undefined;
        if (drawn) once(drawn);
        else if (page && screenIds.has(page) && steps.some((c) => c.kind === "call" && c.causedBy === s.n && c.endpoint)) {
          // an action the code did not show, that reached the server: drawn, as seen
          const id = `A_rec_${mid(page)}_${slug(click || s.text || String(s.n))}`;
          box({ id, kind: "action", label: `${s.kind === "submit" ? "Submits" : "Clicks"} “${click || "something"}”` });
          link(sid(page), id, undefined, "seen");
          once(id);
        }
      }
      if (s.kind === "call" && s.endpoint && s.causedBy !== undefined) {
        const by = byN.get(s.causedBy);
        const act = by?.interaction && boxes.has(`A_${mid(by.interaction)}`) ? `A_${mid(by.interaction)}` : page ? `A_rec_${mid(page)}_${slug(short(quoted(by?.text) ?? "", 30) || by?.text || String(by?.n))}` : undefined;
        if (!act || !boxes.has(act)) continue;
        let eid = `E_${act.slice(2)}_${mid(s.endpoint)}`;
        if (!boxes.has(eid)) {
          const e = g.byId.get(s.endpoint);
          if (!e || e.fm.type !== "Endpoint") continue;
          const writes = g.out(e.fm.id, "writes").map((x) => x.fm.title);
          const reads = g.out(e.fm.id, "reads").map((x) => x.fm.title);
          const what = writes.length ? `Saves ${short(writes.join(", "), 40)}` : reads.length ? `Loads ${short(reads.join(", "), 40)}` : "Sends it to the server";
          const api = `${String(e.fm.attrs.method ?? "").replace("ANY", "")} ${e.fm.attrs.path ?? e.fm.title}`.trim();
          box({ id: eid, kind: "system", label: tech ? `${what}<br/><small>${label(api)}</small>` : what, ref: e.fm.id });
          if (writes.length) saves.push(eid);
          else if (reads.length) loads.push(eid);
          link(act, eid, undefined, "seen");
        }
        once(eid);
        const l = [...links.values()].find((x) => x.to === eid);
        if (l) l.state = "seen";
        if (typeof s.ms === "number") timing.set(eid, [...(timing.get(eid) ?? []), s.ms]);
        if ((s.status ?? 0) >= 400 || s.failed) {
          const err = [...links.values()].find((x) => x.label === "no" && x.from.startsWith("D_") && [...links.values()].some((y) => y.from === eid && y.to === x.from));
          if (err) once(err.to);
        } else {
          // the server took it: the checks before it passed, and the success path after it was taken
          const back = (to: string, depth = 0): void => {
            if (depth > 4) return;
            for (const l of [...links.values()].filter((x) => x.to === to && boxes.get(x.from)?.kind === "decision")) {
              l.state = "seen";
              once(l.from);
              back(l.from, depth + 1);
            }
            const fromAct = [...links.values()].find((x) => x.to === to && x.from === act);
            if (fromAct) fromAct.state = "seen";
          };
          back(eid);
          let at = eid;
          for (let i = 0; i < 6; i++) {
            const next = [...links.values()].find((x) => x.from === at && (x.label === "yes" || (!x.label && (boxes.get(x.to)?.kind === "decision" || x.to.startsWith("M_")))));
            if (!next || !/^(decision|action)$/.test(boxes.get(next.to)?.kind ?? "") || next.to.startsWith("A_")) break;
            next.state = "seen";
            once(next.to);
            at = next.to;
          }
        }
      }
    }
    // a run that reached a save went to the end
    if (saves.some((id) => marked.has(id))) once("end");
  }
  for (const l of links.values()) if (l.state === "code" && boxes.get(l.from)?.seen && boxes.get(l.to)?.seen) l.state = "seen";
  const slowMs = o.slowMs ?? 1000;
  for (const [eid, ms] of timing) {
    const m = median(ms)!;
    for (const l of links.values()) if (l.to === eid) Object.assign(l, { ms: m, slow: m > slowMs });
  }
  if ([...links.values()].some((l) => l.to === "end")) box({ id: "end", kind: "end", label: "Done" });

  // ---- the business view: who does what, what the system does, its decisions, what changes, the outcomes
  if (!tech) {
    const b = businessLevel(g, f, boxes, links, roles, saves, loads, runs);
    boxes.clear();
    links.clear();
    roles.clear();
    for (const x of b.boxes) boxes.set(x.id, x);
    for (const l of b.links) links.set(`${l.from} ${l.to}`, l);
    for (const [k, v] of b.roles) roles.set(k, v);
  }

  // ---- people's edits, names in business words, states -------------------------------------------------
  for (const a of edits.add ?? []) {
    if (!boxes.has(a.after)) continue;
    box({ id: a.id, kind: a.kind ?? "action", label: a.label });
    boxes.get(a.id)!.state = "edited";
    const next = [...links.values()].filter((l) => l.from === a.after);
    for (const l of next) {
      links.delete(`${l.from} ${l.to}`);
      link(a.id, l.to, l.label, l.state);
    }
    link(a.after, a.id);
  }
  const outdated: string[] = [];
  for (const id of [...Object.keys(edits.rename ?? {}), ...(edits.hide ?? []), ...Object.keys(edits.confirmed ?? {}), ...(edits.add ?? []).map((a) => a.after)]) if (!boxes.has(id) && !outdated.includes(id)) outdated.push(id);
  for (const r of runs) for (const s of stepsOf(r)) if (s.page && !g.byId.has(s.page) && !outdated.includes(s.page)) outdated.push(s.page);
  for (const id of [...(edits.hide ?? []), ...(tech ? [] : loads)]) {
    if (!boxes.has(id) || id === "start") continue;
    // hidden: what led to it now leads to what came after it
    const into = [...links.values()].filter((l) => l.to === id);
    const out = [...links.values()].filter((l) => l.from === id);
    for (const l of [...into, ...out]) links.delete(`${l.from} ${l.to}`);
    for (const a of into) for (const b of out) if (a.from !== b.to) link(a.from, b.to, a.label ?? b.label, a.state === "seen" && b.state === "seen" ? "seen" : "code");
    boxes.delete(id);
  }
  const snapshot = edits.snapshot ? new Set(edits.snapshot) : undefined;
  for (const b of boxes.values()) {
    if (!tech && named[b.id] && b.kind !== "start" && b.kind !== "end") b.label = named[b.id]!;
    if (edits.rename?.[b.id]) b.label = edits.rename[b.id]!;
    const m = roles.get(b.id);
    if (m) b.lane = [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]![0];
    // the business view: a lane per role, one for the system; outcomes stand apart
    if (!tech) b.lane = ["system", "decision", "object"].includes(b.kind) ? SYSTEM_LANE : b.kind === "outcome" || b.kind === "end" ? undefined : (b.lane ?? "User");
    const c = edits.confirmed?.[b.id];
    if (c) b.confirmed = c;
    if (snapshot && !snapshot.has(b.id)) b.fresh = true;
    b.state =
      b.ref && stale(g.byId.get(b.ref)) ? "stale"
      : b.state === "edited" || edits.rename?.[b.id] ? "edited"
      : c ? "confirmed"
      : b.tested ? "test"
      : b.seen ? "seen"
      : "code";
  }
  // start and end are as seen as the process
  for (const id of ["start", "end"]) {
    const b = boxes.get(id);
    if (b && b.state === "code" && [...boxes.values()].some((x) => x.seen || x.tested)) b.state = b.tested && !b.seen ? "test" : "seen";
  }

  // ---- readable: at most maxBoxes, the actions that save first --------------------------------------------
  const max = o.maxBoxes ?? 24;
  let hidden = 0;
  if (boxes.size > max) {
    const keep = new Set(["start", "end", ...[...boxes.values()].filter((b) => b.kind === "screen").map((b) => b.id)]);
    const rank = (aid: string) => ([...links.values()].some((l) => l.from === aid && saves.some((s) => s === l.to)) ? 0 : boxes.get(aid)?.seen ? 1 : 2);
    const chains = [...boxes.values()].filter((b) => b.kind === "action" && /^[AP]_/.test(b.id)).sort((a, b) => rank(a.id) - rank(b.id) || b.seen - a.seen);
    /** The action and what follows it, up to the next screen; `main`: without the "no" branches. */
    const chainOf = (aid: string, main: boolean) => {
      const chain = [aid];
      for (let i = 0; i < chain.length; i++) for (const l of links.values()) if (l.from === chain[i] && (!main || l.label !== "no") && !l.to.startsWith("S_") && !["end", "start"].includes(l.to) && !chain.includes(l.to)) chain.push(l.to);
      return chain;
    };
    for (const a of chains) {
      const full = chainOf(a.id, false);
      const chain = keep.size + full.length <= max ? full : chainOf(a.id, true);
      if (keep.size + chain.filter((id) => !keep.has(id)).length > max) continue;
      for (const id of chain) keep.add(id);
    }
    for (const id of [...boxes.keys()]) if (!keep.has(id)) (boxes.delete(id), (hidden += 1));
    for (const [k, l] of links) if (!boxes.has(l.from) || !boxes.has(l.to)) links.delete(k);
  }

  const steps = [...boxes.values()].filter((b) => b.kind !== "start" && b.kind !== "end" && b.kind !== "object");
  const decisions = steps.filter((b) => b.kind === "decision");
  const unseen: ProcessModel["unseen"] = [];
  for (const b of steps) {
    if (b.seen || b.tested || b.kind === "screen" || b.state === "confirmed" || b.state === "edited") continue;
    const from = [...links.values()].find((l) => l.to === b.id && (boxes.get(l.from)?.seen || boxes.get(l.from)?.tested));
    if (!from) continue;
    const at = boxes.get(from.from)!;
    unseen.push({ box: b.id, path: `${plainLabel(at.label)} → ${from.label ? `${from.label}: ` : ""}${plainLabel(b.label)}` });
  }
  return {
    feature: featureId,
    title: f.fm.title,
    view: tech ? "technical" : "business",
    boxes: [...boxes.values()],
    links: [...links.values()],
    hidden,
    coverage: { steps: steps.length, seen: steps.filter((b) => b.seen || b.tested).length, decisions: decisions.length, unconfirmed: decisions.filter((b) => !b.seen && !b.tested && !b.confirmed).length, runs: runs.length },
    unseen,
    outdated,
  };
}

const plainLabel = (s: string) => s.replace(/<br\/>.*$/, "").replace(/<[^>]+>/g, "");

const SHAPE: Record<BoxKind, [string, string]> = {
  start: ["([", "])"],
  end: ["([", "])"],
  screen: ["[", "]"],
  action: ["(", ")"],
  system: ["[(", ")]"],
  decision: ["{", "}"],
  error: ["[/", "/]"],
  outcome: ["([", "])"],
  object: ["[/", "/]"],
};

const SYSTEM_LANE = "The system";
const GENERIC = /^(save|submit|ok|yes|confirm|send|next|done|apply|continue|update|create|add|go|finish)$/i;
const lcFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

/** "status → CANCELLED" for each field of an entity a screen or API moves. */
function movesOf(g: Graph, by: string, e: KbNode): string[] {
  const fields = (Array.isArray(e.fm.attrs.states) ? e.fm.attrs.states : []) as { transitions?: { by: string; to: string }[] }[];
  return [...new Set(fields.flatMap((x) => (x.transitions ?? []).filter((t) => t.by === by).map((t) => t.to)))];
}
const stateWord = (s: string) => lcFirst(s.toLowerCase().replace(/_/g, " "));

/**
 * The business process (process level 3: what happens, not how to click): a lane per role and one for the
 * system. A person's step is an action that leads to something the system does (a save, else a send, else
 * looking data up); screens, moves between them and the form's own checks are left out (they are the user
 * guide's). Then what the system does, the rules it decides by, the business objects it changes (and their
 * new state), and the outcomes: the message on success, each refusal.
 */
function businessLevel(
  g: Graph,
  f: KbNode,
  boxes: Map<string, ProcessBox>,
  links: Map<string, ProcessLink>,
  roles: Map<string, Map<string, number>>,
  saves: string[],
  loads: string[],
  runs: KbNode[],
): { boxes: ProcessBox[]; links: ProcessLink[]; roles: Map<string, Map<string, number>> } {
  const L = [...links.values()];
  const outOf = (id: string) => L.filter((l) => l.from === id);
  const nb = new Map<string, ProcessBox>();
  const nl = new Map<string, ProcessLink>();
  const nr = new Map<string, Map<string, number>>();
  const join = (from: string, to: string, lbl?: string, assoc?: true) => {
    const k = `${from} ${to}`;
    if (!nl.has(k)) nl.set(k, { from, to, ...(lbl ? { label: lbl } : {}), state: "code", ...(assoc ? { assoc } : {}) });
  };
  const actions = [...boxes.values()].filter((b) => b.kind === "action" && b.id.startsWith("A_"));
  // what each action leads to, until the next screen: [box, the link's label] in order
  const reach = (a: string, through: string[]) => {
    const out: { id: string; from: string; label?: string }[] = [];
    const walk = (id: string, from: string, depth: number) => {
      if (depth > 12) return;
      for (const l of outOf(id)) {
        const t = boxes.get(l.to);
        if (!t || l.to.startsWith("S_") || l.to === "end" || l.to === "start") continue;
        if (l.to.startsWith("V_")) {
          // the form's own check: passed through, its "no" left to the user guide
          for (const y of outOf(l.to).filter((x) => x.label !== "no")) walk2(y, from, depth);
          continue;
        }
        if (t.kind === "system" && !through.includes(l.to)) continue;
        if (out.some((x) => x.id === l.to)) continue;
        out.push({ id: l.to, from, label: l.label });
        if (t.kind === "error" || l.to.startsWith("M_")) continue;
        walk(l.to, l.to, depth + 1);
      }
    };
    const walk2 = (l: ProcessLink, from: string, depth: number) => {
      const t = boxes.get(l.to);
      if (!t || l.to.startsWith("S_") || l.to === "end") return;
      if (out.some((x) => x.id === l.to)) return;
      out.push({ id: l.to, from, label: undefined });
      walk(l.to, l.to, depth + 1);
    };
    walk(a, a, 0);
    return out;
  };
  // a person's steps: those that save; with none, those that send; with none, those that look data up
  const sends = [...boxes.values()].filter((b) => b.kind === "system" && !saves.includes(b.id) && !loads.includes(b.id)).map((b) => b.id);
  const tiers = [saves, [...saves, ...sends], [...saves, ...sends, ...loads]];
  let chosen: { a: ProcessBox; steps: ReturnType<typeof reach> }[] = [];
  for (const through of tiers) {
    chosen = actions.map((a) => ({ a, steps: reach(a.id, through) })).filter((x) => x.steps.some((s) => boxes.get(s.id)?.kind === "system"));
    if (chosen.length) break;
  }
  if (!chosen.length) return { boxes: [], links: [], roles: nr };
  // in the order people did them, else as the code has them
  const firstAt = (a: ProcessBox) => {
    let best = Number.POSITIVE_INFINITY;
    runs.forEach((r, i) => {
      const s = stepsOf(r).find((x) => (x.interaction && `A_${mid(x.interaction)}` === a.id) || (a.id.startsWith("A_rec_") && a.label.includes(quoted(x.text) ?? "\u0000")));
      if (s) best = Math.min(best, i * 10000 + s.n);
    });
    return best;
  };
  chosen = chosen.map((x, i) => ({ ...x, i, at: firstAt(x.a) })).sort((x, y) => x.at - y.at || x.i - y.i);

  const verbOf = (a: ProcessBox, written: string[]) => {
    const said = quoted(a.label) ?? a.label;
    return GENERIC.test(said.trim()) ? `Submits the ${written[0] ? lcFirst(written[0]) : lcFirst(f.fm.title)}` : said;
  };
  const tails: string[][] = [];
  chosen.forEach(({ a, steps }, n) => {
    const last = n === chosen.length - 1;
    const pid = `P_${a.id.slice(2)}`;
    const written = steps.flatMap((s) => (boxes.get(s.id)?.ref ? g.out(boxes.get(s.id)!.ref!, "writes").map((e) => e.fm.title) : []));
    nb.set(pid, { ...a, id: pid, kind: "action", label: verbOf(a, written) });
    const r = roles.get(a.id);
    if (r) nr.set(pid, r);
    const ids = new Map<string, string>([[a.id, pid]]);
    let tail: string[] = [pid];
    for (const s of steps) {
      const src = boxes.get(s.id)!;
      const from = ids.get(s.from) ?? pid;
      if (s.id.startsWith("M_")) {
        // the success message: the outcome of the last step; between steps the process goes on
        if (!last) continue;
        nb.set(s.id, { ...src, kind: "outcome", label: src.label.replace(/^Shows “(.*)”$/, "$1") });
        join(from, s.id, s.label);
        tail = [];
        continue;
      }
      if (src.kind === "error") {
        nb.set(s.id, { ...src, kind: "outcome", label: src.label.replace(/<br\/>.*$/, "").replace(/^Shows “(.*)”$/, "Refused: $1") });
        join(from, s.id, s.label ?? "no");
        continue;
      }
      if (src.kind === "system") {
        const e = src.ref ? g.byId.get(src.ref) : undefined;
        const changed = e ? g.out(e.fm.id, "writes") : [];
        nb.set(s.id, { ...src, label: changed.length ? `Saves the ${changed.map((x) => lcFirst(x.fm.title)).join(" and the ")}` : src.label.replace(/^Loads /, "Looks up the ").replace(/^Sends it to the server$/, "Records it") });
        for (const ent of changed) {
          const to = movesOf(g, e!.fm.id, ent);
          const oid = `O_${mid(s.id)}_${mid(ent.fm.id)}`;
          nb.set(oid, { id: oid, kind: "object", label: `${ent.fm.title}${to.length ? `: ${to.map(stateWord).join(" / ")}` : ""}`, state: "code", seen: src.seen, tested: src.tested, ref: ent.fm.id });
          join(s.id, oid, undefined, true);
        }
      } else nb.set(s.id, { ...src });
      join(from, s.id, s.label);
      ids.set(s.id, s.id);
      tail = [s.id];
    }
    // where its success path ends: the last step along "yes" (not a refusal)
    const ok = [...nl.values()].filter((l) => !l.assoc && l.label !== "no" && ids.has(l.from) && nb.get(l.to)?.kind !== "outcome");
    const ends = [...new Set(ok.map((l) => l.to))].filter((id) => !ok.some((l) => l.from === id));
    tails.push(tail.length ? (ends.length ? ends : tail) : []);
  });
  // start, the steps one after the other, and the outcome
  const first = `P_${chosen[0]!.a.id.slice(2)}`;
  const verb = /^(a|an|the|my|our|all)\b/i.test(f.fm.title) ? `Starts: ${f.fm.title}` : `Wants to ${lcFirst(f.fm.title)}`;
  nb.set("start", { ...(boxes.get("start") ?? { id: "start", state: "code", seen: 0, tested: 0 }), id: "start", kind: "start", label: verb });
  if (nr.has(first)) nr.set("start", nr.get(first)!);
  join("start", first);
  tails.forEach((t, n) => {
    const next = chosen[n + 1];
    if (!next || !t.length) return;
    for (const id of t) join(id, `P_${next.a.id.slice(2)}`, nb.get(id)?.kind === "decision" ? "yes" : undefined);
  });
  const lastTail = tails[tails.length - 1]!;
  if (lastTail.length) {
    const objs = [...nb.values()].filter((b) => b.kind === "object" && b.label.includes(": "));
    const done = objs.length ? objs.map((o) => o.label.replace(": ", " ")).join(", ") : "Done";
    const src = lastTail.map((id) => boxes.get(id)).filter((x): x is ProcessBox => !!x);
    nb.set("O_done", { id: "O_done", kind: "outcome", label: done.charAt(0).toUpperCase() + done.slice(1), state: "code", seen: Math.max(0, ...src.map((x) => x.seen)), tested: Math.max(0, ...src.map((x) => x.tested)) });
    for (const id of lastTail) join(id, "O_done", nb.get(id)?.kind === "decision" ? "yes" : undefined);
  }
  // the server's acceptance comes before what it saves, as a reader expects: P → Accepted? → yes → Saves
  const drop = (from: string, to: string) => nl.delete(`${from} ${to}`);
  for (const d of [...nb.values()].filter((b) => b.id.startsWith("D_"))) {
    const into = [...nl.values()].find((l) => l.to === d.id && !l.assoc);
    if (!into) continue;
    // the save it follows: back along the chain to the first system step
    let at = into.from;
    let sys: string | undefined;
    for (let i = 0; i < 6 && at; i++) {
      if (nb.get(at)?.kind === "system") sys = at;
      const back = [...nl.values()].find((l) => l.to === at && !l.assoc);
      if (!back || nb.get(back.from)?.kind === "action" || back.from === "start") break;
      at = back.from;
    }
    if (!sys) continue;
    const toSys = [...nl.values()].filter((l) => l.to === sys && !l.assoc);
    const yes = [...nl.values()].filter((l) => l.from === d.id && l.label !== "no");
    drop(into.from, d.id);
    for (const l of toSys) (drop(l.from, sys), join(l.from, d.id, l.label));
    join(d.id, sys, "yes");
    for (const l of yes) (drop(d.id, l.to), join(into.from, l.to, into.label));
  }
  // a step two roles do (the customer, or support for them): drawn in each one's lane
  for (const p of [...nb.values()].filter((b) => b.id.startsWith("P_"))) {
    const r = nr.get(p.id);
    if (!r || r.size < 2) continue;
    const [top, ...rest] = [...r].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    nr.set(p.id, new Map([top!]));
    nb.set(p.id, { ...p, seen: top![1] });
    for (const [role, times] of rest) {
      const id = `${p.id}__${slug(role)}`;
      nb.set(id, { ...p, id, seen: times });
      nr.set(id, new Map([[role, times]]));
      for (const l of [...nl.values()].filter((x) => x.to === p.id)) join(l.from, id, l.label);
      for (const l of [...nl.values()].filter((x) => x.from === p.id)) join(id, l.to, l.label);
    }
  }
  for (const l of nl.values()) if (nb.get(l.from)?.seen && nb.get(l.to)?.seen) l.state = "seen";
  return { boxes: [...nb.values()], links: [...nl.values()], roles: nr };
}

export const PROCESS_CLASSES = [
  "classDef code stroke-dasharray: 5 4,stroke:#9aa0a6,fill:#f6f7f8,color:#555",
  "classDef seen stroke:#3b6fd8,fill:#e8f0fe,color:#1a1a1a",
  "classDef test stroke:#2e8b57,fill:#e6f4ea,color:#1a1a1a",
  "classDef confirmed stroke:#1e7e34,stroke-width:3px,fill:#e6f4ea,color:#1a1a1a",
  "classDef edited stroke:#7c4dff,stroke-width:2px,fill:#f3eefe,color:#1a1a1a",
  "classDef stale stroke:#e67e22,fill:#fff3e0,color:#1a1a1a",
  "classDef err stroke:#c0392b,color:#7f1d1d",
  "classDef obj fill:#fff8e1,stroke:#c9a227,color:#333",
];

/** The model as Mermaid, with a comment that maps boxes to KB pages (the studio opens them on a click). */
export function processMermaid(m: ProcessModel): string {
  // the business view reads left to right, like a swimlane diagram; the technical one top to bottom
  const lines = [m.view === "business" ? "flowchart LR" : "flowchart TD"];
  const lanes = new Set(m.boxes.map((b) => b.lane).filter(Boolean));
  const shape = (b: ProcessBox) => {
    const [a, z] = SHAPE[b.kind];
    const count = b.kind === "start" || b.kind === "end" || b.kind === "object" ? "" : b.seen || b.tested ? `<br/><small>${[b.seen ? `seen ${b.seen}×` : "", b.tested ? `tested ${b.tested}×` : ""].filter(Boolean).join(", ")}</small>` : "";
    const fresh = b.fresh ? " (new)" : "";
    return `${b.id}${a}"${label(b.label.replace(/<br\/>/g, "\u0000").replace(/<small>|<\/small>/g, "\u0001")).replace(/\u0000/g, "<br/>").replace(/\u0001/g, "")}${fresh}${count}"${z}`;
  };
  const classOf = (b: ProcessBox) => `:::${b.state}`;
  if (lanes.size > 1) {
    for (const lane of [...lanes].sort()) {
      lines.push(`  subgraph lane_${slug(lane!)}["${label(lane!)}"]`);
      for (const b of m.boxes.filter((x) => x.lane === lane)) lines.push(`    ${shape(b)}${classOf(b)}`);
      lines.push("  end");
    }
    for (const b of m.boxes.filter((x) => !x.lane || !lanes.has(x.lane))) lines.push(`  ${shape(b)}${classOf(b)}`);
  } else for (const b of m.boxes) lines.push(`  ${shape(b)}${classOf(b)}`);
  const style: string[] = [];
  m.links.forEach((l, i) => {
    const text = [l.label, l.ms !== undefined && m.view === "technical" ? `${l.ms < 1000 ? `${l.ms} ms` : `${(l.ms / 1000).toFixed(1)} s`}` : ""].filter(Boolean).join(", ");
    lines.push(`  ${l.from} ${l.assoc ? "-.-" : l.state === "code" ? "-.->" : "-->"}${text ? `|"${label(text)}"|` : ""} ${l.to}`);
    if (l.slow) style.push(`  linkStyle ${i} stroke:#c0392b,stroke-width:2px`);
  });
  lines.push(...style, ...PROCESS_CLASSES.map((c) => `  ${c}`));
  const errs = m.boxes.filter((b) => b.kind === "error" || (b.kind === "outcome" && b.id.startsWith("X_"))).map((b) => b.id);
  if (errs.length) lines.push(`  class ${errs.join(",")} err`);
  const objs = m.boxes.filter((b) => b.kind === "object").map((b) => b.id);
  if (objs.length) lines.push(`  class ${objs.join(",")} obj`);
  const refs = Object.fromEntries(m.boxes.filter((b) => b.ref).map((b) => [b.id, b.ref]));
  lines.push(`  %% kbx-links ${JSON.stringify(refs)}`);
  return lines.join("\n");
}

/** The lines under the diagram: what is seen, what to record next, how to read it. */
export function processNotes(m: ProcessModel): string {
  const c = m.coverage;
  const out = [`**${c.seen} of ${c.steps} steps seen** in ${c.runs} recording${c.runs === 1 ? "" : "s"}, walk${c.runs === 1 ? "" : "s"} or test${c.runs === 1 ? "" : "s"}${c.decisions ? `; ${c.unconfirmed} of ${c.decisions} decision${c.decisions === 1 ? "" : "s"} not seen or confirmed yet` : ""}.${m.hidden ? ` ${m.hidden} more step${m.hidden === 1 ? " is" : "s are"} left out to keep it readable.` : ""}`];
  if (m.unseen.length) out.push(`Not seen yet (record these next): ${m.unseen.slice(0, 5).map((u) => `_${u.path}_`).join("; ")}${m.unseen.length > 5 ? `; and ${m.unseen.length - 5} more` : ""}.`);
  out.push("_Solid: seen in a recording or walk (blue) or a test (green). Dashed grey: found in the code, not seen yet. Thick green border: confirmed by a person. Purple: edited by a person. Orange: what it stood for is gone or retired. Red arrow: a slow answer._");
  return out.join("\n\n");
}

export interface ProcessCheck {
  feature: string;
  title: string;
  /** People's edits whose box is no longer drawn (the code or the recordings changed under it). */
  outdated: string[];
  /** Boxes whose KB page is gone or retired. */
  stale: string[];
  /** Boxes drawn now that the last snapshot did not have. */
  fresh: string[];
  /** Paths found in the code nobody recorded yet. */
  unseen: number;
  /** The box ids to keep as the next snapshot. */
  snapshot: string[];
}

/**
 * kbx verify: each feature's process checked against the KB as it is now. Reports edits that lost their box,
 * boxes whose page is gone or retired, what is new since the last check and what is still to record; returns
 * the snapshot to keep, so the next drawing marks what is new after it.
 */
export function checkProcesses(g: Graph, o: Pick<ProcessOptions, "data" | "claims"> = {}): ProcessCheck[] {
  const out: ProcessCheck[] = [];
  for (const f of g.select("Feature")) {
    const m = processModel(g, f.fm.id, { data: o.data, claims: o.claims, maxBoxes: Number.MAX_SAFE_INTEGER });
    if (!m) continue;
    out.push({
      feature: f.fm.id,
      title: f.fm.title,
      outdated: m.outdated,
      stale: m.boxes.filter((b) => b.state === "stale").map((b) => plainLabel(b.label)),
      fresh: m.boxes.filter((b) => b.fresh).map((b) => plainLabel(b.label)),
      unseen: m.unseen.length,
      snapshot: m.boxes.map((b) => b.id).sort(),
    });
  }
  return out;
}
