import { getAutoBlock, type KbNode } from "@kbx/spec";
import { escapeMd, firstSentence, summaryOf, type Filter, type Graph } from "./query.js";

/**
 * Directives that give documents their body: document control, scope, overview, full feature and
 * API sections, a data dictionary and test ideas. Everything comes from the KB; where the KB has
 * nothing, the output says what is missing and how to add it.
 */
export interface DetailCtx {
  g: Graph;
  link: (n: KbNode) => string;
  icon: (n: KbNode) => string;
}

const STAMP = /^<!-- kbx:[\w-]+ inputs=[0-9a-f]+ out=[0-9a-f]+ -->\n?/;

/** A generated block's text without its stamp (use case, overview). */
export function blockText(n: KbNode, block: string): string | undefined {
  return getAutoBlock(n.body, block)?.replace(STAMP, "").trim() || undefined;
}

const live = (g: Graph, f: Filter) => g.select(f);

// ---------------------------------------------------------------------------- document control

export function control({ g }: DetailCtx, docTitle: string): string {
  const nodes = g.nodes.filter((n) => n.fm.status !== "deprecated");
  const by = (k: string) => nodes.filter((n) => n.fm.status === k).length;
  const product = g.select("Product")[0];
  const origin = (re: RegExp) => nodes.filter((n) => re.test(n.fm.origin ?? "")).length;
  const sources = [
    [origin(/static/), "from the code"],
    [origin(/runtime/), "from the running app"],
    [origin(/intake/), "from documents and meetings"],
    [origin(/interview/), "from the interview"],
    [origin(/features|figma/), "proposed by a model or imported from designs"],
    [origin(/^(human|studio)/), "written by people"],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, what]) => `${n} ${what}`);
  const latest = nodes.map((n) => n.fm.updated ?? "").sort().pop();
  const settled = by("verified") + by("approved");
  const rows = [
    ["Document", docTitle],
    ["Product", product?.fm.title ?? "—"],
    ["Generated", "{{now}} by kbx from the knowledge base (regenerate with `kbx docs`)"],
    ["Knowledge base", `${nodes.length} pages, last changed ${latest || "—"}`],
    ["Status of the content", `${settled} confirmed (verified or approved), ${by("draft")} draft, ${by("proposed")} proposed, ${by("needs-review")} waiting for review`],
    ["Sources", sources.length ? sources.join(" · ") : "—"],
    ["Document status", settled === nodes.length && nodes.length ? "Confirmed: every page is verified or approved" : "Working draft: proposed and draft pages are not confirmed yet (`kbx review`)"],
  ];
  return ["| | |", "|---|---|", ...rows.map(([k, v]) => `| **${k}** | ${v} |`)].join("\n");
}

// ---------------------------------------------------------------------------- scope

export function scope({ g, link }: DetailCtx): string {
  const modules = live(g, "Module");
  if (!modules.length) return "_No functional areas found yet. Run `kbx discover`._";
  const count = (m: KbNode, types: string[]) => g.in(m.fm.id, "part_of").filter((n) => types.includes(n.fm.type) && n.fm.status !== "deprecated").length;
  const allFeatures = g.select("Feature");
  const rows = modules.map((m) => {
    const features = allFeatures.filter((f) => moduleOf(g, f)?.fm.id === m.fm.id).length;
    const screens = count(m, ["Page"]);
    const apis = count(m, ["Endpoint"]);
    const data = count(m, ["Entity"]);
    return `| ${link(m)} | ${escapeMd(firstSentence(summaryOf(m)))} | ${features} | ${screens} | ${apis} | ${data} |`;
  });
  const out = ["**In scope:** the functional areas below, as found in the knowledge base.", "", "| Area | What it covers | Features | Screens | APIs | Data |", "|---|---|---|---|---|---|", ...rows];
  const rejected = g.select({ type: "Feature", status: "deprecated" });
  out.push("", "**Out of scope:**", "");
  out.push(rejected.length ? rejected.map((n) => `- ${link(n)} _(rejected or retired)_`).join("\n") : "_Nothing recorded as out of scope. Reject a proposed feature in `kbx review` to list it here._");
  return out.join("\n");
}

// ---------------------------------------------------------------------------- overview

