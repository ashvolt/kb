import { modelOf, type KbNode } from "@kbx/spec";
import { escapeMd, summaryOf, type Graph } from "./query.js";
import { accessOf, authOf, decisionQueue, findings, findingsMarkdown, methodOf, queueMarkdown, questions, rolesOf, WRITES, type Finding } from "./findings.js";
import { actionOf, ownersOf, pageHostsOf, screenMarkdown, screenModel, screens, type Region, type ScreenData, type ScreenModel } from "./screen.js";
import { featureRuns } from "./process.js";
import { featureParts } from "./domain.js";
import type { BookData } from "./book.js";
import { signoffRows, signoffsMarkdown } from "./signoff.js";

/**
 * The shared rows of the book, written out once per ground (section 3 of the book structure): the business
 * document says it in words, the developer document adds where it is in the code. Both read the same rows,
 * so the two never disagree. A business document never shows a route, a file, a handler, an API path, an
 * HTTP code, a table or a command.
 */

export type Ground = "business" | "developer";
export const GROUND_SECTIONS = ["completeness", "access", "objects", "screens", "findings", "queue", "top", "parts", "system", "unplaced", "run", "tests", "placement", "where", "signoffs"] as const;
export type GroundSection = (typeof GROUND_SECTIONS)[number];

export interface GroundCtx {
  g: Graph;
  link: (n: KbNode) => string;
  book?: BookData;
  /** A feature or capability the section is limited to (`within: this`). */
  within?: string;
}

const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";
const esc = (s: string) => escapeMd(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const PLACEHOLDER = /^_?Not summari[sz]ed yet/i;
/** Words that say a field holds something about a person (customerEmail, phone_number, date_of_birth). */
const PERSONAL = /^(e ?mail|phone|mobile|surname|address|street|postcode|zip|birth|dob|ssn|passport|iban|card|first name|last name|full name|account number|national id)$/;
/** A record about a person: its plain "name" is a person's name too. */
const PERSON = /user|customer|person|people|contact|employee|member|patient|client|staff|student|account/i;
const fieldWords = (f: string) => f.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().split(/\s+/);
function isPersonal(field: string, entity: string): boolean {
  const ws = fieldWords(field);
  const pairs = ws.map((w, i) => [w, ws[i + 1] ? `${w} ${ws[i + 1]}` : ""]).flat();
  return pairs.some((w) => w && PERSONAL.test(w)) || (PERSON.test(entity) && ws.length === 1 && ws[0] === "name");
}
const SETTLED = new Set(["approved", "verified"]);

/** One section of the book for one ground. */
export function groundMarkdown(section: GroundSection, view: Ground, ctx: GroundCtx, empty = "_None yet._"): string {
  switch (section) {
    case "completeness":
      return completeness(ctx, view);
    case "access":
      return access(ctx, view, empty);
    case "objects":
      return objects(ctx, view, empty);
    case "screens":
      return screensOf(ctx, view, empty);
    case "findings":
      return findingsOf(ctx, view, empty);
    case "queue":
      return queueOf(ctx, view, empty);
    case "top":
      return top(ctx, empty);
    case "parts":
    case "system":
      return parts(ctx, section === "system" ? "developer" : view, empty);
    case "unplaced":
      return unplaced(ctx, empty);
    case "run":
      return run(ctx, empty);
    case "tests":
      return tests(ctx, view, empty);
    case "placement":
      return placement(view);
    case "where":
      return where(ctx, view, empty);
    case "signoffs": {
      const rows = signoffRows(ctx.g, ctx.book?.signoffs ?? {}, ctx.book?.screens);
      return rows.some((r) => view === "developer" || r.layer === "business") ? signoffsMarkdown(rows, view) : empty;
    }
  }
}

// ------------------------------------------------------------------------------------------------ shared rows

function registerOf(ctx: GroundCtx): Finding[] {
  return findings(ctx.g, ctx.book?.findings ?? {});
}

function models(ctx: GroundCtx): ScreenModel[] {
  return screens(ctx.g)
    .map((p) => screenModel(ctx.g, p.fm.id, { data: ctx.book?.screens }))
    .filter((m): m is ScreenModel => !!m);
}

const flat = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...flat(r.regions)]);

