/**
 * What recorded workflows say about the KB that the code scan found (kbx record, the autopilot, HAR
 * files and traces): actions and calls the scan missed, errors during a recorded path, slow calls,
 * actions that call a different API than the code says, and pages and endpoints a recording reached.
 * A recording never changes a field; these are checks that feed the review queue.
 */
import type { KbNode } from "@kbx/spec";
import type { Check } from "./verify.js";

interface Step {
  n: number;
  kind: string;
  text: string;
  page?: string;
  interaction?: string;
  endpoint?: string;
  unmatched?: true;
  inferred?: true;
  status?: number;
  ms?: number;
  failed?: string;
  causedBy?: number;
}

const RECORDED = new Set(["recording", "har", "trace"]);
const BLOCKED = /blocked/i;

/** "< 500 ms", "p95 ≤ 2 s", "300ms": a time target in ms, or undefined. */
export function targetMs(target: unknown): number | undefined {
  if (typeof target === "number") return target;
  if (typeof target !== "string") return undefined;
  const m = target.match(/(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|seconds?)\b/i);
  if (!m) return undefined;
  const v = Number(m[1]);
  return /^m/i.test(m[2]!) ? v : v * 1000;
}

export function recordingChecks(nodes: KbNode[], o: { slowMs?: number } = {}): Map<string, Check[]> {
  const out = new Map<string, Check[]>();
  const add = (id: string, c: Check) => {
    const list = out.get(id) ?? out.set(id, []).get(id)!;
    if (!list.some((x) => x.message === c.message)) list.push(c);
  };
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  // NFR time targets for the endpoints they are linked with (either direction)
  const nfrFor = new Map<string, { id: string; ms: number }>();
  for (const n of nodes) {
    if (n.fm.type !== "NFR") continue;
    const ms = targetMs(n.fm.attrs.target);
    if (ms === undefined) continue;
    for (const ids of Object.values(n.fm.edges)) for (const id of ids ?? []) if (byId.get(id)?.fm.type === "Endpoint") nfrFor.set(id, { id: n.fm.id, ms });
  }
  for (const n of nodes)
    if (n.fm.type === "Endpoint")
      for (const ids of Object.values(n.fm.edges)) for (const id of ids ?? []) {
        const t = byId.get(id);
        const ms = t?.fm.type === "NFR" ? targetMs(t.fm.attrs.target) : undefined;
        if (ms !== undefined) nfrFor.set(n.fm.id, { id: t!.fm.id, ms });
      }
  const slowDefault = o.slowMs ?? 1000;

  for (const flow of nodes) {
    if (flow.fm.type !== "UserFlow" || !RECORDED.has(String(flow.fm.attrs.source)) || flow.fm.status === "deprecated") continue;
    const steps = (Array.isArray(flow.fm.attrs.steps) ? flow.fm.attrs.steps : []) as Step[];
    const fid = flow.fm.id;
    const missedActs = steps.filter((s) => (s.kind === "click" || s.kind === "submit") && s.unmatched);
    if (missedActs.length)
      add(fid, {
        check: "recording",
        outcome: "warn",
        message: `${missedActs.length} recorded action(s) match no action found in the code: ${list(missedActs.map((s) => s.text))} (a dynamic template or a third-party component the scan cannot read?)`,
      });
    const calls = steps.filter((s) => s.kind === "call");
    const missedCalls = calls.filter((s) => s.unmatched);
    if (missedCalls.length)
      add(fid, {
        check: "recording",
        outcome: "warn",
        message: `${missedCalls.length} recorded call(s) match no endpoint in the KB: ${list(missedCalls.map((s) => stripStatus(s.text)))} (a route the scan missed, or an external API)`,
      });
    for (const c of calls) {
      if (c.failed && BLOCKED.test(c.failed)) continue; // the autopilot blocked it on purpose
      if (c.status !== undefined && c.status >= 400) add(fid, { check: "recording", outcome: "warn", message: `${stripStatus(c.text)} answered ${c.status} during the recording` });
      else if (c.failed) add(fid, { check: "recording", outcome: "warn", message: `${stripStatus(c.text)} failed during the recording (${c.failed})` });
      if (c.ms !== undefined) {
        const nfr = c.endpoint ? nfrFor.get(c.endpoint) : undefined;
        const limit = nfr?.ms ?? slowDefault;
        if (c.ms > limit) {
          const msg = `${stripStatus(c.text)} took ${c.ms} ms in a recording (target ${limit} ms${nfr ? ` from ${nfr.id}` : ", record.slowMs"})`;
          add(fid, { check: "recording", outcome: "info", message: msg });
          if (c.endpoint) add(c.endpoint, { check: "recording", outcome: nfr ? "warn" : "info", message: `${msg.replace(/ in a recording/, ` in ${fid}`)}` });
        }
      }
      if (c.endpoint && !c.failed && (c.status === undefined || c.status < 400))
        add(c.endpoint, { check: "recording", outcome: "pass", message: `called in the recorded flow ${fid}${c.status ? ` (${c.status}${c.ms !== undefined ? `, ${c.ms} ms` : ""})` : ""}` });
    }
    // each observed action against the calls the code says it makes
    for (const s of steps) {
      if (!s.interaction || s.inferred || (s.kind !== "click" && s.kind !== "submit" && s.kind !== "select" && s.kind !== "check")) continue;
      const act = byId.get(s.interaction);
      if (!act) continue;
      const seen = [...new Set(calls.filter((c) => c.causedBy === s.n && c.endpoint).map((c) => c.endpoint!))];
      const code = act.fm.edges.calls ?? [];
      if (!seen.length) continue;
      if (code.length && !seen.some((e) => code.includes(e)))
        add(act.fm.id, { check: "recording", outcome: "warn", message: `the code says it calls ${names(code, byId)}, but in ${fid} it called ${names(seen, byId)}` });
      else if (!code.length) add(act.fm.id, { check: "recording", outcome: "info", message: `in ${fid} it called ${names(seen, byId)}; the code scan found no call` });
      else add(act.fm.id, { check: "recording", outcome: "pass", message: `seen calling ${names(seen.filter((e) => code.includes(e)), byId)} in ${fid}` });
    }
    for (const p of new Set(steps.map((s) => s.page).filter((x): x is string => !!x)))
      if (byId.get(p)?.fm.type === "Page") add(p, { check: "recording", outcome: "pass", message: `reached in the recorded flow ${fid}` });
  }
  return out;
}

const stripStatus = (t: string) => t.replace(/ \(\d+\)$/, "");
const list = (xs: string[]) => {
  const u = [...new Set(xs)];
  return u.slice(0, 5).join(", ") + (u.length > 5 ? ` and ${u.length - 5} more` : "");
};
const names = (ids: string[], byId: Map<string, KbNode>) => ids.map((i) => byId.get(i)?.fm.title ?? i).join(", ");
