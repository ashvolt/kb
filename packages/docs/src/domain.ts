/**
 * The domain, for business readers and new joiners, from the KB with no model:
 *
 *   journey    a capability's features in the order people go through them (process level 2): from the moves
 *              between their screens in the code and in the recordings; a feature nobody recorded is dashed
 *   lifecycle  each business object's states and who moves it between them, by feature and role (not by API)
 *   sipoc      who provides what, the steps, what comes out and who uses it (suppliers, inputs, process,
 *              outputs, customers)
 */
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";
import { escapeMd } from "./query.js";
import { label, mid, type Figure } from "./diagrams.js";
import { featureRuns } from "./process.js";

interface Step {
  n: number;
  kind: string;
  page?: string;
  endpoint?: string;
  text?: string;
}
const stepsOf = (n: KbNode) => (Array.isArray(n.fm.attrs.steps) ? (n.fm.attrs.steps as Step[]) : []);
const isRun = (n: KbNode) => n.fm.type === "UserFlow" && ["trace", "recording", "har"].includes(String(n.fm.attrs.source ?? ""));
const uniq = <T>(xs: T[]) => [...new Set(xs)];
const word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/_/g, " ");

/** A feature's screens, and the APIs it uses (its screens', their actions', and those its recordings called). */
export function featureParts(g: Graph, f: KbNode): { screens: Set<string>; apis: Set<string> } {
  const screens = new Set(g.in(f.fm.id, "implements").filter((n) => n.fm.type === "Page" || n.fm.type === "Component").map((n) => n.fm.id));
  const apis = new Set<string>();
  for (const s of screens) {
    for (const a of g.out(s, "calls")) if (a.fm.type === "Endpoint") apis.add(a.fm.id);
    for (const act of g.in(s, "part_of").filter((n) => n.fm.type === "Interaction")) for (const a of g.out(act.fm.id, "calls")) if (a.fm.type === "Endpoint") apis.add(a.fm.id);
  }
  for (const r of g.in(f.fm.id, "part_of").filter(isRun)) for (const s of stepsOf(r)) if (s.endpoint && g.byId.get(s.endpoint)?.fm.type === "Endpoint") apis.add(s.endpoint);
  return { screens, apis };
}

const featuresOf = (g: Graph, capId: string) => g.select("Feature").filter((x) => g.scope(capId).has(x.fm.id) && x.fm.status !== "deprecated");

/** A capability's features, how people move from one to the next (code or recordings), and which were recorded. */
function flowOf(g: Graph, capId: string) {
  const feats = featuresOf(g, capId);
  const parts = new Map(feats.map((f) => [f.fm.id, featureParts(g, f)]));
  const owner = new Map<string, string>();
  for (const [id, p] of parts) for (const s of p.screens) if (!owner.has(s)) owner.set(s, id);
  const moves = new Map<string, "code" | "seen">();
  const add = (a: string | undefined, b: string | undefined, how: "code" | "seen") => {
    if (!a || !b || a === b) return;
    const k = `${a} ${b}`;
    if (moves.get(k) !== "seen") moves.set(k, how);
  };
  for (const [id, p] of parts) for (const s of p.screens) for (const t of g.byId.get(s)?.fm.edges.navigates_to ?? []) add(id, owner.get(t), "code");
  for (const [id, p] of parts)
    for (const s of p.screens)
      for (const act of g.in(s, "part_of").filter((n) => n.fm.type === "Interaction")) for (const t of act.fm.edges.navigates_to ?? []) add(id, owner.get(t), "code");
  const runs = g.select("UserFlow").filter(isRun);
  const seen = new Set<string>();
  for (const r of runs) {
    let last: string | undefined;
    for (const s of stepsOf(r)) {
      const f = s.page ? owner.get(s.page) : undefined;
      if (!f) continue;
      seen.add(f);
      add(last, f, "seen");
      last = f;
    }
  }
  for (const f of feats) if (featureRuns(g, f.fm.id, parts.get(f.fm.id)!.screens).length) seen.add(f.fm.id);
  const into = new Set([...moves.keys()].map((k) => k.split(" ")[1]!));
  const outOf = new Set([...moves.keys()].map((k) => k.split(" ")[0]!));
  // in order: from where people start, along the moves; features with no screen last
  const order: KbNode[] = [];
  const queue = feats.filter((f) => !into.has(f.fm.id) && parts.get(f.fm.id)!.screens.size);
  while (queue.length) {
    const f = queue.shift()!;
    if (order.includes(f)) continue;
    order.push(f);
    for (const k of moves.keys()) if (k.startsWith(`${f.fm.id} `)) queue.push(g.byId.get(k.split(" ")[1]!)!);
  }
  for (const f of feats) if (!order.includes(f)) order.push(f);
  return { feats, order, moves, seen, into, outOf };
}