/** Every role the code names: page guards, access checks, Role pages. */
function rolesInCode(g: Graph): string[] {
  const out = new Set<string>();
  for (const n of g.nodes.filter(live)) if (n.fm.type === "Endpoint" || n.fm.type === "Page") for (const r of rolesOf(n, g)) out.add(r);
  for (const r of g.select("Role").filter(live)) out.add(r.fm.title);
  return [...out].sort();
}

/** "requireRole" in a business sentence: the roles in words, or "anyone (no check found)". */
const allowedWords = (roles: string[], checked: boolean) => (roles.length ? `only ${roles.join(" or ")}` : checked ? "anyone signed in" : "anyone: no check found");

// ------------------------------------------------------------------------------------------------ B0, D0

function completeness(ctx: GroundCtx, view: Ground): string {
  const g = ctx.g;
  const caps = g.select("Capability").filter(live);
  const named = caps.filter((c) => SETTLED.has(c.fm.status)).length;
  const feats = g.select("Feature").filter(live);
  const seen = feats.filter((f) => featureRuns(g, f.fm.id, featureParts(g, f).screens).length > 0).length;
  const ms = models(ctx).filter((m) => !m.leadsTo);
  const walked = ms.filter((m) => m.runs.recordings || m.runs.tests).length;
  const regions = ms.flatMap((m) => flat(m.regions));
  const confirmed = regions.filter((r) => r.confirmed).length;
  const rules = g.select("BusinessRule").filter(live);
  const checked = rules.filter((r) => r.fm.evidence.code.length > 0 || [...Object.values(r.fm.edges).flat()].some((id) => ["Endpoint", "Component", "Interaction"].includes(g.byId.get(id)?.fm.type ?? ""))).length;
  const fs = registerOf(ctx);
  const qs = questions(g, { data: ctx.book?.screens, decisions: ctx.book?.findings });
  const openF = fs.filter((f) => f.status === "open");
  const businessF = openF.filter((f) => f.layer === "business").length;
  const signs = signoffRows(g, ctx.book?.signoffs ?? {}, ctx.book?.screens).filter((r) => view === "developer" || r.layer === "business");
  const rows: [string, string][] = [
    ["Capabilities", caps.length ? `${caps.length}: ${named} confirmed by a person, ${caps.length - named} proposed` : "none yet: the code is not grouped into capabilities"],
    ["Features seen in use", feats.length ? `${seen} of ${feats.length} (in a recording or a test)` : "no feature yet"],
    ["Screens walked", ms.length ? `${walked} of ${ms.length}` : "no screen found"],
    ["Parts of screens confirmed by a person", regions.length ? `${confirmed} of ${regions.length}` : "no part found"],
    ["Rules tied to the code that checks them", rules.length ? `${checked} of ${rules.length}` : "no rule yet"],
    ["Findings open", view === "business" ? `${businessF} for the business${openF.length > businessF ? `, ${openF.length - businessF} more only a developer can act on` : ""}` : `${openF.length} (${businessF} in the business view)`],
    ["Signed by a person", signs.length ? `${signs.filter((r) => r.state === "signed").length} still true${signs.some((r) => r.state !== "signed") ? `, ${signs.filter((r) => r.state !== "signed").length} to check again` : ""}` : "nothing signed yet"],
    ["Questions open", `${qs.filter((q) => q.open && (view === "developer" ? q.decide === "developer" || q.kind === "recorded-only" : q.decide !== "developer")).length} ${view === "business" ? "for the business" : "for developers"}`],
  ];
  return ["| What | How complete |", "|---|---|", ...rows.map(([a, b]) => `| ${a} | ${esc(b)} |`)].join("\n");
}

// ------------------------------------------------------------------------------------------------ B3, D4

