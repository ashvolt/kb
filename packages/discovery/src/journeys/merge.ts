/**
 * The autopilot walks only what is missing, so a module's flow is made of several walks: each page as it was
 * last walked, in the order the pages were first reached. Recordings by people are never merged.
 */
import path from "node:path";
import type { WalkedPage } from "../record/session.js";
import type { RawJourney, RawStep } from "./steps.js";

type Session = NonNullable<RawJourney["session"]>;
interface Piece {
  entry: WalkedPage;
  /** Which session it is from. */
  of: number;
  steps: RawStep[];
  ms: number;
}

/** Walks of one module in one role, as one. `live`: pages the KB still has; pieces of other pages are left out. */
export function mergeWalks(walks: RawJourney[], live?: (page: string) => boolean): RawJourney {
  const all = [...walks].sort((a, b) => a.session!.recordedAt.localeCompare(b.session!.recordedAt));
  const newest = all[all.length - 1]!;
  // walks from before kbx noted where each page starts cannot be cut: the first new walk covers everything anyway
  const cut = all.filter((j) => j.session!.walk);
  if (!newest.session!.walk) return newest;

  const pieces = new Map<string, Piece[]>();
  const unreached = new Map<string, NonNullable<Session["unreached"]>[number]>();
  const background = new Map<string, Session["background"][number]>();
  const code: Record<string, string> = {};
  let prelude: Piece | undefined;
  for (const [of, j] of cut.entries()) {
    const ses = j.session!;
    const walk = ses.walk ?? [];
    const upTo = (i: number) => walk[i]?.from ?? Infinity;
    const between = (from: number, to: number) => j.steps.filter((s) => (s.t ?? 0) >= from && (s.t ?? 0) < to);
    prelude ??= { entry: { page: "", how: "all", from: 0, done: true, clicked: [], absent: [] }, of, steps: between(-1, upTo(0)), ms: Math.min(upTo(0), ses.durationMs) };
    for (const [i, entry] of walk.entries()) {
      const piece: Piece = { entry, of, steps: between(entry.from, upTo(i + 1)), ms: Math.min(upTo(i + 1), ses.durationMs) - entry.from };
      const had = pieces.get(entry.page);
      const whole = entry.how === "all" && entry.done;
      if (whole || !had) pieces.set(entry.page, [piece]);
      else if (entry.how === "rest") had.push(piece);
      // else: a page only passed for an id, not reached, or left halfway: what is known of it stays
      if (entry.how !== "miss") unreached.delete(entry.page);
      if (ses.code?.[entry.page] && (whole || !had)) code[entry.page] = ses.code[entry.page]!;
    }
    for (const u of ses.unreached ?? []) unreached.set(u.page ?? u.path, u);
    for (const b of ses.background) background.set(`${b.method} ${b.path}`, b);
  }
  // pages an action led to: as old as the first walk that saw them
  for (const j of cut) for (const [p, h] of Object.entries(j.session!.code ?? {})) code[p] ??= h;

  const kept = [...(prelude ? [prelude] : []), ...[...pieces].filter(([p]) => !live || live(p)).flatMap(([, x]) => x)];
  const used = [...new Set([...kept.map((p) => p.of), cut.length - 1])].sort((a, b) => a - b);
  const steps: RawStep[] = [];
  let at = 0;
  for (const p of kept) {
    const dir = cut[p.of]!.session!.dir;
    for (const s of p.steps)
      steps.push({
        ...s,
        ...(s.kind === "open" && steps.length ? { kind: "see" as const } : {}),
        ...(s.t !== undefined ? { t: at + s.t - p.entry.from } : {}),
        ...(s.shot ? { shot: path.join(dir, s.shot) } : {}),
        ...(used.length > 1 && s.n ? { part: used.indexOf(p.of) } : {}),
      } as RawStep);
    at += p.ms;
  }
  const gone = (u: { page?: string }) => !!u.page && !!live && !live(u.page);
  return {
    ...newest,
    steps,
    session: {
      ...newest.session!,
      durationMs: at,
      background: [...background.values()],
      unreached: [...unreached.values()].filter((u) => !gone(u)),
      walk: kept.filter((p) => p.entry.page && p.entry.how !== "miss").map((p) => p.entry),
      code,
      ...(used.length > 1 ? { parts: used.map((i) => ({ file: cut[i]!.file, recordedAt: cut[i]!.session!.recordedAt })) } : {}),
    },
  };
}
