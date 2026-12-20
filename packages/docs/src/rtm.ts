import type { KbNode } from "@kbx/spec";
import { escapeMd, type Filter, type Graph } from "./query.js";

/**
 * Traceability, one row per user action and API it calls: the screen, the action, what the form checks,
 * the API, what the server checks, the data and tables it touches, the features and requirements it
 * serves, the tests that prove it, and the gaps. The same rows feed the `thread` directive (Markdown)
 * and `traceability.csv` (spreadsheets, audits), so both always say the same thing.
 */
export interface ThreadRow {
  screens: KbNode[];
  component?: KbNode;
  action?: KbNode;
  uiChecks: string[];
  api?: KbNode;
  serverChecks: string[];
  data: string[];
  entities: KbNode[];
  features: KbNode[];
  requirements: KbNode[];
  tests: KbNode[];
  after: string[];
  gaps: string[];
}

interface Rule {
  field: string;
  rule: string;
  value?: string;
}

/** Rows for the actions matched by `f` (default: every Interaction), then requirements no action traces to. */
export function threadRows(g: Graph, f: Filter = "Interaction"): ThreadRow[] {
  const hasReqs = g.select("Requirement").length > 0;
  const hasTests = g.select("TestCase").length > 0;
  const rows: ThreadRow[] = [];
  const covered = new Set<string>();
  const uniq = (ns: KbNode[]) => [...new Map(ns.map((n) => [n.fm.id, n])).values()].sort((a, b) => a.fm.title.localeCompare(b.fm.title));

  for (const act of g.select(f)) {
    const a = act.fm.attrs as Record<string, unknown>;
    const component = g.out(act.fm.id, "part_of").find((n) => n.fm.type === "Component");
    const screens = component ? screensOf(g, component) : [];
    const uiRules = list<Rule>(a.validations);
    const uiChecks = rulesByField(uiRules);
    const reactions = list<{ kind: string; text: string; branch: string }>(a.reactions);
    const after = reactions.map((r) => `${r.branch === "error" ? "on error: " : ""}${r.kind === "navigate" ? `go to ${r.text}` : r.kind === "emit" ? `tells the parent (${r.text})` : `“${r.text}”`}`);
    const apis = g.out(act.fm.id, "calls").filter((n) => n.fm.type === "Endpoint");
    const unresolved = strings(a.unresolvedCalls);
    for (const api of apis.length ? apis : [undefined]) {
      const ea = (api?.fm.attrs ?? {}) as Record<string, unknown>;
      const server = list<Rule>(ea.validation);
      const entities = api ? uniq([...g.out(api.fm.id, "writes"), ...g.out(api.fm.id, "reads")]) : [];
      const data = api ? dataOf(api, entities) : [];
      const parts = [act, component, api, ...screens].filter((x): x is KbNode => !!x);
      const features = uniq(parts.flatMap((p) => g.out(p.fm.id, "implements")).filter((n) => n.fm.type === "Feature"));
      const requirements = uniq([...parts, ...features].flatMap((p) => g.out(p.fm.id, "satisfies")).filter((n) => n.fm.type === "Requirement"));
      const tests = uniq([...parts, ...features].flatMap((p) => g.in(p.fm.id, "verifies")));
      for (const r of requirements) covered.add(r.fm.id);
      const gaps: string[] = [];
      if (!api && !unresolved.length && !reactions.length) gaps.push("does nothing visible");
      for (const c of unresolved) gaps.push(`API not found: ${c}`);
      if (api && uiRules.length && !server.length && /^(POST|PUT|PATCH|DELETE)$/.test(String(ea.method))) gaps.push("form checks not repeated on the server");
      if (api && !reactions.some((r) => r.branch === "error")) gaps.push("no message when it fails");
      if (api && /^(POST|PUT|PATCH|DELETE)$/.test(String(ea.method)) && !entities.length) gaps.push("no data written found");
      if (hasReqs && !requirements.length) gaps.push("no requirement");
      if (hasTests && !tests.length) gaps.push("no test");
      rows.push({ screens, component, action: act, uiChecks, api, serverChecks: rulesByField(server), data, entities, features, requirements, tests, after, gaps });
    }
  }

  // requirements no user action reaches: still listed, so the gap is visible
  for (const req of g.select("Requirement")) {
    if (covered.has(req.fm.id)) continue;
    const features = g.in(req.fm.id, "satisfies").filter((n) => n.fm.type === "Feature");
    const tests = uniq([req, ...features].flatMap((p) => g.in(p.fm.id, "verifies")));
    rows.push({
      screens: [],
      uiChecks: [],
      serverChecks: [],
      data: [],
      entities: [],
      features,
      requirements: [req],
      tests,
      after: [],
      gaps: [features.length ? "no user action traced" : "nothing implements it", ...(tests.length ? [] : ["no test"])],
    });
  }
  return rows;
}