interface AccessRow {
  action: KbNode;
  label: string;
  screens: KbNode[];
  condition?: string;
  screenRoles: string[];
  api?: KbNode;
  serverRoles: string[];
  checks: string[];
  feature?: { id: string; title: string };
  finding?: Finding;
}

function accessRows(ctx: GroundCtx, fs: Finding[]): AccessRow[] {
  const g = ctx.g;
  const owners = ownersOf(g);
  const rows: AccessRow[] = [];
  for (const a of g.select("Interaction").filter(live)) {
    const apis = g.out(a.fm.id, "calls").filter((e) => e.fm.type === "Endpoint" && live(e));
    if (!apis.length) continue;
    const view = actionOf(a, g);
    const pages = [...pageHostsOf(a, g)].map((id) => g.byId.get(id)).filter((p): p is KbNode => !!p);
    const own = owners.ofAction(a.fm.id);
    if (ctx.within && own.feature?.id !== ctx.within && own.capability?.id !== ctx.within) continue;
    for (const api of apis)
      rows.push({
        action: a,
        label: view.label,
        screens: pages,
        condition: view.condition,
        screenRoles: uniq(pages.flatMap((p) => rolesOf(p, g))),
        api,
        serverRoles: rolesOf(api, g),
        checks: authOf(api),
        feature: own.feature,
        finding: fs.find((f) => (f.kind === "shown-vs-allowed" || f.kind === "write-without-check") && f.about.includes(a.fm.id) && f.about.includes(api.fm.id)),
      });
  }
  return rows.sort((x, y) => (x.screens[0]?.fm.title ?? "").localeCompare(y.screens[0]?.fm.title ?? "") || x.label.localeCompare(y.label));
}

