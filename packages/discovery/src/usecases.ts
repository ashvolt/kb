import { createHash } from "node:crypto";
import { SUMMARY_PLACEHOLDER, appendAutoBlock, getAutoBlock, hasAutoBlock, setAutoBlock, type KbNode, type KbStore } from "@kbx/spec";
import { concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { normalizeRoutePath } from "./static/facts.js";
import type { Draft } from "./static/derive.js";
import { componentSpecLines } from "./static/render.js";
import { glossaryNote, glossaryOf, readStyle, styleNote, withVoice } from "./voice.js";

/**
 * Generator steps for documents: a use case per feature (actor, preconditions, main flow,
 * alternative flows, outcome) and a "what the system does" overview on the product page.
 * Both are built only from what the KB already holds (linked screens, APIs, rules, summaries) and
 * pass deterministic checks before they are written. Each block records a hash of its inputs and of
 * its own text: unchanged inputs are not rewritten, and a block a person edited is never overwritten.
 */

export const USECASE_BLOCK = "usecase";
export const OVERVIEW_BLOCK = "overview";

const USECASE_SYSTEM = `You write use cases for a software specification read by business analysts and testers.
You get one feature of an application and the screens, APIs, rules and data linked to it. Describe how a person uses the feature.
Answer with JSON only, exactly this shape:
{"actor": "...", "goal": "...", "preconditions": ["..."], "trigger": "...", "steps": ["..."], "alternatives": ["..."], "outcome": "..."}
Rules:
- actor: one of the roles listed, or "User" when no role fits. Never invent a role.
- steps: 2 to 8 short sentences, in order, in the user's words; name the screens and the actions the facts show.
- alternatives: error or alternative paths the facts show (status codes, validation, access checks); an empty list if none are shown.
- preconditions: only what the facts show (for example an access check); an empty list if none.
- Use only the facts given. Mention an API path only if it is listed. No guessing words (likely, probably, typically).
- Never invent buttons, menus, sections or screen names. Name a screen only as listed. When no screen is listed, describe the steps as requests to the listed APIs.
- Mention a status code only if it is listed for an API.`;

const OVERVIEW_SYSTEM = `You write the system overview of a specification read by managers and business owners.
You get the functional areas, features and data of an application, as found in its code.
Write 3 to 6 plain sentences: what the system lets people do, its main areas, and the main data it keeps.
Rules: prose only, no headings, lists, code or JSON. Use only the facts given; do not describe a vision, market or users the facts do not show. No guessing words (likely, probably, typically). Start directly with the overview.`;

const GUESS = /\b(likely|probably|presumably|possibly|perhaps|typically|it seems|appears to be)\b/i;
const REFUSAL = /\b(as an ai|i cannot|i can't|i'm sorry|i am unable|language model)\b/i;
const GENERIC_ACTORS = ["User", "Visitor", "System"];
const MAX_INPUT = 12_000;

export interface UseCase {
  actor: string;
  goal: string;
  preconditions: string[];
  trigger: string;
  steps: string[];
  alternatives: string[];
  outcome: string;
}

export interface NarrativeReport {
  written: string[];
  current: string[];
  kept: { id: string; why: string }[];
  failed: { id: string; error: string }[];
}

type Llm = Pick<LlmProvider, "complete">;

export async function writeUseCases(o: { store: KbStore; llm: Llm; force?: boolean; only?: string[]; onProgress?: (id: string, i: number, total: number) => void }): Promise<NarrativeReport> {
  const { nodes } = await o.store.loadAll();
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const roles = nodes.filter((n) => (n.fm.type === "Role" || n.fm.type === "Persona") && n.fm.status !== "deprecated").map((n) => n.fm.title);
  const features = nodes.filter((n) => n.fm.type === "Feature" && n.fm.status !== "deprecated" && (!o.only || o.only.includes(n.fm.id)));
  const report: NarrativeReport = { written: [], current: [], kept: [], failed: [] };
  let i = 0;
  await inOrder(o.llm, features, report, async (f, report) => {
    o.onProgress?.(f.fm.id, ++i, features.length);
    const facts = useCaseFacts(f, nodes, byId);
    if (!facts.members.length) {
      report.kept.push({ id: f.fm.id, why: "no screens or APIs linked yet: nothing to describe a flow from" });
      return;
    }
    const prompt = useCasePrompt(f, facts, roles);
    facts.text = prompt;
    await step({ ...o, nodes }, report, f, USECASE_BLOCK, "Use case", USECASE_SYSTEM, prompt, 900, (raw) => {
      const uc = parseUseCase(raw);
      const problem = useCaseProblem(uc, facts, roles);
      if (problem) throw new Error(`answer not used: ${problem}`);
      return renderUseCase(uc!);
    });
  });
  return report;
}

export async function writeOverview(o: { store: KbStore; llm: Llm; force?: boolean }): Promise<NarrativeReport> {
  const { nodes } = await o.store.loadAll();
  const report: NarrativeReport = { written: [], current: [], kept: [], failed: [] };
  const product = nodes.find((n) => n.fm.type === "Product");
  if (!product) return report;
  const live = (t: string) => nodes.filter((n) => n.fm.type === t && n.fm.status !== "deprecated");
  const modules = live("Module");
  const features = live("Feature");
  if (!modules.length && !features.length) {
    report.kept.push({ id: product.fm.id, why: "no modules or features yet" });
    return report;
  }
  const line = (n: KbNode) => `- ${n.fm.title}${summaryLine(n) ? `: ${summaryLine(n)}` : ""}`;
  const prompt = [
    `Product: ${product.fm.title}`,
    `Functional areas:\n${modules.map(line).join("\n")}`,
    features.length ? `Features:\n${features.map(line).join("\n")}` : "",
    live("Entity").length ? `Data kept: ${live("Entity").map((n) => n.fm.title).join(", ")}` : "",
    live("Integration").length ? `External systems: ${live("Integration").map((n) => n.fm.title).join(", ")}` : "",
    live("Role").length ? `Roles: ${live("Role").map((n) => n.fm.title).join(", ")}` : "",
    "Write the overview now.",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_INPUT);
  await step({ ...o, nodes }, report, product, OVERVIEW_BLOCK, "What the system does", withVoice(OVERVIEW_SYSTEM, "business"), prompt, 600, (raw) => {
    const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    const problem = overviewProblem(text);
    if (problem) throw new Error(`answer not used: ${problem}`);
    return `${text}\n\n_Written by a model from the modules, features and data found in the code. The product's vision and goals are the business's to write in the Summary._`;
  });
  return report;
}

/** Shared write loop: ownership, staleness, call, check, stamp. */
/**
 * One model call per item, split across `concurrency` instances. Each item reports into its own
 * report; they are merged in item order, so the report reads the same however many ran at once.
 */
async function inOrder<T>(llm: Llm, items: T[], report: NarrativeReport, fn: (item: T, report: NarrativeReport) => Promise<void>) {
  const parts = await mapPool(items, concurrencyOf(llm), async (item) => {
    const r: NarrativeReport = { written: [], current: [], kept: [], failed: [] };
    await fn(item, r);
    return r;
  });
  for (const r of parts) {
    report.written.push(...r.written);
    report.current.push(...r.current);
    report.kept.push(...r.kept);
    report.failed.push(...r.failed);
  }
}

async function step(
  o: { store: KbStore; llm: Llm; force?: boolean; nodes?: KbNode[] },
  report: NarrativeReport,
  n: KbNode,
  block: string,
  heading: string,
  baseSystem: string,
  facts: string,
  maxTokens: number,
  accept: (raw: string) => string,
) {
  // the team's house style (kb.yaml style:), for every narrative
  const style = styleNote(await readStyle(o.store.root));
  const system = style ? `${baseSystem}\n\n${style}` : baseSystem;
  // the product's words its facts use, as the glossary defines them: the same word for the same thing on every page
  const words = o.nodes ? glossaryNote(facts, glossaryOf(o.nodes)) : "";
  const prompt = words ? `${facts}\n\n${words}` : facts;
  const prev = readStamped(n.body, block, heading);
  if (prev === "human") return void report.kept.push({ id: n.fm.id, why: `you own the ${heading.toLowerCase()} (markers removed)` });
  if (prev && prev.out !== hash(prev.text)) return void report.kept.push({ id: n.fm.id, why: "edited by hand" });
  const inputs = hash(system + "\n" + prompt);
  if (prev && prev.inputs === inputs && !o.force) return void report.current.push(n.fm.id);
  const save = async (text: string, stampInputs: string) => {
    const content = `<!-- kbx:${block} inputs=${stampInputs} out=${hash(text)} -->\n${text}`;
    const body = hasAutoBlock(n.body, block) ? setAutoBlock(n.body, block, content) : appendAutoBlock(n.body, block, heading, content);
    await o.store.write({ ...n, body });
  };
  try {
    const first = await o.llm.complete({ system, prompt, maxTokens });
    let text: string;
    try {
      text = accept(first);
    } catch (e) {
      const why = (e as Error).message;
      if (!/^answer not used/.test(why)) throw e;
      // one repair round: the model sees why its answer was refused
      const retry = `${prompt}\n\nYour previous answer was refused (${why.replace(/^answer not used: /, "")}):\n${first.slice(0, 3000)}\n\nWrite the corrected answer now. Remove anything the facts above do not contain.`;
      text = accept(await o.llm.complete({ system, prompt: retry, maxTokens }));
    }
    await save(text, inputs);
    report.written.push(n.fm.id);
  } catch (e) {
    const why = (e as Error).message;
    report.failed.push({ id: n.fm.id, error: why });
    // an earlier answer written from other inputs is out of date: do not leave it in place.
    // The note's stamp has no inputs, so the next run tries again.
    if (prev && /^answer not used/.test(why)) await save(`_No ${heading.toLowerCase()} yet: the model's last answer was refused (${why.replace(/^answer not used: /, "")}). Run \`kbx discover --enrich\` again, or write it here._`, "0");
  }
}

// ---------------------------------------------------------------------------- use case facts and checks

export interface UseCaseFacts {
  members: KbNode[];
  rules: KbNode[];
  criteria: KbNode[];
  /** Normalised API paths and routes the feature's members expose: the only ones a use case may name. */
  paths: Set<string>;
  /** Status codes the linked APIs return (401/403 too when one checks access): the only ones a use case may name. */
  codes?: Set<number>;
  /** Everything the model was shown: quoted names in the answer must come from here. */
  text?: string;
}

export function useCaseFacts(f: KbNode, nodes: KbNode[], byId: Map<string, KbNode>): UseCaseFacts {
  const members = nodes.filter((n) => n.fm.edges.implements?.includes(f.fm.id) && n.fm.status !== "deprecated");
  // pages also bring the components they render and the APIs those call
  const seen = new Set(members.map((m) => m.fm.id));
  for (const m of [...members])
    for (const rel of ["renders", "calls"] as const)
      for (const id of m.fm.edges[rel] ?? []) {
        const t = byId.get(id);
        if (t && !seen.has(id) && (t.fm.type === "Endpoint" || t.fm.type === "Page")) {
          seen.add(id);
          members.push(t);
        }
      }
  const rules = nodes.filter((n) => n.fm.type === "BusinessRule" && n.fm.status !== "deprecated" && (f.fm.edges.guarded_by?.includes(n.fm.id) || n.fm.edges.part_of?.includes(f.fm.id)));
  const criteria = nodes.filter((n) => n.fm.type === "AcceptanceCriteria" && n.fm.edges.verifies?.includes(f.fm.id));
  const paths = new Set<string>();
  for (const m of members) for (const k of ["path", "rawPath", "route", "rawRoute"]) if (typeof m.fm.attrs[k] === "string") paths.add(normalizeRoutePath(m.fm.attrs[k] as string));
  const codes = new Set<number>();
  for (const m of members) {
    for (const c of Array.isArray(m.fm.attrs.responses) ? m.fm.attrs.responses : []) codes.add(Number(c));
    if (Array.isArray(m.fm.attrs.auth) && m.fm.attrs.auth.length) [401, 403].forEach((c) => codes.add(c));
  }
  return { members, rules, criteria, paths, codes };
}

function useCasePrompt(f: KbNode, facts: UseCaseFacts, roles: string[]): string {
  const parts = [`Feature: ${f.fm.title}`];
  const s = summaryLine(f, 3);
  if (s) parts.push(`What it is: ${s}`);
  parts.push(`Roles in this system: ${roles.length ? roles.join(", ") : "none recorded (use \"User\")"}`);
  const describe = (m: KbNode) => {
    const a = m.fm.attrs as Record<string, unknown>;
    const where = m.fm.type === "Endpoint" ? ` (${a.method} ${a.rawPath ?? a.path})` : m.fm.type === "Page" && a.route ? ` (screen at ${a.rawRoute ?? a.route})` : "";
    const lines = [`- ${m.fm.type} "${m.fm.title}"${where}${summaryLine(m, 3) ? `: ${summaryLine(m, 3)}` : ""}`];
    if (m.fm.type === "Endpoint") {
      const r = (a.request ?? {}) as Record<string, unknown>;
      const io = [
        Array.isArray(r.query) && r.query.length ? `query ${r.query.join(", ")}` : "",
        Array.isArray(r.body) && r.body.length ? `body fields ${r.body.join(", ")}` : "",
        Array.isArray(a.responses) && a.responses.length ? `status codes ${a.responses.join(", ")}` : "",
        Array.isArray(a.auth) && a.auth.length ? `access check ${a.auth.join(", ")}` : "",
      ].filter(Boolean);
      if (io.length) lines.push(`  ${io.join("; ")}`);
      const data = [...(m.fm.edges.reads ?? []).map((x) => `reads ${x}`), ...(m.fm.edges.writes ?? []).map((x) => `writes ${x}`)];
      if (data.length) lines.push(`  ${data.join("; ")}`);
    }
    return lines.join("\n");
  };
  parts.push(`Linked screens and APIs:\n${facts.members.map(describe).join("\n")}`);
  if (facts.rules.length) parts.push(`Business rules:\n${facts.rules.map((r) => `- ${r.fm.title}${summaryLine(r) ? `: ${summaryLine(r)}` : ""}`).join("\n")}`);
  if (facts.criteria.length) parts.push(`Acceptance criteria:\n${facts.criteria.map((c) => `- ${c.fm.title}`).join("\n")}`);
  parts.push("Write the use case now, as JSON.");
  return parts.join("\n\n").slice(0, MAX_INPUT);
}

export function parseUseCase(raw: string): UseCase | undefined {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    const j = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : []);
    return { actor: str(j.actor), goal: str(j.goal), preconditions: list(j.preconditions), trigger: str(j.trigger), steps: list(j.steps), alternatives: list(j.alternatives), outcome: str(j.outcome) };
  } catch {
    return undefined;
  }
}

