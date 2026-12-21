/**
 * How fast the screen answered each step of a recording, from what the browser measured itself:
 * screen changes, long tasks, layout shifts, paints, page loads and downloaded files (see the page
 * script). Only times, sizes and file paths are kept; never what a file or the screen held.
 */
import { scrubPath } from "../journeys/steps.js";
import type { PerfItem, SessionStep, StepPerf } from "./session.js";

/** The screen counts as ready once it has not changed for this long. */
export const QUIET_MS = 700;
/** A step is measured for at most this long. */
const CAP_MS = 15_000;
/** Steps that make the app do something (typing into a field is not waited for). */
const ANSWERED = new Set(["open", "see", "click", "dblclick", "submit", "select", "press", "check"]);

type Item = PerfItem & { tab?: number };

const sameTab = (a: number | undefined, b: number | undefined) => a === undefined || b === undefined || a === b;

/** A downloaded file's name: its path on the app's own origin (ids scrubbed), else the other site's host. */
export function fileOf(url: string | undefined, origin: string): string {
  if (!url) return "?";
  try {
    const u = new URL(url);
    return u.origin === origin ? scrubPath(u.pathname) : u.host;
  } catch {
    return "?";
  }
}

/** Sets `perf` on the steps. `ended`: when the last call each step caused answered (epoch ms). */
export function perfOf<S extends SessionStep & { at: number }>(steps: S[], items: Item[], ended: Map<S, number>, o: { startedAt: number; stoppedAt: number; origin: string }) {
  if (!items.length) return;
  const all = [...items].filter((x) => x.t >= o.startedAt - 30_000 && x.t <= o.stoppedAt + 50).sort((a, b) => a.t - b.t);
  const navs = all.filter((x) => x.type === "nav");
  const used = new Set<Item>();
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (!ANSWERED.has(s.kind) || s.site) continue;
    const next = steps[i + 1];
    const end = Math.min(next ? next.at : o.stoppedAt, s.at + CAP_MS);
    const before = [...steps.slice(0, i)].reverse().find((x) => sameTab(x.tab, s.tab));
    const mine = all.filter((x) => sameTab(x.tab, s.tab));
    const perf: StepPerf = {};
    let from = s.at;

    // a full page load that started after the step before (the click that caused it) and up to this screen
    if (s.kind === "open" || s.kind === "see") {
      const nav = [...navs].reverse().find((n) => !used.has(n) && sameTab(n.tab, s.tab) && n.t <= s.at + 50 && s.at - n.t < 30_000 && n.t >= o.startedAt - 50 && (!before || n.t > before.at));
      if (nav) {
        used.add(nav);
        from = nav.t;
        const nextNav = navs.find((n) => n.t > nav.t && sameTab(n.tab, s.tab))?.t ?? Infinity;
        const paints = mine.filter((x) => x.t >= nav.t && x.t < nextNav);
        const fcp = paints.find((x) => x.type === "fcp");
        const lcp = [...paints].reverse().find((x) => x.type === "lcp" && x.t < end);
        const load: NonNullable<StepPerf["load"]> = {};
        if (typeof nav.ttfb === "number" && nav.ttfb > 0) load.ttfbMs = nav.ttfb;
        if (fcp) load.fcpMs = Math.round(fcp.t - nav.t);
        if (lcp) load.lcpMs = Math.round(lcp.t - nav.t);
        if (typeof nav.dcl === "number" && nav.dcl > 0) load.domMs = nav.dcl;
        if (typeof nav.load === "number" && nav.load > 0) load.loadMs = nav.load;
        if (Object.keys(load).length) perf.load = load;
      }
    }

    // ready: the step's calls answered, then the screen quiet for QUIET_MS
    const ticks = mine.filter((x) => x.type === "change" && x.t >= from && x.t < end).map((x) => x.t);
    const callsEnd = ended.get(s);
    if (ticks.length || callsEnd !== undefined || perf.load) {
      let cur = Math.max(from, Math.min(callsEnd ?? from, end));
      let quiet = false;
      for (const t of ticks) {
        if (t <= cur) continue;
        if (t - cur > QUIET_MS) {
          quiet = true;
          break;
        }
        cur = t;
      }
      perf.readyMs = Math.max(0, Math.round(cur - from));
      if (!quiet && end - cur < QUIET_MS && (ticks.length || callsEnd !== undefined)) perf.busy = true;
      const upTo = Math.min(end, cur + 500);
      const within = mine.filter((x) => x.t >= from && x.t < upTo);
      const long = within.filter((x) => x.type === "long" && (x.ms ?? 0) > 0);
      if (long.length) perf.longTasks = { count: long.length, totalMs: long.reduce((n, x) => n + x.ms!, 0), longestMs: Math.max(...long.map((x) => x.ms!)) };
      const shift = within.filter((x) => x.type === "shift").reduce((n, x) => n + (x.v ?? 0), 0);
      if (shift >= 0.001) perf.shift = Math.round(shift * 10000) / 10000;
      const files = within.filter((x) => x.type === "res");
      if (files.length) {
        const slow = files.reduce((a, b) => ((b.ms ?? 0) > (a.ms ?? 0) ? b : a));
        perf.downloads = { count: files.length, bytes: files.reduce((n, x) => n + (x.bytes ?? 0), 0) };
        if ((slow.ms ?? 0) > 0) perf.downloads.slowest = { file: fileOf(slow.url, o.origin), ...(slow.kind ? { kind: slow.kind } : {}), ms: slow.ms!, bytes: slow.bytes ?? 0 };
      }
    }
    if (Object.keys(perf).length) s.perf = perf;
  }
}