function shownWords(r: AccessRow, view: Ground): string {
  const parts: string[] = [];
  if (r.screenRoles.length) parts.push(`${r.screenRoles.join(" or ")} (who open the screen)`);
  if (r.condition) {
    const named = rolesInCodeOf(r.condition);
    parts.push(view === "developer" ? `when \`${r.condition}\`` : named.length ? `only ${named.join(" or ")}` : "on a condition");
  }
  return parts.length ? parts.join(", ") : "everyone who opens the screen";
}
/** Role words a screen condition names (`user.role === "admin"` -> admin). */
const rolesInCodeOf = (cond: string) => [...cond.matchAll(/["'`]([\w-]+)["'`]/g)].map((m) => m[1]!);

function access(ctx: GroundCtx, view: Ground, empty: string): string {
  const g = ctx.g;
  const fs = registerOf(ctx);
  const rows = accessRows(ctx, fs);
  const roles = rolesInCode(g);
  const out: string[] = [];
  if (!ctx.within) {
    out.push(
      roles.length
        ? `**Roles the code names:** ${roles.map((r) => (view === "developer" ? `\`${r}\`` : r)).join(", ")}.`
        : "**Roles:** the code names none. Either everyone signed in can do everything, or the check is made somewhere the scan does not read (an app-wide check, a gateway): ask a developer.",
    );
    // what each role can do: the features whose actions need it
    const feats = g.select("Feature").filter(live);
    const owned = rows.filter((r) => r.feature).length;
    if (roles.length && feats.length && !owned) out.push("", "What each role can do per feature is not known yet: no feature in the KB is tied to the screens' actions.");
    if (roles.length && feats.length && owned) {
      const owners = ownersOf(g);
      const need = (f: KbNode, role: string) => {
        const mine = rows.filter((r) => owners.ofAction(r.action.fm.id).feature?.id === f.fm.id);
        if (!mine.length) return "not known";
        const open = mine.filter((r) => !r.serverRoles.length).length;
        const theirs = mine.filter((r) => r.serverRoles.includes(role)).length;
        return theirs === mine.length ? "all" : theirs + open ? `${theirs + open} of ${mine.length} actions` : "none";
      };
      out.push("", "**What each role can do**, from the system's checks:", "", `| Feature | ${roles.map(esc).join(" | ")} |`, `|---|${roles.map(() => "---").join("|")}|`);
      for (const f of feats) out.push(`| ${ctx.link(f)} | ${roles.map((r) => need(f, r)).join(" | ")} |`);
    }
  }
  if (!rows.length) return out.length ? out.join("\n") : empty;
  out.push("", "**Shown to and allowed to**, for each action that asks the system to do something. A screen can show a button to everyone that only some people may use:", "");
  if (view === "business") {
    out.push("| Screen | Action | Shown to | Allowed to | Finding |", "|---|---|---|---|---|");
    for (const r of rows) out.push(`| ${esc(r.screens.map((p) => p.fm.title).join(", ") || "not on a screen")} | ${esc(r.label)} | ${esc(shownWords(r, view))} | ${esc(allowedWords(r.serverRoles, r.checks.length > 0))} | ${r.finding?.layer === "business" ? r.finding.id : ""} |`);
  } else {
    out.push("| Action | Screen shows it | API | Server requires | Check (file:line) | Finding |", "|---|---|---|---|---|---|");
    for (const r of rows)
      out.push(
        `| ${esc(r.label)} (\`${r.action.fm.id}\`) | ${esc(shownWords(r, view))} | \`${esc(r.api!.fm.title)}\` | ${r.checks.length ? r.checks.map((c) => `\`${esc(c)}\``).join(", ") : "none found"} | ${r.api!.fm.evidence.code[0] ? `\`${r.api!.fm.evidence.code[0]}\`` : ""} | ${r.finding?.id ?? ""} |`,
      );
    // writes nobody checks, with or without a screen
    const open = g
      .select("Endpoint")
      .filter(live)
      .filter((e) => (WRITES.has(methodOf(e)) || accessOf(e).some((d) => d.op === "write") || g.out(e.fm.id, "writes").length > 0) && !rolesOf(e, g).length && !authOf(e).length);
    if (open.length && !ctx.within) {
      out.push("", `**Writes with no access check found** (${open.length} of ${g.select("Endpoint").filter(live).length} APIs):`, "");
      for (const e of open) out.push(`- \`${e.fm.title}\`${e.fm.evidence.code[0] ? ` in \`${e.fm.evidence.code[0]}\`` : ""}`);
      out.push("", "_Only each API's own handler chain is read: an app-wide check (middleware, a gateway) is not seen. Confirm before acting on a row._");
    }
  }
  return out.join("\n");
}

// ------------------------------------------------------------------------------------------------ B4, D5

interface FieldStates {
  field: string;
  values: string[];
  initial?: string;
  transitions: { to: string; from: string[]; by: string; assumed?: boolean }[];
}
const word = (v: string) => v.replace(/[_-]+/g, " ").toLowerCase();

function objects(ctx: GroundCtx, view: Ground, empty: string): string {
  const g = ctx.g;
  const ents = g.select("Entity").filter(live);
  if (!ents.length) return empty;
  const fs = registerOf(ctx);
  // the folders the scan read code from: where a write of a status value would have been found
  const repos = uniq(g.nodes.flatMap((n) => n.fm.evidence.code.map((c) => c.split(/[\\/]/)[0]!)).filter((x) => x && !x.includes("#"))).sort();
  const out: string[] = [];
  for (const e of ents) {
    const dev = view === "developer";
    out.push(`### ${e.fm.title}`, "");
    const s = summaryOf(e);
    out.push(s && !PLACEHOLDER.test(s) ? s : "_What it means is not written yet: define it on its page._", "");
    const mod = g.out(e.fm.id, "part_of").find((m) => m.fm.type === "Module");
    const fields = (Array.isArray(e.fm.attrs.fields) ? e.fm.attrs.fields : []) as { name?: string; type?: string }[];
    const personal = fields.filter((f) => f.name && isPersonal(f.name, e.fm.title));
    const facts: string[] = [];
    if (mod) facts.push(`Part of ${mod.fm.title}.`);
    facts.push(personal.length ? `Holds personal data${dev ? ` (${personal.map((f) => `\`${f.name}\``).join(", ")})` : ` (${personal.map((f) => fieldWords(f.name!).join(" ")).join(", ")})`}.` : fields.length ? "No field looks like personal data." : "");
    if (dev) {
      const table = e.fm.attrs.table ?? e.fm.attrs.collection;
      facts.push(`${table ? `Table \`${table}\`` : "Table not named in the code"}${e.fm.attrs.framework ? ` (${e.fm.attrs.framework})` : ""}${e.fm.evidence.code[0] ? `, defined in \`${e.fm.evidence.code[0]}\`` : ""}.`);
      const model = modelOf(e).fields;
      if (model.length) facts.push(`Fields: ${model.map((f) => `\`${f.name}\` ${f.type}${f.required ? ", required" : ""}${f.key ? `, ${f.key} key` : ""}${f.ref ? ` to ${f.ref}` : ""}`).join("; ")}.`);
    }
    out.push(facts.filter(Boolean).join(" "), "");
    for (const st of (Array.isArray(e.fm.attrs.states) ? e.fm.attrs.states : []) as FieldStates[]) {
      out.push(`**Its ${word(st.field)}:** ${st.values.map((v) => (dev ? `\`${v}\`` : word(v))).join(", ")}${st.initial ? `; a new one starts as ${dev ? `\`${st.initial}\`` : word(st.initial)}` : ""}.`, "");
      if (st.transitions.length) {
        out.push(dev ? "| From | To | Written by |" : "| From | To | Done by |", "|---|---|---|");
        for (const t of st.transitions) {
          const by = g.byId.get(t.by);
          const users = by ? uniq(g.in(by.fm.id, "calls").map((a) => ownersOf(g).ofAction(a.fm.id).feature?.title).filter((x): x is string => !!x)) : [];
          const who = dev ? `${by ? `\`${by.fm.title}\`` : t.by}${by?.fm.evidence.code[0] ? ` (\`${by.fm.evidence.code[0]}\`)` : ""}` : users.join(", ") || "not known: no feature is tied to it";
          out.push(`| ${[t.from ?? []].flat().map((v: string) => (dev ? `\`${v}\`` : word(v))).join(", ") || "new"} | ${dev ? `\`${t.to}\`` : word(t.to)} | ${esc(who)}${t.assumed ? " (assumed)" : ""} |`);
        }
        out.push("");
      } else out.push(dev ? `_No write of these values found in ${repos.length ? repos.map((r) => `\`${r}\``).join(", ") : "the repositories read"}._` : "_The code read sets none of these values: how it moves from one to the next is not known yet._", "");
    }
    // words on the screen that do not match what the code does to this object
    const apis = new Set([...g.in(e.fm.id, "writes"), ...g.in(e.fm.id, "reads")].map((a) => a.fm.id));
    const mismatch = fs.filter((f) => f.kind === "word-vs-operation" && f.about.some((id) => apis.has(id)));
    if (mismatch.length) out.push(`**Words that do not match the code:** ${mismatch.map((f) => `${esc(f.title)} (${f.id})`).join("; ")}.`, "");
  }
  return out.join("\n").trimEnd();
}

// ------------------------------------------------------------------------------------------------ B7, D6

function screensOf(ctx: GroundCtx, view: Ground, empty: string): string {
  const ms = models(ctx);
  if (!ms.length) return empty;
  const link = (id: string) => {
    const n = ctx.g.byId.get(id);
    return n ? ctx.link(n) : id;
  };
  const out: string[] = [];
  for (const m of ms) {
    out.push(`## ${m.leadsTo ? "The menu and header" : m.name}`, "");
    if (view === "developer" && !m.leadsTo) out.push(`Reference: \`${m.screen}\``, "");
    out.push(screenMarkdown(m, { view, link }), "");
  }
  return out.join("\n").trimEnd();
}