/** Deterministic checks: shape, no guesses, the actor is a known role, only linked paths, tied to the feature. */
export function useCaseProblem(uc: UseCase | undefined, facts: UseCaseFacts, roles: string[]): string | undefined {
  if (!uc) return "not the requested JSON";
  if (uc.steps.length < 2) return "fewer than 2 steps";
  if (uc.steps.length > 12) return "more than 12 steps";
  const all = [uc.actor, uc.goal, uc.trigger, uc.outcome, ...uc.preconditions, ...uc.steps, ...uc.alternatives];
  if (all.some((s) => s.length > 400)) return "a field longer than 400 characters";
  const text = all.join("\n");
  if (REFUSAL.test(text)) return "a refusal or a note about the model";
  const guess = text.match(GUESS);
  if (guess) return `guesses ("${guess[0]}") instead of stating what the facts show`;
  const allowed = [...roles, ...GENERIC_ACTORS].map((r) => r.toLowerCase());
  if (uc.actor && !allowed.includes(uc.actor.toLowerCase())) uc.actor = "User"; // an invented role is dropped, not kept
  if (!uc.actor) uc.actor = "User";
  for (const m of text.matchAll(/(?:^|[\s`"'(])(\/[A-Za-z0-9_\-/:{}[\].]+)/g)) {
    const p = normalizeRoutePath(m[1]!.replace(/[.)]+$/, ""));
    if (p.length > 1 && !facts.paths.has(p)) return `names ${m[1]}, which is not linked to this feature`;
  }
  if (facts.codes) {
    for (const m of text.matchAll(/\b([1-5]\d\d)\b/g)) {
      const code = Number(m[1]);
      // "/404" is a page here, not a status code
      if (code >= 200 && !facts.codes.has(code) && !facts.text?.includes(`/${code}`)) return `names status code ${code}, which no linked API returns`;
    }
  }
  if (facts.text) {
    // quoted names ('Export to CSV' button, "Orders" section) must be names the facts contain
    const known = facts.text.toLowerCase();
    for (const m of text.matchAll(/['"‘“]([^'"’”\n]{3,60})['"’”]/g)) {
      // a comma or full stop inside the quotes is the sentence's, not the name's ("Name," for the Name field)
    const q = m[1]!.trim().replace(/[,.;:!?]+$/, "");
      if (/[a-z]/i.test(q) && !known.includes(q.toLowerCase())) return `names "${q}", which is not in the facts (invented screen element?)`;
    }
  }
  // at least one step must touch what the feature is made of
  const steps = uc.steps.join(" ").toLowerCase();
  const tied = facts.members.some((n) => {
    const words = n.fm.title.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !/^(page|component|view|screen|api|get|post|put|patch|delete)$/.test(w));
    return words.some((w) => steps.includes(w)) || [...facts.paths].some((p) => p.length > 1 && steps.includes(p));
  });
  if (!tied) return "the steps do not mention any screen or API linked to the feature";
  return undefined;
}

export function renderUseCase(uc: UseCase): string {
  const lines = [`- **Actor:** ${uc.actor}`];
  if (uc.goal) lines.push(`- **Goal:** ${uc.goal}`);
  lines.push(`- **Preconditions:** ${uc.preconditions.length ? uc.preconditions.join("; ") : "none shown in the code"}`);
  if (uc.trigger) lines.push(`- **Trigger:** ${uc.trigger}`);
  lines.push("", "**Main flow**", "", ...uc.steps.map((s, i) => `${i + 1}. ${s}`));
  if (uc.alternatives.length) lines.push("", "**Alternative and error flows**", "", ...uc.alternatives.map((s) => `- ${s}`));
  if (uc.outcome) lines.push("", `**Outcome:** ${uc.outcome}`);
  lines.push("", "_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._");
  return lines.join("\n");
}

export function overviewProblem(text: string): string | undefined {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (/```|^\s*[{[<]/.test(text)) return "code or JSON instead of prose";
  if (/^\s*#|^\s*[-*•]\s|^\s*\d+\.\s/m.test(text)) return "headings or a list instead of sentences";
  if (REFUSAL.test(text)) return "a refusal or a note about the model";
  const guess = text.match(GUESS);
  if (guess) return `guesses ("${guess[0]}") instead of stating what the facts show`;
  if (words < 25) return `too short (${words} words)`;
  if (words > 260) return `too long (${words} words)`;
  return undefined;
}

// ---------------------------------------------------------------------------- component specs

export const UISPEC_BLOCK = "uispec";

const UISPEC_SYSTEM = `You describe one screen or component of an application for a specification read by business analysts and testers.
You get what the code shows about it: the actions a person can take there, the checks its forms make with the messages they show, the APIs each action sends, and what the person sees after.
Write 2 to 6 plain sentences: what a person can do here, what is checked before anything is sent, and what they see on success and on failure.
Rules:
- Prose only: no headings, lists, tables, code or JSON.
- Use only the facts given. Name a button, field, message or screen only as it is written in the facts, in quotes when you quote it.
- Mention an API path or status code only if it is listed. Do not name handler functions or code identifiers.
- When the facts show no message for a failure, say so plainly; never invent one.
- No guessing words (likely, probably, typically). Start directly with the description.`;

/** What the writer and the critic see for a component: its actions, checks and reactions, built from the KB. */
export function componentSpecFacts(n: KbNode, nodes: KbNode[]): string | undefined {
  const drafts = new Map<string, Draft>(nodes.map((x) => [x.fm.id, { id: x.fm.id, type: x.fm.type, title: x.fm.title, attrs: x.fm.attrs as Record<string, unknown>, edges: x.fm.edges, code: [], tags: [] }]));
  const self = drafts.get(n.fm.id);
  if (!self) return undefined;
  const lines = componentSpecLines(self, drafts, (id) => {
    const t = drafts.get(id);
    const a = t?.attrs ?? {};
    return t?.type === "Endpoint" ? `${a.method} ${a.rawPath ?? a.path}` : (t?.title ?? id);
  });
  if (!lines.length) return undefined;
  // the plain-words view and the form checks; the events table names handlers, which the prose must not
  const cut = lines.indexOf("**Events**");
  const checks = lines.indexOf("**Checked in the form**");
  const body = [...lines.slice(0, cut < 0 ? lines.length : cut), ...(checks >= 0 ? lines.slice(checks) : [])];
  const a = n.fm.attrs as Record<string, unknown>;
  const head = [`${n.fm.type}: ${n.fm.title}${a.route ? ` (screen at ${a.rawRoute ?? a.route})` : ""}`];
  const s = summaryLine(n, 3);
  if (s) head.push(`What it is: ${s}`);
  return [...head, ...body].join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A prose description per component and screen with user actions, from its Interactions only. */
export async function writeComponentSpecs(o: { store: KbStore; llm: Llm; force?: boolean; only?: string[]; onProgress?: (id: string, i: number, total: number) => void }): Promise<NarrativeReport> {
  const { nodes } = await o.store.loadAll();
  const report: NarrativeReport = { written: [], current: [], kept: [], failed: [] };
  const targets = nodes
    .filter((n) => (n.fm.type === "Component" || n.fm.type === "Page") && n.fm.status !== "deprecated" && (!o.only || o.only.includes(n.fm.id)))
    .map((n) => ({ n, facts: componentSpecFacts(n, nodes) }))
    .filter((t): t is { n: KbNode; facts: string } => !!t.facts);
  let i = 0;
  await inOrder(o.llm, targets, report, async ({ n, facts }, report) => {
    o.onProgress?.(n.fm.id, ++i, targets.length);
    const prompt = `${facts.slice(0, MAX_INPUT)}\n\nWrite the description now.`;
    await step({ ...o, nodes }, report, n, UISPEC_BLOCK, "How it works", UISPEC_SYSTEM, prompt, 600, (raw) => {
      const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      const problem = componentSpecProblem(text, facts);
      if (problem) throw new Error(`answer not used: ${problem}`);
      return `${text}\n\n_Written by a model from the actions, checks and messages found in the code. The tables below are the source._`;
    });
  });
  return report;
}

/** Deterministic checks: prose, no guesses, only names, paths and status codes the facts contain. */
export function componentSpecProblem(text: string, facts: string): string | undefined {
  if (/```|^\s*[{[<]/.test(text)) return "code or JSON instead of prose";
  if (/^\s*#|^\s*[-*•]\s|^\s*\d+\.\s|^\s*\|/m.test(text)) return "headings, a list or a table instead of sentences";
  if (REFUSAL.test(text)) return "a refusal or a note about the model";
  const guess = text.match(GUESS);
  if (guess) return `guesses ("${guess[0]}") instead of stating what the facts show`;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 12) return `too short (${words} words)`;
  if (words > 220) return `too long (${words} words)`;
  const known = facts.toLowerCase();
  for (const m of text.matchAll(/['"‘“`]([^'"’”`\n]{2,80})['"’”`]/g)) {
    // a comma or full stop inside the quotes is the sentence's, not the name's ("Name," for the Name field)
    const q = m[1]!.trim().replace(/[,.;:!?]+$/, "");
    if (/[a-z]/i.test(q) && !known.includes(q.toLowerCase())) return `names "${q}", which is not in the facts (invented screen element or message?)`;
  }
  for (const m of text.matchAll(/(?:^|[\s"'(])(\/[A-Za-z0-9_\-/:{}[\].]+)/g)) {
    const p = m[1]!.replace(/[.)]+$/, "");
    if (p.length > 1 && !known.includes(p.toLowerCase())) return `names ${p}, which is not in the facts`;
  }
  for (const m of text.matchAll(/\b([2-5]\d\d)\b/g)) if (!known.includes(m[1]!)) return `names status code ${m[1]}, which the facts do not show`;
  return undefined;
}

// ---------------------------------------------------------------------------- helpers

function summaryLine(n: KbNode, sentences = 1): string {
  const s = getAutoBlock(n.body, "summary") ?? n.body.match(/^## Summary\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1] ?? "";
  const t = s.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").trim();
  if (!t || t === SUMMARY_PLACEHOLDER || /^_.*_$/.test(t)) return "";
  return (t.match(/[^.!?]+[.!?]+/g) ?? [t]).slice(0, sentences).join(" ").trim();
}

function hash(s: string) {
  return createHash("sha256").update(s).digest("hex").slice(0, 16);
}

function readStamped(body: string, block: string, heading: string): { inputs: string; out: string; text: string } | "human" | undefined {
  const raw = getAutoBlock(body, block);
  if (raw === undefined) return new RegExp(`^## ${heading}\\s*$`, "m").test(body) ? "human" : undefined;
  const m = raw.match(new RegExp(`^<!-- kbx:${block} inputs=([0-9a-f]+) out=([0-9a-f]+) -->\\n?`));
  if (!m) return { inputs: "", out: "", text: raw };
  return { inputs: m[1]!, out: m[2]!, text: raw.slice(m[0].length).trim() };
}

/** A generated block's text without its stamp, for documents. */
export function stampedText(body: string, block: string): string | undefined {
  const raw = getAutoBlock(body, block);
  return raw?.replace(/^<!-- kbx:[\w-]+ inputs=[0-9a-f]+ out=[0-9a-f]+ -->\n?/, "").trim() || undefined;
}
