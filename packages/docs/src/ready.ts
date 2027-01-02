/**
 * `kbx ready`: is a feature complete enough to build from the KB alone (a change, or a rebuild)? One checklist,
 * model-free, the same for a rebuild, for a change request before it is approved and after it is built.
 *
 * Item 0 is the feature's scope: the pages it includes. kbx proposes it (from the feature's links, then from the
 * module its words name); the product owner confirms it (`attrs.includes`, `attrs.includesConfirmed`). Items 1 to
 * 13 are graded pass (1), partial (0.5) or missing (0), each with what it has and what it lacks:
 *
 *   1 data fields with types · 2 keys and required fields · 3 relations · 4 lifecycle · 5 rules tied to the code
 *   and confirmed · 6 roles for every guarded API · 7 screens seen running or answered · 8 API contracts · 9
 *   integrations and events · 10 measurable non-functional needs · 11 acceptance criteria per rule and requirement
 *   · 12 no open question or undecided finding · 13 facts current with the code.
 *
 * "None" confirmed by a person counts as answered: `attrs.none: ["integrations", "lifecycle", …]` on the feature.
 */
import { contractOf, modelOf, type Drift, type KbNode, type ModelField } from "@kbx/spec";
import type { Finding } from "./findings.js";
import type { Graph } from "./query.js";

export type ReadyGrade = "pass" | "partial" | "missing";

export interface ReadyItem {
  n: number;
  key: string;
  title: string;
  grade: ReadyGrade;
  score: number;
  have: string[];
  missing: string[];
}

export interface Readiness {
  id: string;
  title: string;
  scope: { ids: string[]; confirmed: boolean; written: boolean; how: string };
  /** Item 0: the scope, confirmed. */
  gate: ReadyItem;
  items: ReadyItem[];
  /** Sum of items 1 to 13. */
  score: number;
  of: number;
}

export const READY_ITEMS: { n: number; key: string; title: string }[] = [
  { n: 1, key: "fields", title: "Data fields with types" },
  { n: 2, key: "keys", title: "Keys and required fields" },
  { n: 3, key: "relations", title: "Relations between objects" },
  { n: 4, key: "lifecycle", title: "Lifecycle: first state and the moves" },
  { n: 5, key: "rules", title: "Rules tied to the code and confirmed" },
  { n: 6, key: "roles", title: "Roles for every guarded API" },
  { n: 7, key: "screens", title: "Screens seen running or answered" },
  { n: 8, key: "contracts", title: "API contracts: request, answers, errors" },
  { n: 9, key: "integrations", title: "Integrations and events" },
  { n: 10, key: "nfr", title: "Non-functional needs with a target" },
  { n: 11, key: "criteria", title: "Acceptance criteria per rule and requirement" },
  { n: 12, key: "questions", title: "No open question or undecided finding" },
  { n: 13, key: "current", title: "Facts current with the code" },
];

const live = (n: KbNode | undefined): n is KbNode => !!n && n.fm.status !== "stale" && n.fm.status !== "deprecated";
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const CONFIRMED = new Set(["approved", "verified"]);
const WORK = new Set(["Epic", "Story", "Task", "Bug", "CR"]);

/** Words of a title, for matching a feature to a module: "Manage orders online" → manage, order, online. */
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4)
      .map((w) => w.replace(/(ies)$/, "y").replace(/(s)$/, "")),
  );

/**
 * The pages a feature includes: confirmed (`attrs.includes`), or proposed from its links: requirements it
 * satisfies and what satisfies or checks them, what implements it, the rules and criteria on any of these, the
 * screens, actions, APIs, data, roles and integrations they lead to, and non-functional needs from the same
 * sources. When its links reach no code, the modules its words name are proposed with their screens, APIs and data.
 */