// ------------------------------------------------------------------------------------------------ B9, D7, B12

function findingsOf(ctx: GroundCtx, view: Ground, empty: string): string {
  let fs = registerOf(ctx);
  if (ctx.within) fs = fs.filter((f) => f.features.some((x) => x.id === ctx.within) || f.capabilities.some((x) => x.id === ctx.within));
  if (!fs.length) return empty;
  return findingsMarkdown(fs, view);
}

function queueOf(ctx: GroundCtx, view: Ground, empty: string): string {
  const fs = registerOf(ctx);
  const qs = questions(ctx.g, { data: ctx.book?.screens, decisions: ctx.book?.findings });
  const items = decisionQueue(fs, qs, view);
  return items.length ? queueMarkdown(items, view) : empty;
}

/** B1's three things to know: the first open findings that change a business statement. */
function top(ctx: GroundCtx, empty: string): string {
  const fs = registerOf(ctx).filter((f) => f.status === "open" && f.layer === "business").slice(0, 3);
  return fs.length ? fs.map((f, i) => `${i + 1}. **${esc(f.title)}.** ${esc(f.why)}`).join("\n") : empty;
}

// ------------------------------------------------------------------------------------------------ B1 parts, D2

function parts(ctx: GroundCtx, view: Ground, empty: string): string {
  const g = ctx.g;
  const svcs = g.select("Service").filter(live);
  if (!svcs.length) return empty;
  const byId = (id: string) => g.byId.get(id);
  const holds = (s: KbNode) => (s.fm.attrs.holds ?? {}) as { pages?: number; endpoints?: number; entities?: number; components?: number };
  const usedBy = (s: KbNode) => g.in(s.fm.id, "depends_on").filter((x) => x.fm.type === "Service");
  if (view === "business") {
    const out = ["| Part | What it has | Used by |", "|---|---|---|"];
    for (const s of svcs) {
      const h = holds(s);
      const has = [h.pages ? plural(h.pages, "screen") : "", h.endpoints ? plural(h.endpoints, "service to other parts", "services to other parts") : "", h.entities ? `the data of ${plural(h.entities, "kind of record", "kinds of record")}` : ""].filter(Boolean).join(", ") || "shared code";
      const users = usedBy(s);
      out.push(`| ${esc(s.fm.title)} | ${esc(has)} | ${users.length ? esc(users.map((u) => u.fm.title).join(", ")) : h.pages ? "people" : "no screen or other part uses it yet: ask"} |`);
    }
    return out.join("\n");
  }
  const out = ["| Unit | Role | Folder | Language | Holds | Calls | Called by |", "|---|---|---|---|---|---|---|"];
  for (const s of svcs) {
    const h = holds(s);
    const calls = (Array.isArray(s.fm.edges.depends_on) ? s.fm.edges.depends_on : []).map((id) => byId(id)?.fm.title ?? id);
    const callers = usedBy(s);
    out.push(
      `| ${ctx.link(s)} | ${s.fm.attrs.role ?? ""} | \`${s.fm.attrs.repoPath ?? "."}\` | ${[...((s.fm.attrs.language as string[]) ?? []), s.fm.attrs.framework].filter(Boolean).join(", ")} | ${h.pages ?? 0} screens, ${h.endpoints ?? 0} APIs, ${h.entities ?? 0} entities | ${esc(calls.join(", ") || "none")} | ${esc(callers.map((c) => c.fm.title).join(", ") || (h.pages ? "people (it has screens)" : "no caller found in these repositories"))} |`,
    );
  }
  const apis = g.select("Endpoint").filter(live);
  const checked = apis.filter((e) => authOf(e).length || rolesOf(e, g).length).length;
  const validated = apis.filter((e) => Array.isArray(e.fm.attrs.validation) && (e.fm.attrs.validation as unknown[]).length).length;
  if (apis.length) out.push("", `**Cross-cutting checks:** ${checked} of ${apis.length} APIs check access in their handler; ${validated} of ${apis.length} check what they are sent.`);
  out.push("", "**Where new work goes:** a new screen next to the screens of its unit; a new part of a screen as a component in the same folder as the screen; a new API in the unit that holds the data it changes.");
  return out.join("\n");
}

