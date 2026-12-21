/**
 * What recorded runs already show, so the autopilot walks only the rest.
 *
 * A page is covered when a run in the same role reached it and its code has not changed since: every
 * recording carries a fingerprint of the code behind each page. It does not matter who made the run (a
 * person, an earlier walk, a journey test). An action is covered when some page that is itself covered had it.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { KbNode } from "@kbx/spec";
import type { ModuleWalk, WalkPage } from "./autopilot.js";
import type { WalkedPage } from "./session.js";

const live = (n: KbNode) => n.fm.status !== "deprecated" && n.fm.status !== "stale";

/** A page and the components it renders, directly or through others. */
export function shownOn(page: KbNode, byId: Map<string, KbNode>): Set<string> {
  const set = new Set([page.fm.id]);
  const stack = [page.fm.id];
  while (stack.length)
    for (const c of byId.get(stack.pop()!)?.fm.edges.renders ?? [])
      if (!set.has(c)) {
        set.add(c);
        stack.push(c);
      }
  return set;
}

/**
 * A fingerprint per page: the content of the files its page, components and actions come from. Whole files,
 * so an edit elsewhere in one of them counts as a change too: a page is walked once too often, not too rarely.
 * What the server does is not in it.
 */
export async function codePrints(nodes: KbNode[], repo: string): Promise<Record<string, string>> {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const acts = nodes.filter((n) => n.fm.type === "Interaction" && live(n));
  const hashes = new Map<string, Promise<string>>();
  const hashOf = (f: string) => {
    if (!hashes.has(f))
      hashes.set(
        f,
        readFile(path.resolve(repo, f), "utf8").then(
          (t) => createHash("sha1").update(t.replace(/\r\n/g, "\n")).digest("hex"),
          () => "missing",
        ),
      );
    return hashes.get(f)!;
  };
  const out: Record<string, string> = {};
  for (const p of nodes) {
    if (p.fm.type !== "Page" || !live(p)) continue;
    const here = shownOn(p, byId);
    const parts = [...[...here].map((id) => byId.get(id)), ...acts.filter((a) => (a.fm.edges.part_of ?? []).some((x) => here.has(x)))];
    const files = [...new Set(parts.flatMap((n) => n?.fm.evidence.code ?? []).map((e) => e.replace(/#.*$/, "")))].sort();
    const h = createHash("sha1");
    for (const f of files) h.update(`${f}\n${await hashOf(f)}\n`);
    out[p.fm.id] = h.digest("hex").slice(0, 12);
  }
  return out;
}

export interface CoverageOptions {
  /** Fingerprints of the code as it is now (codePrints). */
  prints: Record<string, string>;
  role?: string;
  /** The app has at most one role: a recording that names none is in that role. */
  soleRole?: boolean;
  /** Is this recording on this machine? Walks count only then: a new walk is merged with the earlier ones' files. */
  hasSession?: (file: string) => boolean;
  /** Routes with an id given in the settings. */
  sampleIds?: Record<string, string[]>;
}

export interface GapPage extends WalkPage {
  /** all: walk the whole page; rest: only actions nobody tried yet. */
  how: "all" | "rest";
  why: string;
}
export interface GapWalk extends Omit<ModuleWalk, "pages"> {
  pages: GapPage[];
}
export interface CoveredPage {
  id: string;
  title: string;
  route: string;
  by: "person" | "walk" | "test";
  flow: string;
  /** Set for a page that could not be reached, for a reason another try would not change. */
  note?: string;
}
export interface Gaps {
  todo: GapWalk[];
  covered: CoveredPage[];
  /** Actions some covered page already had. */
  actionsDone: Set<string>;
}

type Step = { kind: string; page?: string; interaction?: string; failed?: string; status?: number; causedBy?: number; n: number; tab?: number };
interface Seen {
  flow: string;
  by: CoveredPage["by"];
  at: string;
  print?: string;
  actions: Set<string>;
  absent: Set<string>;
  failed: boolean;
}

/** Another try gives the same answer until the code (or sampleIds) changes. */
const SETTLED = /^(redirected to|needs an id)/;

/** The walk without what is already recorded, with a reason for every page that is left. */
export function gapsOf(plan: ModuleWalk[], nodes: KbNode[], o: CoverageOptions): Gaps {
  const name = (r: unknown) => (r === undefined || r === "" ? "default" : String(r));
  const sameRole = (r: unknown) => name(r) === name(o.role) || (!!o.soleRole && (name(r) === "default" || name(o.role) === "default"));
  const seen = new Map<string, Seen[]>();
  const unreached = new Map<string, { why: string; at: string; print?: string; flow: string }>();
  const newer = (a: string, b: string | undefined) => !b || a > b;

  for (const f of nodes) {
    const a = f.fm.attrs as Record<string, unknown>;
    if (f.fm.type !== "UserFlow" || !live(f) || !["recording", "trace"].includes(String(a.source)) || !sameRole(a.role)) continue;
    const walk = a.mode === "auto";
    const files = ((a.parts as { file: string }[] | undefined)?.map((p) => p.file) ?? [a.file]).map(String);
    if (walk && o.hasSession && !files.every(o.hasSession)) continue;
    const by = walk ? "walk" : a.source === "trace" ? "test" : "person";
    const at = String(a.recordedAt ?? (a.outcome as { ranAt?: string } | undefined)?.ranAt ?? "");
    const code = (a.code ?? {}) as Record<string, string>;
    const walked = (a.walk ?? {}) as Record<string, { clicked?: string[]; absent?: string[] }>;
    const mine = new Map<string, Seen>();
    const on = (p: string) => {
      const s = mine.get(p) ?? { flow: f.fm.id, by, at, print: code[p], actions: new Set(walked[p]?.clicked), absent: new Set(walked[p]?.absent), failed: false };
      mine.set(p, s);
      return s;
    };
    // the walk knows its pages, also where a step's path does not tell (/404 is recorded as /:param)
    for (const p of Object.keys(walked)) on(p);
    // each tab is on a page of its own
    const pageIn = new Map<number, string | undefined>();
    const pageOf = new Map<number, string | undefined>();
    let last = 0;
    for (const s of (Array.isArray(a.steps) ? a.steps : []) as Step[]) {
      if (s.kind === "call") {
        const p = pageOf.get(s.causedBy ?? last);
        // blocked on purpose, or cut off by leaving the page: no failure of the page
        if (p && ((s.status ?? 0) >= 500 || (s.failed && !/block|abort/i.test(s.failed)))) on(p).failed = true;
        continue;
      }
      const tab = s.tab ?? 1;
      if (s.kind === "open" || s.kind === "see") pageIn.set(tab, s.page);
      const p = pageIn.get(tab);
      pageOf.set(s.n, p);
      last = s.n;
      if (!p) continue;
      const here = on(p);
      if (s.interaction) here.actions.add(s.interaction);
    }
    for (const [p, s] of mine) seen.set(p, [...(seen.get(p) ?? []), s]);
    if (walk)
      for (const u of (a.unreached ?? []) as { path: string; why: string; page?: string; code?: string }[]) {
        const key = u.page ?? u.path;
        if (newer(at, unreached.get(key)?.at)) unreached.set(key, { why: u.why, at, flow: f.fm.id, ...(u.code ? { print: u.code } : {}) });
      }
  }

  const fresh = (p: string) => (seen.get(p) ?? []).filter((s) => s.print !== undefined && s.print === o.prints[p]).sort((x, y) => y.at.localeCompare(x.at));
  const actionsDone = new Set<string>();
  for (const p of seen.keys()) for (const s of fresh(p)) for (const x of s.actions) actionsDone.add(x);

  const covered: CoveredPage[] = [];
  const todo: GapWalk[] = [];
  for (const m of plan) {
    const pages: GapPage[] = [];
    for (const p of m.pages) {
      const runs = seen.get(p.id) ?? [];
      const ok = fresh(p.id);
      const miss = unreached.get(p.id) ?? unreached.get(p.route);
      const cover = (c: { by: CoveredPage["by"]; flow: string }, note?: string) => covered.push({ id: p.id, title: p.title, route: p.route, by: c.by, flow: c.flow, ...(note ? { note } : {}) });
      const all = (why: string) => pages.push({ ...p, how: "all", why });
      // a run by a person or a test after the walk that missed it settles it
      if (miss && !ok.some((s) => s.by !== "walk" && s.at > miss.at)) {
        if (SETTLED.test(miss.why) && miss.print === o.prints[p.id] && miss.print !== undefined && !(/^needs an id/.test(miss.why) && o.sampleIds?.[p.route]?.length)) cover({ by: "walk", flow: miss.flow }, miss.why);
        else all(`not reached last time (${miss.why})`);
      } else if (!runs.length) all("never recorded");
      else if (!ok.length) all(runs.some((s) => s.print) ? "its code changed since it was recorded" : "recorded without a code version");
      else if (ok[0]!.failed) all("a call failed on it last time");
      else {
        const rest = p.actions.filter((x) => !actionsDone.has(x.id) && !ok.some((s) => s.absent.has(x.id)));
        if (rest.length) pages.push({ ...p, actions: rest, how: "rest", why: `${rest.length} action${rest.length === 1 ? "" : "s"} not tried yet` });
        else cover(ok[0]!);
      }
    }
    if (pages.length) todo.push({ ...m, pages });
  }
  return { todo, covered, actionsDone };
}

/** How a walked page is told in a session: see WalkedPage. */
export const walkedAttrs = (walk: WalkedPage[]) => {
  const out: Record<string, { clicked: string[]; absent: string[] }> = {};
  for (const w of walk) {
    const x = (out[w.page] ??= { clicked: [], absent: [] });
    x.clicked = [...new Set([...x.clicked, ...w.clicked])].sort();
    x.absent = [...new Set([...x.absent, ...w.absent])].filter((id) => !x.clicked.includes(id)).sort();
  }
  return out;
};