export function scopeOf(g: Graph, feature: KbNode): Readiness["scope"] {
  const includes = arr(feature.fm.attrs.includes).filter((x): x is string => typeof x === "string");
  const confirmed = !!feature.fm.attrs.includesConfirmed && includes.length > 0;
  if (includes.length) return { ids: [...new Set([feature.fm.id, ...includes])].filter((id) => live(g.byId.get(id))).sort(), confirmed, written: true, how: confirmed ? "confirmed" : "written, not confirmed" };
  const ids = new Set<string>([feature.fm.id]);
  const add = (n: KbNode | undefined) => {
    if (!live(n) || WORK.has(n.fm.type) || ids.has(n.fm.id)) return false;
    ids.add(n.fm.id);
    return true;
  };
  const reqs = g.out(feature.fm.id, "satisfies");
  for (const r of reqs) add(r);
  for (const n of g.in(feature.fm.id, "implements")) add(n);
  for (const r of reqs) for (const n of g.in(r.fm.id, "satisfies")) add(n);
  const expand = () => {
    let grew = true;
    while (grew) {
      grew = false;
      for (const id of [...ids]) {
        const n = g.byId.get(id)!;
        if (!n) continue;
        const next: KbNode[] = [];
        // rules, criteria and tests on anything in scope
        for (const m of g.in(id)) if (["BusinessRule", "AcceptanceCriteria", "TestCase", "Interaction", "Form"].includes(m.fm.type)) next.push(m);
        if (["Page", "Component", "Interaction", "Form", "UserFlow"].includes(n.fm.type)) for (const rel of ["renders", "calls", "navigates_to", "guarded_by"] as const) next.push(...g.out(id, rel));
        if (n.fm.type === "Endpoint") for (const rel of ["reads", "writes", "guarded_by", "calls", "emits", "consumes"] as const) next.push(...g.out(id, rel));
        if (n.fm.type === "BusinessRule" || n.fm.type === "AcceptanceCriteria") next.push(...g.out(id, "verifies"), ...g.out(id, "guarded_by"));
        for (const m of next) if (m.fm.type !== "Page" || n.fm.type !== "Page") grew = add(m) || grew;
      }
    }
  };
  expand();
  let how = "proposed from the feature's links";
  const code = [...ids].some((id) => ["Page", "Endpoint", "Entity"].includes(g.byId.get(id)?.fm.type ?? ""));
  if (!code) {
    const mine = new Set([...words(feature.fm.title), ...reqs.flatMap((r) => [...words(r.fm.title)])]);
    const mods = g.nodes.filter((m) => live(m) && m.fm.type === "Module" && [...words(m.fm.title)].some((w) => mine.has(w)));
    for (const m of mods) for (const n of g.in(m.fm.id, "part_of")) if (["Page", "Endpoint", "Entity", "BusinessRule", "Interaction", "Form", "Component"].includes(n.fm.type)) add(n);
    if (mods.length) {
      expand();
      how = `proposed from the feature's links and the module${mods.length > 1 ? "s" : ""} its words name (${mods.map((m) => m.fm.id).join(", ")})`;
    }
  }
  // non-functional needs from the same sources, or linked to anything in scope
  const sources = new Set(feature.fm.edges.sourced_from ?? []);
  for (const n of g.nodes) if (n.fm.type === "NFR" && live(n) && ((n.fm.edges.sourced_from ?? []).some((s) => sources.has(s)) || Object.values(n.fm.edges).flat().some((x) => ids.has(x as string)))) add(n);
  return { ids: [...ids].sort(), confirmed: false, written: false, how };
}

const item = (n: number, grade: ReadyGrade, have: string[], missing: string[]): ReadyItem => {
  const it = READY_ITEMS.find((x) => x.n === n)!;
  return { ...it, grade, score: grade === "pass" ? 1 : grade === "partial" ? 0.5 : 0, have, missing };
};
/** pass when every one is fine, partial when some are, missing when none (or nothing to judge and no "none" confirmed). */
const over = (n: number, ok: string[], bad: string[], emptyMeans: ReadyGrade = "missing", emptyWhy = "nothing in scope"): ReadyItem =>
  !ok.length && !bad.length ? item(n, emptyMeans, emptyMeans === "pass" ? [emptyWhy] : [], emptyMeans === "pass" ? [] : [emptyWhy]) : item(n, bad.length ? (ok.length ? "partial" : "missing") : "pass", ok, bad);

export interface ReadyOptions {
  findings?: Finding[];
  /** Code changed since the pin (driftOf); without it item 13 is missing. */
  drift?: Drift;
  /** A rebuild: every finding on the scope needs a rebuild decision (fix, keep or drop). */
  rebuild?: boolean;
}

