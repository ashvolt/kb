import type { KbNode } from "@kbx/spec";
import { Graph } from "./query.js";

/** Two lenses on one graph: what the business can do (capabilities, features, the runs that show them) and how the code is cut (services, modules and what they hold). */

export interface LensItem {
  id: string;
  title: string;
  type: string;
  status: string;
}

/** What ran in the app that shows a feature, and what that says about it. */
export type Coverage = "test-passed" | "test-failed" | "recorded" | "walked" | "none";

export interface LensFlow extends LensItem {
  kind: "test" | "session" | "autopilot" | "other";
  outcome?: string;
}

export interface LensFeature extends LensItem {
  kind?: string;
  module?: LensItem;
  flows: LensFlow[];
  coverage: Coverage;
  /** Its journey test runs by their last outcome. */
  tests: { passed: number; failed: number };
}

export interface BusinessLens {
  /** area: the business area it is part of (proposed when there are 10 or more capabilities). */
  capabilities: (LensItem & { features: LensFeature[]; area?: LensItem })[];
  /** Live features no live capability claims yet. */
  unassigned: LensFeature[];
  /** Pages kbx no longer finds (an older run's proposals), left out of the lens. */
  stale: number;
}

export interface LensModule extends LensItem {
  areas: LensModule[];
  pages: LensItem[];
  components: LensItem[];
  endpoints: LensItem[];
  entities: LensItem[];
  features: LensItem[];
}

export interface TechnicalLens {
  services: (LensItem & { dependsOn: LensItem[]; path?: string })[];
  modules: LensModule[];
  stale: number;
}

const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";
const item = (n: KbNode): LensItem => ({ id: n.fm.id, title: n.fm.title, type: n.fm.type, status: n.fm.status });
const byTitle = <T extends { title: string; id: string }>(xs: T[]) => xs.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

function flowKind(n: KbNode): LensFlow["kind"] {
  const a = n.fm.attrs as Record<string, unknown>;
  if (a.source === "trace" && (a.mode === "test" || /^Test run:/.test(n.fm.title))) return "test";
  if (a.mode === "auto") return "autopilot";
  if (a.source === "recording" || a.source === "har" || a.source === "trace") return "session";
  return "other";
}

function coverageOf(flows: LensFlow[]): Coverage {
  const tests = flows.filter((f) => f.kind === "test" && f.outcome);
  if (tests.some((t) => t.outcome !== "passed" && t.outcome !== "skipped")) return "test-failed";
  if (tests.length) return "test-passed";
  if (flows.some((f) => f.kind === "session" || f.kind === "test")) return "recorded";
  if (flows.some((f) => f.kind === "autopilot")) return "walked";
  return "none";
}

/** What implements a feature: its screens, the actions of its components, the APIs they call (kept narrow: a list page every flow opens does not show every feature on it). */
function footprint(f: KbNode, g: Graph) {
  // a hub (the documents list implements cancel, download, view…) shows no one feature
  const members = g.in(f.fm.id, "implements").filter((m) => (m.fm.edges.implements ?? []).length <= 2);
  const ids = new Set(members.map((m) => m.fm.id));
  const pages = new Set(members.filter((m) => m.fm.type === "Page").map((m) => m.fm.id));
  const endpoints = new Set<string>();
  const actions = new Set<string>();
  for (const m of members) {
    if (m.fm.type === "Endpoint") endpoints.add(m.fm.id);
    if (m.fm.type === "Interaction") actions.add(m.fm.id);
    for (const e of g.out(m.fm.id, "calls")) if (e.fm.type === "Endpoint") endpoints.add(e.fm.id);
  }
  for (const n of g.nodes)
    if (n.fm.type === "Interaction" && (n.fm.edges.part_of ?? []).some((c) => ids.has(c))) {
      actions.add(n.fm.id);
      for (const e of n.fm.edges.calls ?? []) endpoints.add(e);
    }
  return { pages, endpoints, actions };
}