/** B2's "Not placed yet": features no capability claims. */
function unplaced(ctx: GroundCtx, empty: string): string {
  const g = ctx.g;
  const fs = g.select("Feature").filter(live).filter((f) => !g.out(f.fm.id, "realizes").some((c) => c.fm.type === "Capability" && live(c)));
  return fs.length ? fs.map((f) => `- ${ctx.link(f)}`).join("\n") : empty;
}

// ------------------------------------------------------------------------------------------------ D1

function run(ctx: GroundCtx, empty: string): string {
  const g = ctx.g;
  const svcs = g.select("Service").filter(live);
  if (!svcs.length) return empty;
  const out: string[] = [];
  const runtimes = uniq(svcs.map((s) => String(s.fm.attrs.runtime ?? "")).filter(Boolean));
  const stores = uniq(svcs.flatMap((s) => (Array.isArray(s.fm.attrs.dataStores) ? (s.fm.attrs.dataStores as string[]) : [])));
  out.push(`**Prerequisites:** ${[...runtimes, ...stores.map((d) => `${d} (a client library for it is used)`)].join(", ") || "none found"}.`, "");
  const order = [...svcs].sort((a, b) => rank(a) - rank(b));
  out.push("| Unit | Folder | Runs on | Port | Manifest | Configuration names (values are never written here) |", "|---|---|---|---|---|---|");
  for (const s of order) {
    const a = s.fm.attrs as Record<string, unknown>;
    const ports = Array.isArray(a.ports) ? (a.ports as unknown[]).join(", ") : "";
    const keys = Array.isArray(a.configKeys) ? (a.configKeys as string[]) : [];
    out.push(`| ${ctx.link(s)} | \`${a.repoPath ?? "."}\` | ${esc(String(a.runtime ?? ""))}${a.role === "library" ? " (shared code: not run alone)" : ""} | ${ports || "not found"} | ${s.fm.evidence.code.map((c) => `\`${c}\``).join(", ") || "**none: blocks running**"} | ${keys.length ? keys.map((k) => `\`${k}\``).join(", ") : "none found"} |`);
  }
  // code the scan read that no unit holds: nothing says how to run it
  const held = svcs.map((s) => String(s.fm.attrs.repoPath ?? ".")).filter((p) => p !== ".");
  const loose = uniq(g.nodes.filter(live).filter((n) => ["Endpoint", "Page", "Entity"].includes(n.fm.type)).flatMap((n) => n.fm.evidence.code.map((c) => c.split(/[\\/]/)[0]!)))
    .filter((top) => top && !top.includes("#") && !held.some((h) => h === top || h.startsWith(`${top}/`) || top.startsWith(`${h}/`)))
    .sort();
  if (loose.length && !svcs.some((s) => (s.fm.attrs.repoPath ?? ".") === "."))
    out.push("", `**Blocks running:** the code in ${loose.map((x) => `\`${x}\``).join(", ")} has no manifest the scan recognised (package.json, pyproject.toml, requirements.txt, pom.xml, build.gradle, go.mod...), so nothing says how to install or start it.`);
  out.push("", "**Start order:** the data stores first, then the units that hold APIs, then the units with screens.");
  const roles = rolesInCode(g);
  out.push("", roles.length ? `**Test users:** the code checks the roles ${roles.map((r) => `\`${r}\``).join(", ")}. How a test user gets each role is not in the code read: write it here when you know.` : "**Test users:** the code names no role.");
  return out.join("\n");
}
const RANK: Record<string, number> = { database: 0, api: 1, worker: 2, fullstack: 3, function: 3, app: 4, web: 5, mobile: 5, desktop: 5, cli: 6, library: 7 };
const rank = (s: KbNode) => RANK[String(s.fm.attrs.role ?? "app")] ?? 4;

// ------------------------------------------------------------------------------------------------ D10

const TEST_SOURCES = new Set(["playwright", "cypress"]);

function tests(ctx: GroundCtx, view: Ground, empty: string): string {
  const g = ctx.g;
  const out: string[] = [];
  const feats = g.select("Feature").filter(live);
  if (feats.length) {
    out.push("**Coverage by feature:**", "", "| Feature | Tests | Recordings |", "|---|---|---|");
    for (const f of feats) {
      const runs = featureRuns(g, f.fm.id, featureParts(g, f).screens);
      const t = runs.filter((r) => TEST_SOURCES.has(String(r.fm.attrs.source)) || r.fm.attrs.mode === "test").length;
      out.push(`| ${ctx.link(f)} | ${t || "none"} | ${runs.length - t || "none"} |`);
    }
    out.push("");
  }
  const apis = g.select("Endpoint").filter(live);
  if (apis.length && view === "developer") {
    out.push("**Scenarios from the code**, one row per API: what to try, and what the code says should happen.", "", "| API | Allowed | Refused | Must be sent |", "|---|---|---|---|");
    for (const e of apis) {
      const roles = rolesOf(e, g);
      const need = (Array.isArray(e.fm.attrs.validation) ? (e.fm.attrs.validation as { field?: string; rule?: string }[]) : []).map((v) => `\`${v.field}\`${v.rule ? ` (${v.rule})` : ""}`);
      out.push(`| \`${esc(e.fm.title)}\` | ${roles.length ? roles.join(", ") : authOf(e).length ? "signed in" : "anyone (no check found)"} | ${roles.length ? "any other role" : authOf(e).length ? "not signed in" : "— (no check found)"} | ${need.join(", ") || "nothing checked"} |`);
    }
    out.push("");
  }
  const acts = g.select("Interaction").filter(live).map((a) => actionOf(a, g)).filter((a) => a.condition);
  if (acts.length && view === "developer") {
    out.push("**Screen scenarios:** each action shown on a condition, tried with the condition true and false.", "");
    for (const a of acts) out.push(`- ${esc(a.label)} (\`${a.id}\`): shown when \`${esc(a.condition!)}\``);
  }
  return out.length ? out.join("\n").trimEnd() : empty;
}