/** The checklist for one feature. */
export function readiness(g: Graph, feature: KbNode, o: ReadyOptions = {}): Readiness {
  const scope = scopeOf(g, feature);
  const inScope = scope.ids.map((id) => g.byId.get(id)).filter(live);
  const of = (...types: string[]) => inScope.filter((n) => types.includes(n.fm.type));
  const none = new Set(arr(feature.fm.attrs.none).map(String));
  const confirmedNone = (key: string, n: number) => (none.has(key) ? item(n, "pass", ["confirmed: none"], []) : undefined);
  const items: ReadyItem[] = [];
  const entities = of("Entity", "Table");
  const models = new Map(entities.map((e) => [e.fm.id, modelOf(e)]));
  const fields = (e: KbNode) => models.get(e.fm.id)!.fields;
  const flat = (fs: ModelField[]): ModelField[] => fs.flatMap((x) => [x, ...flat(x.of ?? [])]);

  // 1 fields, each with a type
  items.push(
    over(
      1,
      entities.filter((e) => fields(e).length && flat(fields(e)).every((x) => x.type !== "unknown")).map((e) => `${e.fm.id}: ${fields(e).length} fields`),
      entities.filter((e) => !fields(e).length || flat(fields(e)).some((x) => x.type === "unknown")).map((e) => `${e.fm.id}: ${fields(e).length ? `no type for ${flat(fields(e)).filter((x) => x.type === "unknown").map((x) => x.name).join(", ")}` : "no fields"}`),
      "missing",
      "no data object in scope",
    ),
  );
  // 2 a key, and which fields are required
  {
    const lacks = (e: KbNode) => {
      const m = models.get(e.fm.id)!;
      const out: string[] = [];
      if (!m.key?.length && !m.implicitKey && !m.fields.some((x) => x.key === "primary")) out.push("no key");
      const unsaid = m.fields.filter((x) => x.required === undefined).map((x) => x.name);
      if (unsaid.length) out.push(`required not said for ${unsaid.join(", ")}`);
      return out;
    };
    items.push(over(2, entities.filter((e) => fields(e).length && !lacks(e).length).map((e) => e.fm.id), entities.filter((e) => !fields(e).length || lacks(e).length).map((e) => `${e.fm.id}: ${lacks(e).join(", ") || "no fields"}`), "missing", "no data object in scope"));
  }
  // 3 relations: fields that point elsewhere (…Id, …_id, references) name what they point at
  {
    const c = confirmedNone("relations", 3);
    if (c) items.push(c);
    else {
      const ok: string[] = [];
      const bad: string[] = [];
      for (const e of entities)
        for (const x of flat(fields(e))) {
          if (x.ref) ok.push(`${e.fm.id}.${x.name} → ${x.ref}`);
          else if (x.type === "reference" || (x.name !== "id" && /[a-z0-9](Id|_id|ID)$/.test(x.name))) bad.push(`${e.fm.id}.${x.name}: points at what?`);
        }
      items.push(over(3, ok, bad, entities.length ? "pass" : "missing", entities.length ? "no field points at another object" : "no data object in scope"));
    }
  }
  // 4 lifecycle: a first state and the moves
  {
    const c = confirmedNone("lifecycle", 4);
    if (c) items.push(c);
    else {
      const ok: string[] = [];
      const bad: string[] = [];
      for (const e of entities)
        for (const l of models.get(e.fm.id)!.lifecycle ?? []) {
          const label = `${e.fm.id}.${l.field}`;
          if (l.moves.length && l.initial) ok.push(`${label}: first ${l.initial}, ${l.moves.length} move(s)`);
          else bad.push(`${label}: ${[l.initial ? "" : "no first state", l.moves.length ? "" : "no moves"].filter(Boolean).join(", ")}`);
        }
      items.push(over(4, ok, bad, entities.length ? "pass" : "missing", entities.length ? "no object in scope has states" : "no data object in scope"));
    }
  }
  // 5 rules: tied to code (evidence, or a code page guarded by it) and confirmed
  {
    const rules = of("BusinessRule");
    const tied = (r: KbNode) => r.fm.evidence.code.length > 0 || g.in(r.fm.id, "guarded_by").some((x) => x.fm.evidence.code.length > 0);
    items.push(
      over(
        5,
        rules.filter((r) => tied(r) && CONFIRMED.has(r.fm.status)).map((r) => r.fm.id),
        rules.filter((r) => !(tied(r) && CONFIRMED.has(r.fm.status))).map((r) => `${r.fm.id}: ${[tied(r) ? "" : "not tied to the code", CONFIRMED.has(r.fm.status) ? "" : `not confirmed (${r.fm.status})`].filter(Boolean).join(", ")}`),
        none.has("rules") ? "pass" : "missing",
        none.has("rules") ? "confirmed: none" : "no rule in scope",
      ),
    );
  }
  // 6 roles: every API with an access check names a role
  {
    const guarded = of("Endpoint").filter((e) => arr(e.fm.attrs.auth).length > 0);
    const roleOf = (e: KbNode) => g.out(e.fm.id, "guarded_by").filter((r) => r.fm.type === "Role");
    items.push(
      over(
        6,
        guarded.filter((e) => roleOf(e).length).map((e) => `${e.fm.id} → ${roleOf(e).map((r) => r.fm.id).join(", ")}`),
        guarded.filter((e) => !roleOf(e).length).map((e) => `${e.fm.id}: checks ${arr(e.fm.attrs.auth).join(", ")} but names no role`),
        of("Endpoint").length ? "pass" : "missing",
        of("Endpoint").length ? "no API in scope checks access" : "no API in scope",
      ),
    );
  }
  // 7 screens
  {
    const c = confirmedNone("screens", 7);
    const pages = of("Page");
    const seen = (p: KbNode) => p.fm.evidence.runtime.length > 0 || arr(p.fm.attrs.states).length > 0;
    items.push(c ?? over(7, pages.filter(seen).map((p) => p.fm.id), pages.filter((p) => !seen(p)).map((p) => `${p.fm.id}: not seen running, states not answered`), "missing", "no screen in scope"));
  }
  // 8 contracts: a success answer with what it carries, and each access check with its refusal
  {
    const ok: string[] = [];
    const bad: string[] = [];
    let half = 0;
    for (const e of of("Endpoint")) {
      const c = contractOf(e);
      const success = c.responses.filter((r) => r.status >= 200 && r.status < 300);
      const lacks: string[] = [];
      if (!success.length) lacks.push("no success answer");
      else if (!success.some((r) => r.body || r.status === 204 || r.status === 202) && e.fm.attrs.method !== "DELETE") lacks.push("what the answer carries is not known");
      if (c.access?.length && !c.responses.some((r) => r.status === 401 || r.status === 403)) lacks.push("access check without its refusal (401/403)");
      if (["POST", "PUT", "PATCH"].includes(String(e.fm.attrs.method)) && !c.request.body) lacks.push("request body not known");
      if (!lacks.length) ok.push(e.fm.id);
      else {
        if (success.length) half++;
        bad.push(`${e.fm.id}: ${lacks.join(", ")}`);
      }
    }
    const it = over(8, ok, bad, "missing", "no API in scope");
    items.push(it.grade === "missing" && half ? { ...it, grade: "partial", score: 0.5 } : it);
  }
  // 9 integrations
  {
    const c = confirmedNone("integrations", 9);
    const ints = of("Integration", "Event", "Job");
    items.push(c ?? (ints.length ? item(9, "pass", ints.map((n) => n.fm.id), []) : item(9, "missing", [], ["no integration or event in scope, and none confirmed (attrs.none: integrations)"])));
  }
  // 10 non-functional needs with a number
  {
    const c = confirmedNone("nfr", 10);
    const nfrs = of("NFR");
    const target = (n: KbNode) => !!n.fm.attrs.target || /\d/.test(`${n.fm.title} ${n.body.replace(/<!--[\s\S]*?-->/g, "")}`);
    const linked = (n: KbNode) => Object.values(n.fm.edges).flat().some((x) => scope.ids.includes(x as string) && x !== feature.fm.id) || g.in(n.fm.id).some((m) => scope.ids.includes(m.fm.id));
    items.push(
      c ??
        over(
          10,
          nfrs.filter((n) => target(n) && linked(n)).map((n) => n.fm.id),
          nfrs.filter((n) => !(target(n) && linked(n))).map((n) => `${n.fm.id}: ${[target(n) ? "" : "no measurable target", linked(n) ? "" : "not linked to a screen or API"].filter(Boolean).join(", ")}`),
          "missing",
          "no non-functional need in scope",
        ),
    );
  }
  // 11 criteria
  {
    const needs = of("BusinessRule", "Requirement");
    const has = (n: KbNode) => g.in(n.fm.id, "verifies").some((x) => x.fm.type === "AcceptanceCriteria" && live(x));
    items.push(over(11, needs.filter(has).map((n) => n.fm.id), needs.filter((n) => !has(n)).map((n) => `${n.fm.id}: no acceptance criterion`), "missing", "no rule or requirement in scope"));
  }
  // 12 open questions and undecided findings
  {
    const ids = new Set(scope.ids);
    const open = (o.findings ?? []).filter((f) => f.about.some((a) => ids.has(a)) && (o.rebuild ? !f.decision?.rebuild || !!f.reopened : f.status === "open"));
    const asked = inScope.filter((n) => arr(n.fm.attrs.openQuestions).length).map((n) => `${n.fm.id}: ${arr(n.fm.attrs.openQuestions).length} open question(s)`);
    const bad = [...open.map((f) => `${f.id}: ${o.rebuild ? "no rebuild decision (fix, keep or drop)" : "not decided"}`), ...asked];
    items.push(bad.length ? item(12, "missing", [], bad) : item(12, "pass", ["nothing open"], []));
  }
  // 13 current
  {
    if (!o.drift || o.drift.noPin) items.push(item(13, "missing", [], ["no app pin: kbx map"]));
    else {
      const hit = o.drift.nodes.filter((id) => scope.ids.includes(id));
      items.push(hit.length ? item(13, "missing", [], hit.map((id) => `${id}: its code changed since it was read`)) : item(13, "pass", [`facts as of ${o.drift.pinned?.slice(0, 10) ?? "the pin"}`], []));
    }
  }
  const g0 = scope.confirmed ? "pass" : scope.written ? "partial" : "missing";
  const gate: ReadyItem = {
    n: 0,
    key: "scope",
    title: "Scope confirmed",
    grade: g0,
    score: g0 === "pass" ? 1 : g0 === "partial" ? 0.5 : 0,
    have: [`${scope.ids.length - 1} page(s), ${scope.confirmed ? "confirmed" : scope.how}`],
    missing: scope.confirmed ? [] : ["the scope is not confirmed: kbx ready --feature <id> --confirm-scope"],
  };
  // nothing in scope: nothing passes for want of something to judge
  if (inScope.length <= 1) for (const [i, it] of items.entries()) if (it.grade === "pass" && !it.have.includes("confirmed: none")) items[i] = item(it.n, "missing", [], ["nothing in scope: the feature links to no requirement, screen, API or data"]);
  return { id: feature.fm.id, title: feature.fm.title, scope, gate, items, score: items.reduce((s, i) => s + i.score, 0), of: 13 };
}