export function overview({ g, link }: DetailCtx): string {
  const p = g.select("Product")[0];
  if (!p) return "_No product page yet._";
  const out: string[] = [];
  const vision = summaryOf(p);
  out.push(vision ? vision : "_The product's vision and goals are not written yet. Add them to the Summary of the product page (" + link(p) + ") or run `kbx interview`._");
  const sys = blockText(p, "overview");
  if (sys) out.push("", "**What the system does (from the code)**", "", sys);
  else out.push("", "_No system overview yet: `kbx discover --enrich` writes one from the modules and features when a model is configured._");
  return out.join("\n");
}

// ---------------------------------------------------------------------------- feature details

export function features(ctx: DetailCtx, f: Filter, level: number, empty: string): string {
  const { g, link, icon } = ctx;
  const ns = g.select(f);
  if (!ns.length) return empty;
  const h = "#".repeat(Math.min(Math.max(level, 2), 6));
  const sub = "#".repeat(Math.min(Math.max(level + 1, 3), 6));
  return ns
    .map((n) => {
      const parts = [`${h} ${n.fm.title}`, "", `${icon(n)} \`${n.fm.id}\` · ${link(n)}${moduleOf(g, n) ? ` · area: ${link(moduleOf(g, n)!)}` : ""}`];
      const s = summaryOf(n);
      parts.push("", s || "_No description yet._");
      const uc = blockText(n, "usecase");
      parts.push("", `${sub} Use case`, "", uc ? demote(uc) : "_No use case yet. `kbx discover --enrich` writes one when the feature has linked screens or APIs; or write it on the feature page._");

      const members = g.in(n.fm.id, "implements");
      const screens = members.filter((m) => m.fm.type === "Page" || m.fm.type === "Component" || m.fm.type === "Form");
      const apis = uniqNodes([...members.filter((m) => m.fm.type === "Endpoint"), ...screens.flatMap((s) => [...g.out(s.fm.id, "calls"), ...g.out(s.fm.id, "renders").flatMap((c) => g.out(c.fm.id, "calls"))])]);
      const data = uniqNodes(apis.flatMap((a) => [...g.out(a.fm.id, "reads"), ...g.out(a.fm.id, "writes")]));
      const rules = uniqNodes([...g.out(n.fm.id, "guarded_by"), ...g.in(n.fm.id, "part_of").filter((r) => r.fm.type === "BusinessRule")]);
      const criteria = g.in(n.fm.id, "verifies").filter((c) => c.fm.type === "AcceptanceCriteria");
      const tests = g.in(n.fm.id, "verifies").filter((c) => c.fm.type === "TestCase");
      const reqs = uniqNodes([...g.out(n.fm.id, "realizes"), ...g.out(n.fm.id, "satisfies")]);

      const rows: [string, string][] = [
        ["Screens", screens.map(link).join(", ")],
        ["APIs", apis.map((a) => `${link(a)}${Array.isArray(a.fm.attrs.auth) && a.fm.attrs.auth.length ? " 🔒" : ""}`).join(", ")],
        ["Data", data.map(link).join(", ")],
        ["Business rules", rules.map(link).join(", ")],
        ["Requirements", reqs.map(link).join(", ")],
        ["Tests", tests.map(link).join(", ")],
      ];
      parts.push("", `${sub} Built from`, "", "| | |", "|---|---|", ...rows.map(([k, v]) => `| **${k}** | ${v || "—"} |`));
      if (apis.some((a) => Array.isArray(a.fm.attrs.auth) && a.fm.attrs.auth.length)) parts.push("", "🔒 the API checks access in its code.");
      parts.push("", `${sub} Acceptance criteria`, "");
      parts.push(
        criteria.length
          ? criteria.map((c) => `- ${link(c)}${c.fm.attrs.given ? `: given ${c.fm.attrs.given}, when ${c.fm.attrs.when}, then ${c.fm.attrs.then}` : ""}`).join("\n")
          : "_None yet. Add them in the studio, or approve the feature and let the planner propose them._",
      );
      const qs = (Array.isArray(n.fm.attrs.openQuestions) ? n.fm.attrs.openQuestions : []) as string[];
      if (qs.length) parts.push("", `${sub} Open questions`, "", ...qs.map((q) => `- ${escapeMd(q)}`));
      return parts.join("\n");
    })
    .join("\n\n");
}

// ---------------------------------------------------------------------------- API details

