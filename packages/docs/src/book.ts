/**
 * The book: one narrative for the whole application (a few pages, Amazon style: the story, with the data in the
 * appendix) and one page per capability with the same seven parts (overview, workflows, requirements, design,
 * proof, health, gaps). The numbers in it are never a model's: they come from the KB, the reports
 * (kb/_reports: speed, technical debt; security as counts only) and what kbx understand checked against the code.
 */
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { KbNode } from "@kbx/spec";
import { escapeMd, type Graph } from "./query.js";
import { businessLens, type Coverage, type LensFeature } from "./lens.js";
import { buildReport, isRun } from "./workflow.js";
import { PROCESS_DIR, type ProcessData, type ProcessEdits } from "./process.js";
import { SCREEN_DIR, type ScreenData, type ScreenEdits } from "./screen.js";
import { FINDINGS_DECISIONS, FINDINGS_DIR, type Decisions as FindingDecisions } from "./findings.js";
import { SIGNOFF_DIR, SIGNOFF_FILE, type Signoffs } from "./signoff.js";

export const LEVELS = ["critical", "high", "medium", "low"] as const;
export type Level = (typeof LEVELS)[number];

interface Finding {
  id: string;
  level: Level;
  title: string;
  fix?: string;
  status?: string;
  seen?: boolean;
}
export interface SlaFindingLike extends Finding {
  workflows?: { id?: string }[];
  endpoint?: string;
  page?: string;
}
export interface DebtFindingLike extends Finding {
  where?: string[];
  kb?: string[];
}
export interface ClaimLike {
  text: string;
  kind: string;
  at: string;
}
export interface UnderstandingLike {
  generatedAt?: string;
  capabilities: { id: string; title: string; workflows: string[] }[];
  workflows: Record<string, { id: string; title: string; claims: ClaimLike[]; dropped?: unknown[] }>;
}

/** What the book reads besides the KB pages. Every part is optional: a report not run yet is said so. */
export interface BookData {
  sla?: { generatedAt?: string; findings: SlaFindingLike[] };
  debt?: { generatedAt?: string; findings: DebtFindingLike[] };
  /** Counts only: where the signs of risk are stays on the machine that ran kbx security. */
  security?: { generatedAt?: string; counts: Partial<Record<Level, number>> };
  understanding?: UnderstandingLike;
  /** People's edits to the process diagrams and the names a model gave their boxes (kb/_process). */
  process?: ProcessData;
  screens?: ScreenData;
  /** People's decisions on findings and answers to questions (kb/_findings/decisions.json). */
  findings?: FindingDecisions;
  /** People's sign-offs per layer (kb/_signoffs/signoffs.json). */
  signoffs?: Signoffs;
}