/** Readiness of every live feature. */
export function readinessAll(g: Graph, o: ReadyOptions = {}): Readiness[] {
  return g.nodes
    .filter((n) => n.fm.type === "Feature" && live(n))
    .sort((a, b) => a.fm.id.localeCompare(b.fm.id))
    .map((f) => readiness(g, f, o));
}

export interface ReadyFall {
  feature: string;
  item: string;
  before: number;
  after: number;
  /** The feature's scope holds a page the change changed: the fall is the change's own. */
  own: boolean;
}

/** Items that scored lower after a change than before it. */
export function readinessFalls(before: Readiness[], after: Readiness[], changed: string[]): ReadyFall[] {
  const mine = new Set(changed);
  const out: ReadyFall[] = [];
  for (const a of after) {
    const b = before.find((x) => x.id === a.id);
    if (!b) continue;
    const own = a.scope.ids.some((id) => mine.has(id));
    for (const it of a.items) {
      const was = b.items.find((x) => x.n === it.n)!;
      if (it.score < was.score) out.push({ feature: a.id, item: `${it.n} ${it.title}`, before: was.score, after: it.score, own });
    }
  }
  return out;
}

const mark = (g: ReadyGrade) => (g === "pass" ? "yes" : g === "partial" ? "partly" : "no");
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The checklist as Markdown. */
export function readinessMarkdown(r: Readiness): string {
  const lines = [`## ${r.title} (\`${r.id}\`): ${fmt(r.score)} of ${r.of}`, "", `Scope: ${r.gate.have[0]}${r.scope.confirmed ? "" : ", **not confirmed**"}.`, "", "| # | Item | Ready | Has | Lacks |", "|---|---|---|---|---|"];
  const cell = (xs: string[]) => (xs.length ? xs.slice(0, 4).join("; ") + (xs.length > 4 ? `; … ${xs.length - 4} more` : "") : "");
  for (const it of [r.gate, ...r.items]) lines.push(`| ${it.n} | ${it.title} | ${mark(it.grade)} | ${cell(it.have).replace(/\|/g, "\\|")} | ${cell(it.missing).replace(/\|/g, "\\|")} |`);
  return lines.join("\n");
}
