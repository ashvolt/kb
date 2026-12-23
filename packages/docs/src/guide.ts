/**
 * The user guide of a feature (process level 5: how to do it, step by step): the steps a person took in the
 * best recording of it, told as instructions ("Click “Cancel order”", "Fill in Reason"), the messages the
 * app shows, and what to do when it says no (the form's checks and the server's refusals, from the
 * technical process). Values people typed are never in it, masked or not: a guide says which field, not
 * what someone entered. Without a recording, the steps the code shows, marked as not recorded yet.
 * Screenshots stay on the machine that recorded (they may show real data).
 */
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";
import { escapeMd } from "./query.js";
import { buildReport, isRun, runKind, type ReportStep } from "./workflow.js";
import { featureRuns, processModel } from "./process.js";

const md = (s: string) => escapeMd(s);
const stepsOf = (n: KbNode) => (Array.isArray(n.fm.attrs.steps) ? (n.fm.attrs.steps as { kind: string; status?: number; failed?: string }[]) : []);

/** A recorded step as an instruction; undefined for one a reader need not do ("Arrives at …"). */
export function instruction(s: ReportStep): string | undefined {
  const a = s.action;
  if (s.field && /^(fill|select)$/.test(s.kind)) return s.kind === "select" ? `Choose an option in **${md(s.field)}**` : `Fill in **${md(s.field)}**`;
  const rules: [RegExp, (m: RegExpMatchArray) => string | undefined][] = [
    [/^Starts on (.+)$/, (m) => `Open **${md(m[1]!)}**`],
    [/^Arrives at /, () => undefined],
    [/^Sees /, () => undefined],
    [/^Clicks (.+)$/, (m) => `Click ${md(m[1]!)}`],
    [/^Double-clicks (.+)$/, (m) => `Double-click ${md(m[1]!)}`],
    [/^Submits with (.+?)( \(.+ key\))?$/, (m) => `Press ${md(m[1]!)}`],
    [/^Presses (.+) in (.+)$/, (m) => `Press ${md(m[1]!)} in ${md(m[2]!)}`],
    [/^Ticks (.+)$/, (m) => `Tick ${md(m[1]!)}`],
    [/^Unticks (.+)$/, (m) => `Untick ${md(m[1]!)}`],
    [/^Changes (.+)$/, (m) => `Change ${md(m[1]!)}`],
    [/^Empties (.+)$/, (m) => `Clear ${md(m[1]!)}`],
    [/^Fills in (.+)$/, (m) => `Fill in ${md(m[1]!)}`],
    [/^Chooses (?:“.*” )?in (.+)$/, (m) => `Choose an option in ${md(m[1]!)}`],
    [/^Enters (?:“.*” )?in (.+)$/, (m) => `Fill in ${md(m[1]!)}`],
    [/^(Closes tab .+|Goes to tab .+|.+ opens in a new tab.*)$/, (m) => md(m[1]!)],
  ];
  for (const [re, f] of rules) {
    const m = a.match(re);
    if (m) return f(m);
  }
  return md(a);
}

/** The best run to teach from: a person's recording over a test over a walk; one that worked; the latest. */
export function guideRun(g: Graph, featureId: string): KbNode | undefined {
  const f = g.byId.get(featureId);
  if (!f) return undefined;
  const screens = new Set(g.in(featureId, "implements").map((n) => n.fm.id));
  const runs = featureRuns(g, featureId, screens).filter(isRun);
  const rank = (r: KbNode) => {
    const kind = runKind(r);
    const failed = stepsOf(r).some((s) => (s.status ?? 0) >= 400 || s.failed) || r.fm.attrs.outcome === "failed";
    return (failed ? 10 : 0) + (kind === "session" ? 0 : kind === "test" ? 1 : 2);
  };
  const at = (r: KbNode) => String(r.fm.attrs.recordedAt ?? "");
  return [...runs].sort((a, b) => rank(a) - rank(b) || at(b).localeCompare(at(a)) || a.fm.id.localeCompare(b.fm.id))[0];
}

/** The guide's steps and its "if something goes wrong", as Markdown. */
export function guideMarkdown(g: Graph, featureId: string, link: (n: KbNode) => string): string | undefined {
  const f = g.byId.get(featureId);
  if (!f || f.fm.type !== "Feature") return undefined;
  const tech = processModel(g, featureId, { view: "technical" });
  const run = guideRun(g, featureId);
  const out: string[] = [];
  if (run) {
    const r = buildReport(run, g.byId, { values: "masked" });
    const who = typeof run.fm.attrs.role === "string" ? ` as ${md(run.fm.attrs.role)}` : "";
    out.push(`_From ${runKind(run) === "session" ? "a recording" : runKind(run) === "test" ? "a test run" : "a walk"}${who} (${link(run)}). The values typed there are not shown: use your own._`, "");
    let n = 0;
    for (const p of r.parts) {
      const lines: string[] = [];
      for (const s of p.steps) {
        const i = instruction(s);
        if (!i) continue;
        const shows = s.shows.length ? ` The app shows “${s.shows.map(md).join("”, “")}”.` : "";
        lines.push(`${++n}. ${i}.${shows}`);
      }
      if (!lines.length) continue;
      if (r.parts.length > 1) out.push(`**${md(p.title)}**`, "");
      out.push(...lines, "");
    }
  } else if (tech) {
    // not recorded yet: the steps the code shows, in order
    out.push("_Not recorded yet: these steps are read from the code. Record it (kbx watch) to check them._", "");
    let n = 0;
    for (const b of tech.boxes) {
      if (b.kind === "screen") out.push(`${++n}. Open **${md(b.label.replace(/<br\/>.*$/, ""))}**.`);
      else if (b.kind === "action" && b.id.startsWith("A_")) out.push(`${++n}. ${md(b.label.replace(/^Clicks /, "Click ").replace(/^Submits /, "Press "))}.`);
    }
    out.push("");
  }
  if (!out.length) return undefined;
  // what the app may say no to, and what to do
  const errs = tech?.boxes.filter((b) => b.kind === "error") ?? [];
  if (errs.length) {
    out.push("**If something goes wrong**", "");
    for (const e of errs) {
      const msg = e.label.replace(/<br\/>.*$/, "");
      const said = msg.match(/^Shows “(.*)”$/)?.[1];
      const form = e.id.endsWith("_v");
      const check = tech!.boxes.find((b) => b.kind === "decision" && tech!.links.some((l) => l.from === b.id && l.to === e.id));
      const why = check?.label.match(/\((.+)\)/)?.[1];
      out.push(`- ${said ? `The app shows “${md(said)}”` : "The app refuses it"}: ${form ? `a field is missing or wrong${why ? ` (${md(why)})` : ""}. Correct it and try again.` : `the system does not accept it${why ? ` (${md(why)})` : ""}. This is a rule of the business, not a fault: check the case, or ask the team that owns it.`}`);
    }
    out.push("");
  }
  return out.join("\n").trim();
}