/** A capability's features in the order people go through them. */
export function journey(g: Graph, capId: string): Figure[] {
  const flow = flowOf(g, capId);
  const { moves, seen, into, outOf } = flow;
  // a people journey: features with a screen
  const feats = flow.feats.filter((f) => featureParts(g, f).screens.size);
  if (feats.length < 2) return [];
  const lines = ["flowchart LR", `  start(["${label(g.byId.get(capId)?.fm.title ?? "Start")}"])`];
  for (const f of feats) lines.push(`  ${mid(f.fm.id)}("${label(f.fm.title)}")${seen.has(f.fm.id) ? ":::seen" : ":::code"}`);
  // where people start: a feature nothing leads to (all of them when nothing links them)
  for (const f of feats) if (!into.has(f.fm.id)) lines.push(`  start --> ${mid(f.fm.id)}`);
  for (const [k, how] of [...moves].sort()) {
    const [a, b] = k.split(" ") as [string, string];
    lines.push(`  ${mid(a)} ${how === "seen" ? "-->" : "-.->"} ${mid(b)}`);
  }
  const ends = feats.filter((f) => !outOf.has(f.fm.id) && into.has(f.fm.id));
  if (ends.length) lines.push('  done(["Done"])', ...ends.map((f) => `  ${mid(f.fm.id)} --> done`));
  lines.push("  classDef code stroke-dasharray: 5 4,stroke:#9aa0a6,fill:#f6f7f8,color:#555", "  classDef seen stroke:#3b6fd8,fill:#e8f0fe,color:#1a1a1a");
  lines.push(`  %% kbx-links ${JSON.stringify(Object.fromEntries(feats.map((f) => [mid(f.fm.id), f.fm.id])))}`);
  return [{ body: lines.join("\n") }];
}

/** Who uses an API: the features whose screens or recordings use it, and the roles that did it. */
function usersOf(g: Graph, apiId: string): { features: string[]; roles: string[] } {
  const features: string[] = [];
  const roles: string[] = [];
  for (const f of g.select("Feature")) {
    if (!featureParts(g, f).apis.has(apiId)) continue;
    features.push(f.fm.title);
    for (const r of g.in(f.fm.id, "part_of").filter(isRun)) if (typeof r.fm.attrs.role === "string" && stepsOf(r).some((s) => s.endpoint === apiId)) roles.push(r.fm.attrs.role);
  }
  return { features: uniq(features), roles: uniq(roles) };
}

interface FieldStates {
  field: string;
  values: string[];
  initial?: string;
  transitions: { to: string; from: string[]; by: string; assumed?: boolean }[];
}