async function json<T>(file: string): Promise<T | undefined> {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export async function loadBookData(kbRoot: string): Promise<BookData> {
  const r = path.join(kbRoot, "_reports");
  const [sla, debt, security, understanding, process, screens, findings, signoffs] = await Promise.all([
    json<BookData["sla"]>(path.join(r, "sla.json")),
    json<BookData["debt"]>(path.join(r, "debt.json")),
    json<BookData["security"]>(path.join(r, "security-summary.json")),
    json<UnderstandingLike>(path.join(kbRoot, "_understand", "understanding.json")),
    readProcessData(kbRoot),
    readScreenData(kbRoot),
    json<FindingDecisions>(path.join(kbRoot, FINDINGS_DIR, FINDINGS_DECISIONS)),
    json<Signoffs>(path.join(kbRoot, SIGNOFF_DIR, SIGNOFF_FILE)),
  ]);
  return {
    sla: Array.isArray(sla?.findings) ? sla : undefined,
    debt: Array.isArray(debt?.findings) ? debt : undefined,
    security: security?.counts ? { generatedAt: security.generatedAt, counts: security.counts } : undefined,
    understanding: understanding?.workflows ? understanding : undefined,
    process,
    screens,
    findings: findings && typeof findings === "object" ? findings : {},
    signoffs: signoffs && typeof signoffs === "object" ? signoffs : {},
  };
}

/** kb/_process: one file of edits per feature (FEAT-x.json) and the model's names (names.json). */
/** Screen names a model gave and people's changes (kb/_screens/). */
export async function readScreenData(kbRoot: string): Promise<ScreenData> {
  const dir = path.join(kbRoot, SCREEN_DIR);
  const out: ScreenData = { edits: {}, names: {} };
  if (!existsSync(dir)) return out;
  for (const f of await readdir(dir)) {
    if (!f.endsWith(".json")) continue;
    const j = await json<unknown>(path.join(dir, f));
    if (!j || typeof j !== "object") continue;
    if (f === "names.json") out.names = j as ScreenData["names"];
    else out.edits[f.replace(/\.json$/, "")] = j as ScreenEdits;
  }
  return out;
}

export async function readProcessData(kbRoot: string): Promise<ProcessData> {
  const dir = path.join(kbRoot, PROCESS_DIR);
  const out: ProcessData = { edits: {}, names: {} };
  if (!existsSync(dir)) return out;
  for (const f of await readdir(dir)) {
    if (!f.endsWith(".json")) continue;
    const j = await json<unknown>(path.join(dir, f));
    if (!j || typeof j !== "object") continue;
    if (f === "names.json") out.names = j as ProcessData["names"];
    else out.edits[f.replace(/\.json$/, "")] = j as ProcessEdits;
  }
  return out;
}

const open = (f: Finding) => f.seen !== false && f.status !== "fixed" && f.status !== "ignored";
const rank = (l: Level) => LEVELS.indexOf(l);
const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function levelCounts(fs: Finding[]): string {
  const parts = LEVELS.map((l) => [l, fs.filter((f) => f.level === l).length] as const).filter(([, n]) => n);
  return parts.length ? parts.map(([l, n]) => `${n} ${l}`).join(", ") : "none";
}

// ---------------------------------------------------------------------------- what belongs to a capability

export interface CapabilityScope {
  cap: KbNode;
  features: LensFeature[];
  /** Workflows people or tests took (the autopilot's walks left out). */
  workflows: KbNode[];
  walks: number;
  /** Ids of everything it holds: features, what implements them, their screens, APIs and data, its workflows. */
  ids: Set<string>;
  /** Repository files those hold. */
  files: Set<string>;
}

const scopes = new WeakMap<Graph, Map<string, CapabilityScope>>();

export function capabilityScope(g: Graph, cap: KbNode): CapabilityScope {
  const cache = scopes.get(g) ?? scopes.set(g, new Map()).get(g)!;
  const hit = cache.get(cap.fm.id);
  if (hit) return hit;
  const lens = businessLens(g.nodes).capabilities.find((c) => c.id === cap.fm.id);
  const features = lens?.features ?? [];
  const ids = new Set<string>([cap.fm.id, ...g.scope(cap.fm.id)]);
  for (const f of features) {
    ids.add(f.id);
    for (const m of g.in(f.id, "implements")) {
      ids.add(m.fm.id);
      for (const e of [...g.out(m.fm.id, "calls"), ...g.out(m.fm.id, "renders")]) ids.add(e.fm.id);
    }
  }
  for (const id of [...ids]) {
    const n = g.byId.get(id);
    if (n?.fm.type === "Endpoint") for (const e of [...g.out(id, "reads"), ...g.out(id, "writes")]) ids.add(e.fm.id);
  }
  const flowIds = new Set(features.flatMap((f) => f.flows.filter((x) => x.kind !== "autopilot").map((x) => x.id)));
  const walks = new Set(features.flatMap((f) => f.flows.filter((x) => x.kind === "autopilot").map((x) => x.id))).size;
  const workflows = [...flowIds].map((id) => g.byId.get(id)).filter((n): n is KbNode => !!n && live(n)).sort((a, b) => a.fm.title.localeCompare(b.fm.title));
  for (const w of workflows) ids.add(w.fm.id);
  const files = new Set<string>();
  for (const id of ids) for (const ref of g.byId.get(id)?.fm.evidence.code ?? []) files.add(ref.replace(/#.*$/, ""));
  const s = { cap, features, workflows, walks, ids, files };
  cache.set(cap.fm.id, s);
  return s;
}

/** Above this many workflows a capability is long to read: kbx group proposes a split. */
const SPLIT_ABOVE = 9;
/** From this many capabilities, kbx group proposes business areas. */
const AREAS_FROM = 10;

const capabilities = (g: Graph) => g.nodes.filter((n) => n.fm.type === "Capability" && live(n)).sort((a, b) => a.fm.title.localeCompare(b.fm.title));

function slaOf(data: BookData, s: CapabilityScope): SlaFindingLike[] {
  return (data.sla?.findings ?? []).filter((f) => open(f) && ((f.workflows ?? []).some((w) => w.id && s.ids.has(w.id)) || (f.endpoint && s.ids.has(f.endpoint)) || (f.page && s.ids.has(f.page))));
}

function debtOf(data: BookData, s: CapabilityScope): DebtFindingLike[] {
  return (data.debt?.findings ?? []).filter((f) => open(f) && ((f.kb ?? []).some((k) => s.ids.has(k)) || (f.where ?? []).some((w) => s.files.has(w.replace(/:\d+(-\d+)?$/, "")))));
}

// ---------------------------------------------------------------------------- directives

export interface BookCtx {
  g: Graph;
  link: (n: KbNode) => string;
  self?: KbNode;
  data: BookData;
  /** Links to a node's own documents (its capability page, its BRD). */
  docs?: (n: KbNode) => string;
}

/** `health: this` on a capability page: its open speed and debt findings. `health: all`: the book's paragraph. */
export function health(ctx: BookCtx, which: unknown, empty: string, business = false): string {
  const { data } = ctx;
  if (which !== "all") {
    const cap = ctx.self;
    if (!cap || cap.fm.type !== "Capability") throw new Error("health: this needs a capability page");
    const s = capabilityScope(ctx.g, cap);
    const rows = [...slaOf(data, s).map((f) => ({ f, report: "Speed" })), ...debtOf(data, s).map((f) => ({ f, report: "Technical debt" }))].sort((a, b) => rank(a.f.level) - rank(b.f.level) || a.f.title.localeCompare(b.f.title));
    if (!data.sla && !data.debt) return empty;
    const missing = [!data.sla && "speed (kbx sla)", !data.debt && "technical debt (kbx debt)"].filter(Boolean);
    const note = missing.length ? `\n\n_No ${missing.join(" or ")} report yet._` : "";
    if (!rows.length) return (data.sla || data.debt ? "_No open speed or technical debt finding concerns this capability._" : empty) + note;
    const head = "| Level | Report | Finding | Suggested fix |\n|---|---|---|---|";
    return `${head}\n${rows.map(({ f, report }) => `| ${f.level} | ${report} | ${escapeMd(f.title)} (\`${f.id}\`) | ${escapeMd(f.fix ?? "")} |`).join("\n")}${note}`;
  }
  const out: string[] = [];
  const sla = (data.sla?.findings ?? []).filter(open);
  const debt = (data.debt?.findings ?? []).filter(open);
  if (business) return healthWords(data, sla, debt);
  out.push(data.sla ? `**Speed.** The speed report (\`kbx sla\`, from the recordings) has ${plural(sla.length, "open finding")}${sla.length ? `: ${levelCounts(sla)}` : ""}.` : "**Speed.** No speed report yet: record the main workflows (`kbx watch`), then run `kbx sla`.");
  out.push(data.debt ? `**Technical debt.** The technical debt report (\`kbx debt\`, from the code) has ${plural(debt.length, "open finding")}${debt.length ? `: ${levelCounts(debt)}` : ""}.` : "**Technical debt.** No technical debt report yet: run `kbx debt`.");
  if (data.security) {
    const c = data.security.counts;
    const n = LEVELS.reduce((k, l) => k + (c[l] ?? 0), 0);
    const parts = LEVELS.filter((l) => c[l]).map((l) => `${c[l]} ${l}`);
    out.push(`**Security.** The security report (\`kbx security\`) lists ${plural(n, "sign of risk", "signs of risk")}${parts.length ? ` (${parts.join(", ")})` : ""}. Where they are is kept on the machine that ran it, not in this book.`);
  } else out.push("**Security.** No security report yet: run `kbx security` (it stays on the machine that runs it; the book shows its counts only).");
  return out.join("\n\n");
}

/** The book's health paragraph for a business reader: the same counts, no command. */
function healthWords(data: BookData, sla: Finding[], debt: Finding[]): string {
  const out: string[] = [];
  out.push(data.sla ? `**Speed.** The speed report, from the recordings, has ${plural(sla.length, "open finding")}${sla.length ? `: ${levelCounts(sla)}` : ""}.` : "**Speed.** Not known yet: no speed report (it needs recordings of the main workflows; a developer makes it).");
  out.push(data.debt ? `**Technical debt.** The technical debt report, from the code, has ${plural(debt.length, "open finding")}${debt.length ? `: ${levelCounts(debt)}` : ""}.` : "**Technical debt.** Not known yet: no technical debt report (a developer makes it from the code).");
  if (data.security) {
    const c = data.security.counts;
    const n = LEVELS.reduce((k, l) => k + (c[l] ?? 0), 0);
    const parts = LEVELS.filter((l) => c[l]).map((l) => `${c[l]} ${l}`);
    out.push(`**Security.** The security report lists ${plural(n, "sign of risk", "signs of risk")}${parts.length ? ` (${parts.join(", ")})` : ""}. Where they are stays with the developers.`);
  } else out.push("**Security.** Not known yet: no security report (a developer makes it; only its counts reach this book).");
  return out.join("\n\n");
}

const COVERAGE_LABEL: Record<Coverage, string> = { "test-passed": "tested", "test-failed": "test failing", recorded: "recorded", walked: "walked only", none: "no runs" };

/** `proof: this`: each feature and what shows it working; workflows and the claims checked against the code. `proof: all`: per capability. */
export function proof(ctx: BookCtx, which: unknown, empty: string): string {
  const u = ctx.data.understanding;
  const claimsOf = (s: CapabilityScope) => s.workflows.reduce((k, w) => k + (u?.workflows[w.fm.id]?.claims.length ?? 0), 0) + (u?.workflows[s.cap.fm.id]?.claims.length ?? 0);
  if (which === "all") {
    const caps = capabilities(ctx.g);
    if (!caps.length) return empty;
    const rows = caps.map((c) => {
      const s = capabilityScope(ctx.g, c);
      const by = (k: Coverage) => s.features.filter((f) => f.coverage === k).length;
      return `| ${ctx.link(c)} | ${s.features.length} | ${by("test-passed")} | ${by("test-failed")} | ${by("recorded")} | ${by("walked") + by("none")} | ${s.workflows.length} | ${u ? claimsOf(s) : "-"} |`;
    });
    return `| Capability | Features | Tested | Test failing | Recorded | Walked only or no runs | Workflows | Claims checked in the code |\n|---|---|---|---|---|---|---|---|\n${rows.join("\n")}`;
  }
  const cap = ctx.self;
  if (!cap || cap.fm.type !== "Capability") throw new Error("proof: this needs a capability page");
  const s = capabilityScope(ctx.g, cap);
  if (!s.features.length) return empty;
  const rows = s.features.map((f) => {
    const n = ctx.g.byId.get(f.id)!;
    const tests = f.tests.passed + f.tests.failed ? `${f.tests.passed} passed, ${f.tests.failed} failed` : "";
    return `| ${ctx.link(n)} | ${COVERAGE_LABEL[f.coverage]} | ${tests} | ${f.flows.filter((x) => x.kind !== "autopilot").length} | ${n.fm.status} |`;
  });
  const review = [...s.ids].map((id) => ctx.g.byId.get(id)).filter((n) => n && (n.fm.status === "needs-review" || n.fm.status === "changed")).length;
  const notes = [
    u ? `${plural(claimsOf(s), "claim")} about this capability checked against the code (\`kbx understand\`).` : "Not read against the code yet (`kbx understand`).",
    review ? `${plural(review, "page")} of this capability wait for review (\`kbx review\`).` : "",
    s.walks ? `The autopilot walked ${plural(s.walks, "screen group")} of it.` : "",
  ].filter(Boolean);
  return `| Feature | Shown by | Tests | Workflows | Status |\n|---|---|---|---|---|\n${rows.join("\n")}\n\n${notes.join(" ")}`;
}

/** The business steps of a run, in one line: "1. Sign in · 2. Upload document". */
export function stepLine(g: Graph, flow: KbNode, max = 8): string {
  if (!isRun(flow)) return "";
  const parts = buildReport(flow, g.byId).parts;
  if (!parts.length) return "";
  const shown = parts.slice(0, max).map((p, i) => `${i + 1}. ${escapeMd(p.title)}${p.failed ? " (did not work)" : ""}`);
  return shown.join(" · ") + (parts.length > max ? ` · and ${parts.length - max} more` : "");
}

/** `workflows: this`: the workflows people or tests took through the capability, with what kind of run each is and its business steps. */
export function workflows(ctx: BookCtx, empty: string): string {
  const cap = ctx.self;
  if (!cap || cap.fm.type !== "Capability") throw new Error("workflows: this needs a capability page");
  const s = capabilityScope(ctx.g, cap);
  const kind = new Map(s.features.flatMap((f) => f.flows.map((x) => [x.id, x] as const)));
  const label = { test: "test run", session: "recording", autopilot: "walk", other: "test or trace" } as const;
  if (!s.workflows.length) return empty;
  return s.workflows
    .map((w) => {
      const k = kind.get(w.fm.id);
      const outcome = k?.outcome ? `, ${k.outcome}` : "";
      const steps = stepLine(ctx.g, w);
      return `- ${ctx.link(w)} _(${label[k?.kind ?? "other"]}${outcome})_${steps ? `\n  Steps: ${steps}` : ""}`;
    })
    .join("\n");
}

/** `understood: this`: what kbx understand checked in the code, per workflow of the capability. */
export function understood(ctx: BookCtx, empty: string): string {
  const cap = ctx.self;
  const u = ctx.data.understanding;
  if (!cap || !u) return empty;
  const ids = u.capabilities.find((c) => c.id === cap.fm.id)?.workflows ?? [];
  const parts = ids
    .map((id) => u.workflows[id])
    .filter((w): w is NonNullable<typeof w> => !!w && w.claims.length > 0)
    .map((w) => {
      const n = ctx.g.byId.get(w.id);
      const title = n && n.fm.type !== "Capability" ? ctx.link(n) : escapeMd(w.title);
      return `**${title}**\n\n${w.claims.map((c) => `- ${escapeMd(c.text)} (\`${c.at}\`)`).join("\n")}`;
    });
  return parts.length ? parts.join("\n\n") : empty;
}

/** `capmap: true`: Appendix A. Each capability, its workflows, and the screens, APIs and rules behind them. */
export function capmap(ctx: BookCtx, empty: string): string {
  const caps = capabilities(ctx.g);
  if (!caps.length) return empty;
  // with business areas: a heading per area, its capabilities under it
  const areaOf = (c: KbNode) => ctx.g.out(c.fm.id, "part_of").find((a) => a.fm.type === "Area" && live(a));
  const areas = [...new Map(caps.map(areaOf).filter((a): a is KbNode => !!a).map((a) => [a.fm.id, a])).values()].sort((a, b) => a.fm.title.localeCompare(b.fm.title));
  if (areas.length) {
    const groups: [string, KbNode[]][] = [...areas.map((a) => [`Area: ${ctx.link(a)}`, caps.filter((c) => areaOf(c)?.fm.id === a.fm.id)] as [string, KbNode[]]), ["In no area yet", caps.filter((c) => !areaOf(c))]];
    return groups
      .filter(([, cs]) => cs.length)
      .map(([title, cs]) => `**${title}** (${plural(cs.length, "capability", "capabilities")})\n\n${capEntries(ctx, cs)}`)
      .join("\n\n");
  }
  return capEntries(ctx, caps);
}

function capEntries(ctx: BookCtx, caps: KbNode[]): string {
  const u = ctx.data.understanding;
  const names = (ns: KbNode[], max = 8) => {
    const uniq = [...new Map(ns.map((n) => [n.fm.id, n])).values()].sort((a, b) => a.fm.title.localeCompare(b.fm.title));
    return uniq.slice(0, max).map(ctx.link).join(", ") + (uniq.length > max ? `, and ${uniq.length - max} more` : "");
  };
  return caps
    .map((c) => {
      const s = capabilityScope(ctx.g, c);
      const pages = [...s.ids].map((id) => ctx.g.byId.get(id)!).filter((n) => n?.fm.type === "Page");
      const apis = [...s.ids].map((id) => ctx.g.byId.get(id)!).filter((n) => n?.fm.type === "Endpoint");
      const rules = [...s.ids].map((id) => ctx.g.byId.get(id)!).filter((n) => n?.fm.type === "BusinessRule");
      const lines = [`### ${escapeMd(c.fm.title)}`, ""];
      lines.push(`- **Workflows:** ${s.workflows.length ? names(s.workflows, 12) : "_none recorded or tested yet_"}`);
      if (pages.length) lines.push(`- **Screens:** ${names(pages)}`);
      if (apis.length) lines.push(`- **APIs:** ${names(apis)}`);
      if (rules.length) lines.push(`- **Rules:** ${names(rules)}`);
      const checked = [...s.workflows.map((w) => w.fm.id), c.fm.id].flatMap((id) => u?.workflows[id]?.claims ?? []).filter((x) => x.kind === "rule" || x.kind === "permission");
      const seen = new Set<string>();
      const top = checked.filter((x) => !seen.has(x.text) && seen.add(x.text)).slice(0, 5);
      if (top.length) lines.push(`- **Rules found in the code:**`, ...top.map((x) => `  - ${escapeMd(x.text)} (\`${x.at}\`)`));
      const docs = ctx.docs?.(c);
      if (docs) lines.push(`- **Documents:** ${docs}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

/** `gaps: this` or `gaps: all`: what is not known or not shown yet. */
export function gaps(ctx: BookCtx, which: unknown, empty: string): string {
  const u = ctx.data.understanding;
  const one = (c: KbNode) => {
    const s = capabilityScope(ctx.g, c);
    const noRuns = s.features.filter((f) => f.coverage === "none" || f.coverage === "walked");
    const unread = s.workflows.filter((w) => !u?.workflows[w.fm.id]?.claims.length);
    const ask = (key: string) => [...new Set([...s.ids].flatMap((id) => strings(ctx.g.byId.get(id)?.fm.attrs[key])))];
    return { s, noRuns, unread, questions: ask("openQuestions"), tbd: ask("docQuestions") };
  };
  if (which === "questions") return questionList(ctx, empty);
  if (which === "all") {
    const caps = capabilities(ctx.g);
    if (!caps.length) return empty;
    const rows = caps.map((c) => {
      const x = one(c);
      return `| ${ctx.link(c)} | ${c.fm.status} | ${x.noRuns.length} | ${u ? x.unread.length : "-"} | ${x.questions.length} | ${x.tbd.length} |`;
    });
    return `| Capability | Status | Features with no recording or test | Workflows not read in the code | Open questions | Document sections with nothing to write from |\n|---|---|---|---|---|---|\n${rows.join("\n")}`;
  }
  const cap = ctx.self;
  if (!cap || cap.fm.type !== "Capability") throw new Error("gaps: this needs a capability page");
  const x = one(cap);
  const out: string[] = [];
  if (cap.fm.status !== "approved" && cap.fm.status !== "verified") out.push(`- The capability is ${cap.fm.status}: approve it or correct it (\`kbx review\`).`);
  if (x.noRuns.length) out.push(`- No recording or test shows ${x.noRuns.map((f) => ctx.link(ctx.g.byId.get(f.id)!)).join(", ")} (\`kbx watch\`, or \`kbx journeys generate\`).`);
  if (!x.s.workflows.length) out.push("- No workflow of it was recorded or tested yet (`kbx watch \"<workflow>\"`).");
  if (u && x.unread.length) out.push(`- Not read in the code yet: ${x.unread.map(ctx.link).join(", ")} (\`kbx understand\`).`);
  for (const q of x.questions) out.push(`- ${escapeMd(q)}`);
  if (x.tbd.length) out.push(`- ${plural(x.tbd.length, "section")} of its documents ${x.tbd.length === 1 ? "has" : "have"} nothing to be written from yet: ${x.tbd.map((q) => escapeMd(q.split(":")[0]!.replace(/\s*\(.*\)$/, ""))).join(", ")} (\`kbx ask\`, or add a document).`);
  return out.length ? out.join("\n") : empty;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((q): q is string => typeof q === "string" && !!q.trim()).map((q) => q.trim()) : []);

/** Appendix D: every open question in full; the sections no source covers, one line per page. */
function questionList(ctx: BookCtx, empty: string): string {
  const pages = ctx.g.nodes.filter(live);
  const qs = pages.flatMap((n) => strings(n.fm.attrs.openQuestions).map((q) => ({ q, n })));
  const out: string[] = [];
  if (qs.length) out.push("**Open questions**", "", ...qs.map(({ q, n }) => `- ${escapeMd(q)} _(${ctx.link(n)})_`));
  const tbd = pages.map((n) => ({ n, s: strings(n.fm.attrs.docQuestions).map((q) => q.split(":")[0]!.replace(/\s*\(.*\)$/, "")) })).filter((x) => x.s.length);
  if (tbd.length) out.push(...(out.length ? [""] : []), "**Document sections with nothing to write from yet** (answer `kbx ask`, or add a document with `kbx ask <files>`)", "", ...tbd.map(({ n, s }) => `- ${ctx.link(n)}: ${s.map(escapeMd).join(", ")}`));
  return out.length ? out.join("\n") : empty;
}

/** `nextsteps: true`: the book's last section, from the data, not from a model. */
export function nextSteps(ctx: BookCtx, empty: string): string {
  const { data } = ctx;
  const out: string[] = [];
  const top = [...(data.sla?.findings ?? []).filter(open).map((f) => ({ f, r: "speed" })), ...(data.debt?.findings ?? []).filter(open).map((f) => ({ f, r: "technical debt" }))]
    .filter(({ f }) => f.level === "critical" || f.level === "high")
    .sort((a, b) => rank(a.f.level) - rank(b.f.level))
    .slice(0, 5);
  for (const { f, r } of top) out.push(`- **Fix (${f.level}, ${r}):** ${escapeMd(f.title)}.${f.fix ? ` ${escapeMd(f.fix)}` : ""}`);
  const sec = data.security?.counts;
  if (sec && (sec.critical ?? 0) + (sec.high ?? 0) > 0) out.push(`- **Look at the security report:** ${[sec.critical ? `${sec.critical} critical` : "", sec.high ? `${sec.high} high` : ""].filter(Boolean).join(" and ")} signs of risk, on the machine that ran \`kbx security\`.`);
  const caps = capabilities(ctx.g);
  // what has not been done at all comes first: "nothing open" is said only when there is something to judge
  const features = ctx.g.nodes.filter((n) => n.fm.type === "Feature" && n.fm.status !== "deprecated");
  if (!features.length) out.push("- **Group the code into features** (`kbx group --only features`): no feature yet, so nothing below can be judged.");
  else if (!caps.length) out.push(`- **Group the ${plural(features.length, "feature")} into capabilities** (\`kbx group --only capabilities\`): no capability yet, so the journeys, processes and health per capability are empty.`);
  const notRun = [!data.sla && "speed (`kbx sla`, after recordings)", !data.debt && "technical debt (`kbx debt`)", !data.security && "security (`kbx security`)"].filter(Boolean);
  if (notRun.length) out.push(`- **Not checked yet:** ${notRun.join(", ")}.`);
  const waiting = caps.filter((c) => c.fm.status !== "approved" && c.fm.status !== "verified");
  if (waiting.length) out.push(`- **Approve or correct** ${waiting.map(ctx.link).join(", ")} (\`kbx review\`).`);
  const unproven = caps.filter((c) => !capabilityScope(ctx.g, c).workflows.length);
  if (unproven.length) out.push(`- **Record a workflow** of ${unproven.map(ctx.link).join(", ")}: no recording or test shows ${unproven.length === 1 ? "it" : "them"} yet.`);
  const big = caps.filter((c) => capabilityScope(ctx.g, c).workflows.length > SPLIT_ABOVE);
  if (big.length) out.push(`- **Consider splitting** ${big.map((c) => `${ctx.link(c)} (${capabilityScope(ctx.g, c).workflows.length} workflows)`).join(", ")}: more than ${SPLIT_ABOVE} workflows make one page long to read (\`kbx group\` proposes a split for one not yet approved).`);
  if (caps.length >= AREAS_FROM && !caps.some((c) => ctx.g.out(c.fm.id, "part_of").some((a) => a.fm.type === "Area"))) out.push(`- **Group the ${caps.length} capabilities into business areas** (\`kbx group\` proposes them from ${AREAS_FROM} capabilities on).`);
  const areasWaiting = ctx.g.nodes.filter((n) => n.fm.type === "Area" && n.fm.status === "proposed");
  if (areasWaiting.length) out.push(`- **Approve or correct the business areas** ${areasWaiting.map(ctx.link).join(", ")} (\`kbx review\`).`);
  const qs = ctx.g.nodes.reduce((k, n) => k + (Array.isArray(n.fm.attrs.openQuestions) ? n.fm.attrs.openQuestions.length : 0), 0);
  if (qs) out.push(`- **Answer ${plural(qs, "open question")}** (\`kbx ask\`).`);
  return out.length ? out.join("\n") : empty;
}