export function businessLens(nodes: KbNode[]): BusinessLens {
  const g = new Graph(nodes);
  const flows = nodes.filter((n) => n.fm.type === "UserFlow" && live(n));
  const feature = (f: KbNode): LensFeature => {
    const fp = footprint(f, g);
    // the journey tests written for it: a test's flow and its runs share the test's name (TC-x, FLOW-x, FLOW-test-run-x)
    const tested = new Set(
      g.in(f.fm.id, "verifies")
        .filter((t) => t.fm.type === "TestCase")
        .flatMap((t) => [...g.out(t.fm.id, "verifies").map((x) => x.fm.id), `FLOW-test-run-${t.fm.id.replace(/^TC-/, "")}`]),
    );
    // a flow shows a feature when it is part of it or tests it, takes one of its actions or calls one of its APIs;
    // opening a screen is not enough (every flow passes the dashboard after logging in)
    const shown = flows.filter(
      (fl) =>
        (fl.fm.edges.part_of ?? []).includes(f.fm.id) ||
        tested.has(fl.fm.id) ||
        (fl.fm.edges.performs ?? []).some((x) => fp.actions.has(x)) ||
        (fl.fm.edges.calls ?? []).some((e) => fp.endpoints.has(e)),
    );
    const fls = byTitle(shown.map((fl) => ({ ...item(fl), kind: flowKind(fl), outcome: (fl.fm.attrs.outcome as { status?: string } | undefined)?.status })));
    const m = g.moduleOf(f);
    const runs = fls.filter((x) => x.kind === "test" && x.outcome && x.outcome !== "skipped");
    const passed = runs.filter((x) => x.outcome === "passed").length;
    return { ...item(f), kind: f.fm.attrs.kind as string | undefined, module: m ? item(m) : undefined, flows: fls, coverage: coverageOf(fls), tests: { passed, failed: runs.length - passed } };
  };
  const features = nodes.filter((n) => n.fm.type === "Feature" && live(n));
  const claimed = new Set<string>();
  const capabilities = byTitle(
    nodes
      .filter((n) => n.fm.type === "Capability" && live(n))
      .map((c) => {
        const own = features.filter((f) => (f.fm.edges.realizes ?? []).includes(c.fm.id) || (f.fm.edges.part_of ?? []).includes(c.fm.id));
        for (const f of own) claimed.add(f.fm.id);
        const area = g.out(c.fm.id, "part_of").find((a) => a.fm.type === "Area" && live(a));
        return { ...item(c), features: byTitle(own.map(feature)), ...(area ? { area: item(area) } : {}) };
      }),
  );
  return {
    capabilities,
    unassigned: byTitle(features.filter((f) => !claimed.has(f.fm.id)).map(feature)),
    stale: nodes.filter((n) => (n.fm.type === "Feature" || n.fm.type === "Capability") && n.fm.status === "stale").length,
  };
}

export function technicalLens(nodes: KbNode[]): TechnicalLens {
  const g = new Graph(nodes);
  const mods = nodes.filter((n) => n.fm.type === "Module" && live(n));
  const kids = (id: string, type: string) => byTitle(g.in(id, "part_of").filter((n) => n.fm.type === type && live(n)).map(item));
  const module = (m: KbNode, seen: Set<string>): LensModule => {
    seen.add(m.fm.id);
    const pages = g.in(m.fm.id, "part_of").filter((n) => n.fm.type === "Page" && live(n));
    // components its screens render, leaving out widgets many screens share
    const comps = new Map<string, KbNode>();
    for (const p of pages) for (const c of g.out(p.fm.id, "renders")) if (live(c) && g.in(c.fm.id, "renders").length <= 3) comps.set(c.fm.id, c);
    return {
      ...item(m),
      areas: byTitle(g.in(m.fm.id, "part_of").filter((n) => n.fm.type === "Module" && live(n) && !seen.has(n.fm.id)).map((a) => module(a, seen))),
      pages: byTitle(pages.map(item)),
      components: byTitle([...comps.values()].map(item)),
      endpoints: kids(m.fm.id, "Endpoint"),
      entities: kids(m.fm.id, "Entity"),
      features: byTitle(nodes.filter((n) => n.fm.type === "Feature" && live(n) && g.moduleOf(n)?.fm.id === m.fm.id).map(item)),
    };
  };
  const seen = new Set<string>();
  const top = mods.filter((m) => !g.out(m.fm.id, "part_of").some((x) => x.fm.type === "Module" && live(x)));
  const modules = byTitle(top.map((m) => module(m, seen)));
  // areas whose parent module is gone still show
  for (const m of mods) if (!seen.has(m.fm.id)) modules.push(module(m, seen));
  const services = byTitle(
    nodes
      .filter((n) => n.fm.type === "Service" && live(n))
      .map((s) => ({ ...item(s), path: s.fm.attrs.repoPath as string | undefined, dependsOn: byTitle(g.out(s.fm.id, "depends_on").filter(live).map(item)) })),
  );
  return { services, modules, stale: nodes.filter((n) => (n.fm.type === "Module" || n.fm.type === "Service") && n.fm.status === "stale").length };
}