/** Markdown table of the rows, with links. */
export function threadTable(rows: ThreadRow[], link: (n: KbNode) => string, empty: string): string {
  if (!rows.length) return empty;
  const ln = (ns: KbNode[]) => ns.map(link).join(", ");
  const txt = (xs: string[]) => xs.map(escapeMd).join("<br>");
  const out = [
    "| Screen | Action | Checked in the UI | API | Checked by the server | Data | After | Feature / requirement | Tests | Gaps |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of rows)
    out.push(
      `| ${ln(r.screens) || (r.component ? link(r.component) : "")} | ${r.action ? link(r.action) : ""} | ${txt(r.uiChecks)} | ${r.api ? link(r.api) : ""} | ${txt(r.serverChecks)} | ${txt(r.data)} | ${txt(r.after)} | ${ln([...r.features, ...r.requirements])} | ${ln(r.tests)} | ${r.gaps.length ? `**Gap:** ${txt(r.gaps)}` : "ok"} |`,
    );
  return out.join("\n");
}

const CSV_COLUMNS = [
  "Screen",
  "Screen ID",
  "Component",
  "Action",
  "Action ID",
  "Checked in the UI",
  "API",
  "API ID",
  "Checked by the server",
  "Data",
  "Tables",
  "After",
  "Features",
  "Requirements",
  "Requirement IDs",
  "Tests",
  "Gaps",
];

/** CSV (RFC 4180) of the rows, with ids so a spreadsheet can be joined back to the KB. */
export function threadCsv(rows: ThreadRow[]): string {
  const t = (ns: KbNode[]) => ns.map((n) => n.fm.title).join("; ");
  const ids = (ns: KbNode[]) => ns.map((n) => n.fm.id).join("; ");
  const lines = [CSV_COLUMNS.map(csv).join(",")];
  for (const r of rows)
    lines.push(
      [
        t(r.screens),
        ids(r.screens),
        r.component?.fm.title ?? "",
        r.action?.fm.title ?? "",
        r.action?.fm.id ?? "",
        r.uiChecks.join("; "),
        r.api?.fm.title ?? "",
        r.api?.fm.id ?? "",
        r.serverChecks.join("; "),
        r.data.join("; "),
        r.entities.map((e) => String(e.fm.attrs.table ?? e.fm.title)).join("; "),
        r.after.join("; "),
        t(r.features),
        t(r.requirements),
        ids(r.requirements),
        t(r.tests),
        r.gaps.join("; "),
      ]
        .map(csv)
        .join(","),
    );
  // the byte-order mark makes Excel read the file as UTF-8 (titles have curly quotes, names may have accents)
  return "﻿" + lines.join("\r\n") + "\r\n";
}

function csv(s: string): string {
  // a leading = + - @ would run as a formula in a spreadsheet
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Pages showing a component: the pages that render it, or render a component that (transitively) renders it. */
function screensOf(g: Graph, comp: KbNode): KbNode[] {
  const pages = new Map<string, KbNode>();
  const seen = new Set<string>();
  let frontier = [comp];
  for (let d = 0; d < 5 && frontier.length; d++) {
    const next: KbNode[] = [];
    for (const c of frontier) {
      if (seen.has(c.fm.id)) continue;
      seen.add(c.fm.id);
      for (const p of g.in(c.fm.id, "renders")) (p.fm.type === "Page" ? pages.set(p.fm.id, p) : next.push(p));
    }
    frontier = next;
  }
  return [...pages.values()].sort((a, b) => a.fm.title.localeCompare(b.fm.title));
}

/** `email: required, email` per field. */
function rulesByField(rules: Rule[]): string[] {
  const by = new Map<string, string[]>();
  for (const r of rules) by.set(r.field, [...(by.get(r.field) ?? []), r.value ? `${r.rule} ${r.value}` : r.rule]);
  return [...by].map(([f, rs]) => `${f}: ${[...new Set(rs)].join(", ")}`);
}

/** `writes orders (customer_email, quantity)`, from the handler's data access; edges when there is none. */
function dataOf(api: KbNode, entities: KbNode[]): string[] {
  const access = list<{ entity: string; op: string; columns?: string[] }>(api.fm.attrs.dataAccess);
  if (access.length) return [...new Set(access.map((d) => `${d.op === "read" ? "reads" : "writes"} ${d.entity}${d.columns?.length ? ` (${d.columns.join(", ")})` : ""}`))];
  const w = new Set(api.fm.edges.writes ?? []);
  return entities.map((e) => `${w.has(e.fm.id) ? "writes" : "reads"} ${String(e.fm.attrs.table ?? e.fm.title)}`);
}

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