export function endpoints(ctx: DetailCtx, f: Filter, level: number, empty: string): string {
  const { g, link, icon } = ctx;
  const ns = g.select(f);
  if (!ns.length) return empty;
  const h = "#".repeat(Math.min(Math.max(level, 2), 6));
  const sub = "#".repeat(Math.min(Math.max(level + 1, 3), 6));
  // grouped by functional area, in path order inside each
  const groups = new Map<string, { title: string; mod?: KbNode; items: KbNode[] }>();
  for (const n of ns) {
    const m = moduleOf(g, n);
    const key = m?.fm.id ?? "~";
    const grp = groups.get(key) ?? groups.set(key, { title: m?.fm.title ?? "Other", mod: m, items: [] }).get(key)!;
    grp.items.push(n);
  }
  const out: string[] = [];
  for (const grp of [...groups.values()].sort((a, b) => a.title.localeCompare(b.title))) {
    out.push(`${h} ${grp.title}`, "");
    if (grp.mod && summaryOf(grp.mod)) out.push(firstSentence(summaryOf(grp.mod)), "");
    for (const n of grp.items.sort((a, b) => String(a.fm.attrs.path).localeCompare(String(b.fm.attrs.path)) || a.fm.title.localeCompare(b.fm.title))) {
      const a = n.fm.attrs as Record<string, unknown>;
      const r = (a.request ?? {}) as { path?: string[]; query?: string[]; body?: string[]; bodyType?: string; bodyPassThrough?: boolean };
      const list = (xs?: unknown) => (Array.isArray(xs) && xs.length ? xs.map((x) => `\`${x}\``).join(", ") : "");
      const body = [list(r.body), r.bodyType ? `type \`${r.bodyType}\`` : "", r.bodyPassThrough ? "whole body passed on (fields not listed in the handler)" : ""].filter(Boolean).join("; ");
      const rows: [string, string][] = [
        ["Path parameters", list(r.path)],
        ["Query parameters", list(r.query)],
        ["Request body", body],
        ["Responses", Array.isArray(a.responses) ? a.responses.map((c) => `\`${c}\` ${STATUS_TEXT[Number(c)] ?? ""}`.trim()).join(", ") : ""],
        ["Access check", list(a.auth)],
        ["Reads", g.out(n.fm.id, "reads").map(link).join(", ")],
        ["Writes", g.out(n.fm.id, "writes").map(link).join(", ")],
        ["Called from", g.in(n.fm.id, "calls").map(link).join(", ")],
        ["Feature", g.out(n.fm.id, "implements").map(link).join(", ")],
        ["Code", n.fm.evidence.code.map((c) => `\`${c}\``).join(", ")],
      ];
      out.push(`${sub} ${n.fm.title}`, "", `${icon(n)} ${link(n)}`, "", summaryOf(n) || "_No summary yet._", "", "| | |", "|---|---|", ...rows.filter(([, v]) => v).map(([k, v]) => `| **${k}** | ${v} |`), "");
      if (!rows.slice(0, 5).some(([, v]) => v)) out.push("_The handler's code shows no parameters, status codes or access checks (it may delegate them to shared code)._", "");
    }
  }
  return out.join("\n").trimEnd();
}

const STATUS_TEXT: Record<number, string> = {
  200: "OK", 201: "Created", 202: "Accepted", 204: "No content", 301: "Moved", 302: "Redirect", 400: "Bad request", 401: "Not signed in", 403: "Forbidden", 404: "Not found", 405: "Method not allowed", 409: "Conflict", 422: "Invalid data", 429: "Too many requests", 500: "Server error", 502: "Upstream error", 503: "Unavailable",
};

// ---------------------------------------------------------------------------- data dictionary