// ------------------------------------------------------------------------------------------------ B10, D9

function placement(view: Ground): string {
  const rows = [
    ["has its own main object with a list and a detail", "a new screen in the menu"],
    ["is a quick action or a summary", "a card on an existing hub screen"],
    ["needs more than about three groups of input, in order", "a stepper"],
    ["shows other views of the same object", "tabs"],
    ["asks for a short confirmation or edit", "a dialog"],
  ];
  const out = ["| If the new feature... | it gets |", "|---|---|", ...rows.map(([a, b]) => `| ${a} | ${b} |`)];
  out.push(
    "",
    view === "business"
      ? "**What a change touches:** in the studio, open Decisions and type the rule, status, screen, role or finding into the impact box. It lists the features and steps, the screens and their parts, the user guides, the rules, the findings and the tests the change touches, and what people signed that they need to check again."
      : "**What a change touches:** `kbx impact <file, function, API, route or table>` lists the same rows as the business view (add `--developer` for ids and code lines). `kbx impact <target> --pr` prints the block for the pull-request description: the step ids and findings the change touches, the same list the business analyst receives.",
  );
  return out.join("\n");
}

// ------------------------------------------------------------------------------------------------ B6 where people do it

function where(ctx: GroundCtx, view: Ground, empty: string): string {
  if (!ctx.within) throw new Error("where needs within: this (a feature or capability)");
  const out: string[] = [];
  for (const m of models(ctx)) {
    if (m.leadsTo) continue;
    for (const r of flat(m.regions))
      for (const a of r.actions)
        if (a.feature?.id === ctx.within || a.capability?.id === ctx.within)
          out.push(`| ${esc(m.name)} › ${esc(r.name)} › ${esc(a.label)} | ${a.kind} | ${a.condition ? (view === "developer" ? `\`${esc(a.condition)}\`` : "on a condition") : "always"} | ${view === "developer" ? `\`${a.id}\`` : a.seen ? "seen in use" : "from the code"} |`);
  }
  if (!out.length) return empty;
  return [`| Screen › part › action | Kind | Shown | ${view === "developer" ? "Reference" : "Evidence"} |`, "|---|---|---|---|", ...out].join("\n");
}