/** Each business object's life: its states, and the feature (and roles) that move it from one to the next. */
export function lifecycle(g: Graph, within?: string): Figure[] {
  // what moves a state within a capability or feature: the APIs its features use (through their screens' actions too)
  const w = within ? g.byId.get(within) : undefined;
  const feats = !w ? [] : w.fm.type === "Feature" ? [w] : w.fm.type === "Capability" ? featuresOf(g, w.fm.id) : [];
  const scope = within ? new Set([...g.scope(within), ...feats.flatMap((f) => [...featureParts(g, f).apis, ...featureParts(g, f).screens])]) : undefined;
  const out: Figure[] = [];
  for (const e of g.select("Entity")) {
    const fields = (Array.isArray(e.fm.attrs.states) ? e.fm.attrs.states : []) as FieldStates[];
    for (const f of fields) {
      if (scope && !f.transitions.some((t) => scope.has(t.by))) continue;
      const lines = ["stateDiagram-v2", "  direction LR"];
      if (f.initial) lines.push(`  [*] --> ${mid(f.initial)}`);
      for (const v of f.values) lines.push(`  ${mid(v)}: ${label(word(v))}`);
      const edges = new Map<string, Set<string>>();
      for (const t of f.transitions) {
        const by = g.byId.get(t.by);
        const u = by?.fm.type === "Endpoint" ? usersOf(g, by.fm.id) : { features: by ? [by.fm.title] : [], roles: [] };
        const who = `${u.features.slice(0, 2).join(", ") || "the system"}${u.roles.length ? ` (${u.roles.slice(0, 3).join(", ")})` : ""}${t.assumed ? ", assumed" : ""}`;
        for (const from of [t.from ?? []].flat()) {
          const k = `${from} ${t.to}`;
          edges.set(k, (edges.get(k) ?? new Set()).add(who));
        }
      }
      for (const [k, w] of [...edges].sort()) {
        const [a, b] = k.split(" ") as [string, string];
        lines.push(`  ${mid(a)} --> ${mid(b)}: ${[...w].join("; ").replace(/[;#:\n]/g, " ").replace(/\s+/g, " ").trim()}`);
      }
      out.push({ caption: `**${escapeMd(e.fm.title)}**: its ${escapeMd(f.field.replace(/_/g, " "))}`, body: lines.join("\n") });
    }
  }
  return out;
}

/** A capability at a glance: suppliers, inputs, process, outputs, customers. */
export function sipoc(g: Graph, capId: string, link: (n: KbNode) => string): string | undefined {
  const cap = g.byId.get(capId);
  const feats = featuresOf(g, capId);
  if (!cap || !feats.length) return undefined;
  const { order } = flowOf(g, capId);
  const parts = feats.map((f) => ({ f, ...featureParts(g, f) }));
  const apis = uniq(parts.flatMap((p) => [...p.apis])).map((id) => g.byId.get(id)!).filter(Boolean);
  const runs = uniq(feats.flatMap((f) => featureRuns(g, f.fm.id, featureParts(g, f).screens)));
  const roles = uniq([
    ...runs.map((r) => r.fm.attrs.role).filter((x): x is string => typeof x === "string"),
    ...feats.flatMap((f) => [...g.out(f.fm.id, "performs"), ...g.in(f.fm.id, "performs")]).filter((n) => n.fm.type === "Role").map((n) => n.fm.title),
  ]);
  const outside = uniq(apis.flatMap((a) => g.out(a.fm.id, "calls")).filter((n) => n.fm.type === "Integration").map((n) => n.fm.title));
  const fields = uniq(runs.flatMap((r) => stepsOf(r).filter((s) => s.kind === "fill" || s.kind === "select").map((s) => s.text?.match(/“([^”]+)”/)?.[1]).filter((x): x is string => !!x)));
  const read = uniq(apis.flatMap((a) => g.out(a.fm.id, "reads")).map((x) => x.fm.title));
  const written = uniq(apis.flatMap((a) => g.out(a.fm.id, "writes")));
  // who uses what it produces: other capabilities whose features read it
  const users = uniq(
    written.flatMap((e) =>
      g
        .in(e.fm.id, "reads")
        .flatMap((a) => g.select("Capability").filter((c) => c.fm.id !== capId && featuresOf(g, c.fm.id).some((f) => featureParts(g, f).apis.has(a.fm.id))))
        .map((c) => link(c)),
    ),
  );
  const list = (xs: string[], none: string) => (xs.length ? xs.map(escapeMd).join(", ") : `_${none}_`);
  return [
    "| | |",
    "|---|---|",
    `| **Suppliers**: who provides the input | ${list([...roles, ...outside], "not recorded yet")} |`,
    `| **Inputs**: what they provide | ${list([...fields, ...read], "not recorded yet")} |`,
    `| **Process**: the steps | ${order.map((f) => link(f)).join(" → ")} |`,
    `| **Outputs**: what comes out | ${list(written.map((e) => e.fm.title), "nothing saved")}${outside.length ? `; sent to ${list(outside, "")}` : ""} |`,
    `| **Customers**: who uses the result | ${uniq([...roles.map(escapeMd), ...users]).join(", ") || "_not known yet_"} |`,
  ].join("\n");
}