export function dictionary(ctx: DetailCtx, f: Filter, level: number, empty: string): string {
  const { g, link } = ctx;
  const ns = g.select(f);
  if (!ns.length) return empty;
  const h = "#".repeat(Math.min(Math.max(level, 2), 6));
  return ns
    .map((n) => {
      const fields = (Array.isArray(n.fm.attrs.fields) ? n.fm.attrs.fields : []) as { name: string; type?: string }[];
      const readers = g.in(n.fm.id, "reads");
      const writers = g.in(n.fm.id, "writes");
      const parts = [`${h} ${n.fm.title}`, "", `${link(n)}${n.fm.attrs.framework ? ` · ${n.fm.attrs.framework}` : ""}`, "", summaryOf(n) || "_No description yet._", ""];
      parts.push(fields.length ? ["| Field | Type |", "|---|---|", ...fields.map((x) => `| \`${x.name}\` | ${x.type ? `\`${escapeMd(x.type)}\`` : ""} |`)].join("\n") : "_No fields found in the code._");
      if (readers.length || writers.length) parts.push("", `Read by ${readers.map(link).join(", ") || "—"} · written by ${writers.map(link).join(", ") || "—"}`);
      return parts.join("\n");
    })
    .join("\n\n");
}

// ---------------------------------------------------------------------------- test ideas

/** Test scenarios that follow from what the KB knows: each status code, access check and use case. */
export function testIdeas({ g, link }: DetailCtx, empty: string): string {
  const rows: string[] = [];
  for (const n of g.select("Endpoint")) {
    const a = n.fm.attrs as Record<string, unknown>;
    const r = (a.request ?? {}) as { path?: string[]; body?: string[] };
    const codes = (Array.isArray(a.responses) ? a.responses : []).map(Number);
    const ideas: [string, string][] = [];
    for (const c of codes) {
      if (c >= 200 && c < 300) ideas.push([`valid request${r.body?.length ? ` with ${r.body.join(", ")}` : ""}`, `${c} ${STATUS_TEXT[c] ?? ""}`.trim()]);
      else if (c === 400 || c === 422) ideas.push([`missing or invalid input${r.body?.length ? ` (${r.body.join(", ")})` : ""}`, `${c}`]);
      else if (c === 401) ideas.push(["not signed in", "401"]);
      else if (c === 403) ideas.push(["signed in without the required role", "403"]);
      else if (c === 404) ideas.push([`unknown ${r.path?.length ? r.path.join(", ") : "item"}`, "404"]);
      else if (c === 409) ideas.push(["duplicate or conflicting data", "409"]);
      else if (c >= 500) ideas.push(["a dependency fails", `${c}`]);
    }
    if (Array.isArray(a.auth) && a.auth.length && !codes.some((c) => c === 401 || c === 403)) ideas.push([`without passing ${a.auth.join(", ")}`, "refused"]);
    for (const [scenario, expect] of ideas) rows.push(`| ${link(n)} | ${escapeMd(scenario)} | ${expect} | API |`);
  }
  for (const f of g.select("Feature")) {
    const uc = blockText(f, "usecase");
    if (!uc || uc.startsWith("_No ")) continue; // a note that no use case could be written
    rows.push(`| ${link(f)} | main flow of the use case | outcome as described | end to end |`);
    const alts = uc.split("**Alternative and error flows**")[1]?.split("**Outcome")[0] ?? "";
    for (const l of alts.split("\n").filter((x) => x.startsWith("- "))) rows.push(`| ${link(f)} | ${escapeMd(l.slice(2).trim())} | as described | end to end |`);
  }
  if (!rows.length) return empty;
  return ["| Item | Scenario | Expected | Level |", "|---|---|---|---|", ...rows].join("\n");
}

// ---------------------------------------------------------------------------- helpers

export function moduleOf(g: Graph, n: KbNode): KbNode | undefined {
  const own = g.out(n.fm.id, "part_of").find((m) => m.fm.type === "Module");
  if (own || n.fm.type !== "Feature") return own;
  // a feature found in a document has no module yet: the area most of its screens and APIs belong to
  const votes = new Map<string, number>();
  for (const m of g.in(n.fm.id, "implements"))
    for (const mod of g.out(m.fm.id, "part_of").filter((x) => x.fm.type === "Module")) votes.set(mod.fm.id, (votes.get(mod.fm.id) ?? 0) + 1);
  const best = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best ? g.byId.get(best[0]) : undefined;
}

function uniqNodes(ns: KbNode[]): KbNode[] {
  const seen = new Set<string>();
  return ns.filter((n) => !seen.has(n.fm.id) && seen.add(n.fm.id)).sort((a, b) => a.fm.title.localeCompare(b.fm.title));
}

/** Use-case markup sits under a section heading: keep its bold labels, drop the model note to italics already there. */
function demote(md: string): string {
  return md.replace(/^#{1,6} /gm, "");
}
