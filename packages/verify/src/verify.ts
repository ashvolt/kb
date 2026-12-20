import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  EDGE_LABELS,
  LEDGER_DIR,
  SUMMARY_PLACEHOLDER,
  appendAutoBlock,
  checkKb,
  getAutoBlock,
  hasAutoBlock,
  serialize,
  setAutoBlock,
  type EdgeType,
  type KbNode,
  type KbStore,
  type NodeStatus,
} from "@kbx/spec";
import { cacheId, concurrencyOf, mapPool, type LlmProvider, type LlmRouter } from "@kbx/llm";
import { threadChecks } from "./thread.js";
import { recordingChecks } from "./recording.js";

export type Outcome = "pass" | "info" | "warn" | "fail";

export interface Check {
  check: "structure" | "code" | "corroboration" | "thread" | "probe" | "critique" | "section" | "recording";
  outcome: Outcome;
  message: string;
}

export interface NodeResult {
  id: string;
  type: string;
  title: string;
  checks: Check[];
  confidence: { before: number; after: number };
  status: { before: NodeStatus; after: NodeStatus };
}

export interface DocSection {
  nodeId: string;
  heading: string;
  /** What the section must say (the template's ask). */
  ask: string;
  /** sources | kb | code: what the facts are. */
  from: string;
  text: string;
  facts: string;
}

export interface VerifyReport {
  results: NodeResult[];
  counts: Record<Outcome, number>;
  /** Nodes whose status changed (e.g. draft -> needs-review). */
  flagged: string[];
  written: number;
  notes: string[];
}

export interface VerifyOptions {
  kb: KbStore;
  /** Repository root, to check code evidence. */
  repo: string;
  workDir: string;
  /** GET-only HTTP probes of parameter-free endpoints against a running app. */
  probe?: { baseUrl: string; timeoutMs?: number };
  /** Second-model critique of machine-written summaries (llm route "critique"). */
  critique?: boolean;
  /**
   * Which critic verdict sends a page to review. Default "unsupported": a "partly" verdict is kept on the
   * page as an advisory note, because small local critics report many true statements as unsupported.
   * "partly" also sends those pages to review (use with a strong critic).
   */
  critiqueGate?: "partly" | "unsupported";
  llm?: LlmRouter;
  /**
   * With `critique`: model-written document sections (BRD, TDD) to check, each with the facts its writer
   * was given. The critic judges whether every statement is supported and whether the text answers what
   * the section asks; a failure sends the page to review.
   */
  sections?: DocSection[];
  /** Check recorded workflows against the code-derived KB (default on). */
  recordings?: boolean;
  /** A recorded call slower than this is noted, unless an NFR linked to its endpoint says otherwise (default 1000). */
  slowMs?: number;
  /** Check each traceability link (action → API → server checks → data → table). Default true; deterministic. */
  thread?: boolean;
  /** Compute only; do not write the KB. */
  dryRun?: boolean;
  today?: string;
  progress?: (m: string) => void;
}

/** Types whose existence can be confirmed both in code and in the running app. */
const OBSERVABLE = new Set(["Page", "Endpoint", "Form"]);
const RUNTIME_PRODUCER = "discovery.runtime";
const BLOCK = "verification";
const WORD: Record<Outcome, string> = { pass: "passed", info: "note", warn: "warning", fail: "failed" };

/**
 * The discriminator. Each machine-produced claim is checked against independent evidence;
 * results become a confidence score, a "Verification" section on the page, and — when something
 * fails — a `needs-review` status that puts the page in the studio's review queue.
 * It never marks anything `verified`: that is a human decision.
 */
export async function verifyKb(o: VerifyOptions): Promise<VerifyReport> {
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const { nodes, issues } = await o.kb.loadAll();
  const notes: string[] = [];
  const runtimeRan = existsSync(o.kb.abs(`${LEDGER_DIR}/${RUNTIME_PRODUCER}.json`));
  if (!runtimeRan) notes.push("no runtime crawl yet (kbx discover --plugin runtime): pages and endpoints are only checked against code");

  const structural = new Map<string, Check[]>();
  for (const p of checkKb(nodes, issues))
    if (p.id) structural.set(p.id, [...(structural.get(p.id) ?? []), { check: "structure", outcome: p.severity === "error" ? "fail" : "warn", message: p.message }]);

  const thread = o.thread === false ? new Map<string, Check[]>() : threadChecks(nodes);
  const recorded = o.recordings === false ? new Map<string, Check[]>() : recordingChecks(nodes, { slowMs: o.slowMs });

  let critic: LlmProvider | undefined;
  if (o.critique) {
    critic = o.llm?.for("critique");
    if (!critic) throw new Error("critique needs llm.routes.critique in kbx.config.json");
    if (o.llm && safeName(o.llm, "summarize") === critic.name)
      notes.push(`critique uses the same model as summarize ("${critic.name}"): a different model makes a stronger discriminator`);
  }

  const results: NodeResult[] = [];
  const counts: Record<Outcome, number> = { pass: 0, info: 0, warn: 0, fail: 0 };
  const flagged: string[] = [];
  let written = 0;
  const fileCache = new Map<string, string[] | null>();

  // critic calls are independent: split across `concurrency` model instances before the page loop
  const critiques = new Map<string, Check[]>();
  if (critic) {
    const cdir = path.join(o.workDir, "critique");
    const gate = o.critiqueGate ?? "unsupported";
    const todo = nodes.filter((n) => n.fm.origin !== "human");
    let k = 0;
    const res = await mapPool(todo, concurrencyOf(critic), async (n) => {
      o.progress?.(`critique ${++k}/${todo.length} ${n.fm.id}`);
      const out: Check[] = [];
      const summary = getAutoBlock(n.body, "summary");
      if (summary && summary !== SUMMARY_PLACEHOLDER && !hasAutoBlock(n.body, "sources")) {
        const snippet = await codeSnippet(o.repo, n.fm.evidence.code, fileCache);
        if (snippet) out.push(await critiqueSummary(critic, n, nodes, summary, snippet, cdir, gate));
      }
      // the model-written "How it works" of a component, against the actions found in its code
      const spec = getAutoBlock(n.body, "uispec")?.replace(/^<!-- kbx:uispec inputs=[0-9a-f]+ out=[0-9a-f]+ -->\n?/, "").trim();
      if (spec && !spec.startsWith("_No ")) {
        const acts = interactionFacts(n, nodes);
        if (acts) out.push(await critiqueSummary(critic, n, nodes, spec.replace(/\n+_Written by a model[\s\S]*$/, ""), acts, cdir, gate, "description", "Actions found in the code"));
      }
      return out;
    });
    todo.forEach((n, i) => critiques.set(n.fm.id, res[i]!));
    // document sections: supported by what their writer was given, and answering what the section asks
    const secs = (o.sections ?? []).filter((x) => nodes.some((n) => n.fm.id === x.nodeId));
    let j = 0;
    const sres = await mapPool(secs, concurrencyOf(critic), async (x) => {
      o.progress?.(`critique section ${++j}/${secs.length} ${x.heading} (${x.nodeId})`);
      return critiqueSection(critic!, x, cdir, gate);
    });
    secs.forEach((x, i) => critiques.set(x.nodeId, [...(critiques.get(x.nodeId) ?? []), sres[i]!]));
  }

  for (const [i, n] of nodes.entries()) {
    o.progress?.(`verify ${i + 1}/${nodes.length} ${n.fm.id}`);
    const checks: Check[] = [...(structural.get(n.fm.id) ?? [])];
    const code = n.fm.evidence.code;
    const runtime = n.fm.evidence.runtime;

    // 1. code evidence still points at real code
    let codeOk = 0;
    for (const ref of code) {
      const r = await checkCodeRef(o.repo, ref, fileCache);
      checks.push(r);
      if (r.outcome === "pass") codeOk++;
    }

    // 2. corroboration: seen in code AND in the running app?
    if (OBSERVABLE.has(n.fm.type)) {
      if (code.length && runtime.length) checks.push({ check: "corroboration", outcome: "pass", message: "found in code and observed in the running app" });
      else if (runtime.length && n.fm.type === "Form") checks.push({ check: "corroboration", outcome: "info", message: "observed in the running app (forms are not extracted from code)" });
      else if (runtime.length) checks.push({ check: "corroboration", outcome: "warn", message: "observed in the running app but not found in the scanned code" });
      else if (runtimeRan && n.fm.type !== "Form")
        checks.push({
          check: "corroboration",
          outcome: "info",
          message: n.fm.type === "Page" ? "not reached by the crawler (needs login or parameters, or unused?)" : "not called while crawling the UI (other clients, jobs, or unused?)",
        });
    }

    // 3. thread: each link from the screen to the table holds
    checks.push(...(thread.get(n.fm.id) ?? []));
    // 3b. recordings: what recorded workflows showed that the code scan did not
    checks.push(...(recorded.get(n.fm.id) ?? []));

    // 4. probe: does a parameter-free GET endpoint answer?
    if (o.probe && n.fm.type === "Endpoint" && String(n.fm.attrs.method).toUpperCase() === "GET") {
      const p = String(n.fm.attrs.path ?? "");
      if (p && !/[:{*]/.test(p)) checks.push(await probe(o.probe, p));
    }

    // 5. critique of machine-written summaries against the code they describe (run above, split across instances)
    checks.push(...(critiques.get(n.fm.id) ?? []));

    for (const c of checks) counts[c.outcome]++;
    const before = { confidence: n.fm.confidence, status: n.fm.status };
    const after = decide(n, checks, codeOk);
    results.push({ id: n.fm.id, type: n.fm.type, title: n.fm.title, checks, confidence: { before: before.confidence, after: after.confidence }, status: { before: before.status, after: after.status } });
    if (after.status !== before.status) flagged.push(n.fm.id);

    if (!o.dryRun && checks.length) {
      const fm = { ...n.fm, confidence: after.confidence, status: after.status };
      const content = render(checks);
      const body = hasAutoBlock(n.body, BLOCK) ? setAutoBlock(n.body, BLOCK, content) : appendAutoBlock(n.body, BLOCK, "Verification", content);
      if (serialize(fm, body) !== serialize(n.fm, n.body)) {
        fm.updated = today;
        await o.kb.write({ fm, body, path: n.path });
        written++;
      }
    }
  }

  if (!o.dryRun) {
    const dir = path.join(o.workDir, "verify");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "report.json"), JSON.stringify({ results, counts, flagged, notes }, null, 2));
  }
  return { results, counts, flagged, written, notes };
}

// ---------------------------------------------------------------- scoring

/**
 * Confidence from independent evidence (deterministic):
 *   0.3 base, +0.25 valid code evidence, +0.25 runtime evidence, +0.1 probe, +0.1 critique.
 * A failed check caps it at 0.3. Human-written and verified pages keep theirs, and pages with
 * no code/runtime evidence (e.g. proposals from intake) keep the score their producer gave.
 */
function decide(n: KbNode, checks: Check[], codeOk: number): { confidence: number; status: NodeStatus } {
  const failed = checks.some((c) => c.outcome === "fail");
  const warned = checks.some((c) => c.outcome === "warn");
  let confidence = n.fm.confidence;
  const hasEvidence = n.fm.evidence.code.length + n.fm.evidence.runtime.length > 0;
  if (n.fm.origin !== "human" && n.fm.status !== "verified" && hasEvidence) {
    let s = 0.3;
    if (codeOk && codeOk === n.fm.evidence.code.length) s += 0.25;
    if (n.fm.evidence.runtime.length) s += 0.25;
    if (checks.some((c) => c.check === "probe" && c.outcome === "pass")) s += 0.1;
    if (checks.some((c) => c.check === "critique" && c.outcome === "pass")) s += 0.1;
    if (failed) s = Math.min(s, 0.3);
    confidence = Math.round(s * 100) / 100;
  }
  let status = n.fm.status;
  if (n.fm.status === "draft" && (failed || warned)) status = "needs-review";
  else if (n.fm.status === "verified" && failed) status = "needs-review";
  return { confidence, status };
}

function render(checks: Check[]): string {
  const order: Outcome[] = ["fail", "warn", "info", "pass"];
  return [...checks]
    .sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome) || a.check.localeCompare(b.check) || a.message.localeCompare(b.message))
    .map((c) => `- **${c.check}** (${WORD[c.outcome]}): ${c.message}`)
    .join("\n");
}

// ---------------------------------------------------------------- checks

async function lines(repo: string, file: string, cache: Map<string, string[] | null>): Promise<string[] | null> {
  if (!cache.has(file)) {
    const abs = path.resolve(repo, file);
    const inside = abs.startsWith(path.resolve(repo) + path.sep);
    cache.set(file, inside ? await readFile(abs, "utf8").then((t) => t.split(/\r?\n/), () => null) : null);
  }
  return cache.get(file)!;
}

function parseRef(ref: string): { file: string; from?: number; to?: number } {
  const m = /^(.*?)#L(\d+)(?:-L?(\d+))?$/.exec(ref);
  if (!m) return { file: ref };
  return { file: m[1]!, from: Number(m[2]), to: Number(m[3] ?? m[2]) };
}

async function checkCodeRef(repo: string, ref: string, cache: Map<string, string[] | null>): Promise<Check> {
  const { file, from, to } = parseRef(ref);
  const ls = await lines(repo, file, cache);
  if (!ls) return { check: "code", outcome: "fail", message: `\`${file}\` no longer exists` };
  if (to !== undefined && to > ls.length) return { check: "code", outcome: "fail", message: `\`${ref}\` is past the end of the file (${ls.length} lines)` };
  return { check: "code", outcome: "pass", message: `\`${ref}\` exists` };
}

async function codeSnippet(repo: string, refs: string[], cache: Map<string, string[] | null>, max = 3500): Promise<string> {
  let out = "";
  for (const ref of refs) {
    const { file, from, to } = parseRef(ref);
    const ls = await lines(repo, file, cache);
    if (!ls) continue;
    const a = Math.max(0, (from ?? 1) - 1);
    const b = Math.min(ls.length, to ?? Math.min(ls.length, 80));
    out += `// ${ref}\n${ls.slice(a, b).join("\n")}\n\n`;
    if (out.length > max) break;
  }
  return out.slice(0, max);
}

async function probe(p: NonNullable<VerifyOptions["probe"]>, apiPath: string): Promise<Check> {
  const url = new URL(apiPath, p.baseUrl);
  try {
    // GET only, no credentials, no redirects followed: a probe must never change anything.
    const r = await fetch(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(p.timeoutMs ?? 5_000) });
    await r.body?.cancel();
    if (r.status === 404 || r.status === 405) return { check: "probe", outcome: "fail", message: `GET ${url.pathname} answered ${r.status}: not served by the running app` };
    if (r.status >= 500) return { check: "probe", outcome: "warn", message: `GET ${url.pathname} answered ${r.status}` };
    const note = r.status === 401 || r.status === 403 ? " (exists, needs authorisation)" : "";
    return { check: "probe", outcome: "pass", message: `GET ${url.pathname} answered ${r.status}${note}` };
  } catch (e) {
    return { check: "probe", outcome: "info", message: `GET ${url.pathname} could not be reached (${(e as Error).message})` };
  }
}

export const CRITIQUE_VERSION = "critique-3";

const CRITIC = `You are a strict reviewer checking documentation against source code.
You get facts about one part of a software system, the code it came from, and a short plain-language summary someone wrote.
Check every statement in the summary. Report ONLY statements that are false, or that the code and facts do not show.
A summary is short on purpose: never report something the summary leaves out.
A statement that something is absent ("no validation is shown") is correct when the code indeed has none.
- "supported": no false or unshown statements.
- "partly": one minor statement is false or not shown.
- "unsupported": a main statement is false, or several are.
List each problem as one short sentence naming the wrong statement. Do not suggest rewrites.
Answer with JSON only: {"verdict":"supported|partly|unsupported","problems":["…"]}`;

/** Complaints about what a summary leaves out: small models report them despite being told not to. */
const OMISSION = /\b(does not|doesn't|do not|fails to|not) (mention|include|cover|describe|specify|say|state|explain)|\bomits?\b|\bis missing\b|\bmissing (the |any )?(mention|detail|information)/i;

/**
 * The facts for the critic: attributes and relationships in both directions, with page names instead of
 * ids. A critic that only gets ids ("MOD-users", and no incoming links) reports true statements such as
 * "part of the Users area" or "used by the order detail page" as unsupported.
 */
export function criticFacts(n: KbNode, all: KbNode[]): string {
  const title = new Map(all.map((x) => [x.fm.id, x.fm.title]));
  const name = (id: string) => title.get(id) ?? id;
  const relationships: Record<string, string[]> = {};
  const add = (label: string, t: string) => (relationships[label] = [...new Set([...(relationships[label] ?? []), t])]);
  for (const [rel, ids] of Object.entries(n.fm.edges)) for (const id of ids ?? []) add(EDGE_LABELS[rel as EdgeType]?.out ?? rel, name(id));
  for (const x of all)
    for (const [rel, ids] of Object.entries(x.fm.edges)) if ((ids ?? []).includes(n.fm.id)) add(EDGE_LABELS[rel as EdgeType]?.in ?? `${rel} (from)`, x.fm.title);
  return JSON.stringify({ type: n.fm.type, title: n.fm.title, attrs: n.fm.attrs, relationships }, null, 2);
}

/** A problem that only repeats one of the facts ("Reads: Order", "Implements Cancel an order"): not a problem. */
const FACT_ECHO = /^\s*(reads|writes|implements|used by|called by|calls|part of|contains|renders|rendered by|navigates to|realizes|satisfies)\b\s*:?\s*[^.;,]{0,60}\.?\s*$/i;

/** A component's actions as the scan recorded them (element, event, checks, APIs, reactions): the evidence for its description. */
export function interactionFacts(n: KbNode, all: KbNode[]): string | undefined {
  const title = new Map(all.map((x) => [x.fm.id, x]));
  const api = (id: string) => {
    const t = title.get(id);
    return t?.fm.type === "Endpoint" ? `${t.fm.attrs.method} ${t.fm.attrs.rawPath ?? t.fm.attrs.path}` : (t?.fm.title ?? id);
  };
  const acts = all
    .filter((x) => x.fm.type === "Interaction" && x.fm.edges.part_of?.includes(n.fm.id))
    .map((x) => {
      const a = x.fm.attrs as Record<string, unknown>;
      return { element: a.element, event: a.event, checks: a.validations, sends: (x.fm.edges.calls ?? []).map(api), after: a.reactions };
    });
  return acts.length ? JSON.stringify(acts, null, 2) : undefined;
}

async function critiqueSummary(
  llm: LlmProvider,
  n: KbNode,
  all: KbNode[],
  summary: string,
  snippet: string,
  cacheDir: string,
  gate: "partly" | "unsupported" = "unsupported",
  what = "summary",
  evidence = "Code",
): Promise<Check> {
  const prompt = `Facts:\n${criticFacts(n, all)}\n\n${evidence}:\n${snippet}\n\nSummary to check:\n${summary}`;
  const key = createHash("sha1").update(`${CRITIQUE_VERSION}\n${cacheId(llm)}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(cacheDir, `${key}.json`);
  let parsed = await readFile(file, "utf8").then((t) => JSON.parse(t) as { verdict: string; problems: string[] }, () => undefined);
  if (!parsed) {
    let raw: string;
    try {
      raw = await llm.complete({ system: CRITIC, prompt, maxTokens: 1500 });
    } catch (e) {
      // a failed critic call is no verdict, not a failure of the page (and not cached: next run asks again)
      return { check: "critique", outcome: "info", message: `critic gave no verdict (${(e as Error).message})` };
    }
    parsed = parseVerdict(raw);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, JSON.stringify(parsed, null, 2));
  }
  const real = parsed.problems.filter((p) => !OMISSION.test(p) && !FACT_ECHO.test(p));
  // only omissions were reported: nothing in the summary is wrong
  const verdict = parsed.verdict !== "supported" && parsed.problems.length && !real.length ? "supported" : parsed.verdict;
  const problems = real.length ? `: ${real.join("; ")}` : "";
  if (verdict === "supported") return { check: "critique", outcome: "pass", message: `${what} is supported by the ${evidence === "Code" ? "code" : "actions found in the code"} (${llm.name})` };
  if (verdict === "partly")
    return gate === "partly"
      ? { check: "critique", outcome: "warn", message: `${what} is only partly supported${problems}` }
      : { check: "critique", outcome: "info", message: `critic note (advisory): ${what} may be partly unsupported${problems}` };
  if (verdict === "unsupported") return { check: "critique", outcome: "fail", message: `${what} is not supported by the code${problems}` };
  return { check: "critique", outcome: "info", message: "critic gave no usable verdict" };
}

const SECTION_CRITIC = `You are a strict reviewer checking one section of a business or technical document.
You get the section's heading, what the section must say, the facts its writer was given (excerpts of source documents, or facts from the software's knowledge base and config files), and the text that was written.
Report two kinds of problem, and nothing else:
1. A statement that is false, or that the facts do not show (an invented number, name, tool, team or reason).
2. A statement that does not answer what the section must say, even if it is true elsewhere (for example a feature that is in scope listed under "Out of scope", a requirement listed as a milestone, a rule listed as an assumption).
A section is short on purpose: never report something it leaves out.
- "supported": no problems.
- "partly": one minor problem.
- "unsupported": a main statement is false or off-topic, or several are.
List each problem as one short sentence naming the wrong statement. Do not suggest rewrites.
Answer with JSON only: {"verdict":"supported|partly|unsupported","problems":["…"]}`;

async function critiqueSection(llm: LlmProvider, x: DocSection, cacheDir: string, gate: "partly" | "unsupported"): Promise<Check> {
  const what = `section "${x.heading}"`;
  const prompt = `Section: ${x.heading}\nWhat the section must say: ${x.ask}\n\nFacts the writer was given (${x.from === "sources" ? "source excerpts" : x.from === "code" ? "config files and knowledge base" : "knowledge base"}):\n${x.facts.slice(0, 9000)}\n\nText to check:\n${x.text}`;
  const key = createHash("sha1").update(`${CRITIQUE_VERSION}\nsection\n${cacheId(llm)}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(cacheDir, `${key}.json`);
  let parsed = await readFile(file, "utf8").then((t) => JSON.parse(t) as { verdict: string; problems: string[] }, () => undefined);
  if (!parsed) {
    try {
      parsed = parseVerdict(await llm.complete({ system: SECTION_CRITIC, prompt, maxTokens: 1500 }));
    } catch (e) {
      return { check: "section", outcome: "info", message: `critic gave no verdict on ${what} (${(e as Error).message})` };
    }
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, JSON.stringify(parsed, null, 2));
  }
  const real = parsed.problems.filter((p) => !OMISSION.test(p));
  const verdict = parsed.verdict !== "supported" && parsed.problems.length && !real.length ? "supported" : parsed.verdict;
  const problems = real.length ? `: ${real.map((p) => p.trim().replace(/[.\s]+$/, "")).join("; ")}` : "";
  if (verdict === "supported") return { check: "section", outcome: "pass", message: `${what} is supported by what its writer was given (${llm.name})` };
  if (verdict === "partly")
    return gate === "partly"
      ? { check: "section", outcome: "warn", message: `${what} is only partly supported${problems}` }
      : { check: "section", outcome: "info", message: `critic note (advisory): ${what} may be partly unsupported${problems}` };
  if (verdict === "unsupported") return { check: "section", outcome: "fail", message: `${what} is not supported or does not answer the section${problems}. Fix it on the page (your edit is kept), or rerun kbx discover -p docs after correcting the sources` };
  return { check: "section", outcome: "info", message: `critic gave no usable verdict on ${what}` };
}

export function parseVerdict(raw: string): { verdict: string; problems: string[] } {
  const s = raw.indexOf("{");
  const e = raw.lastIndexOf("}");
  try {
    const j = JSON.parse(raw.slice(s, e + 1)) as { verdict?: unknown; problems?: unknown };
    const verdict = typeof j.verdict === "string" ? j.verdict.toLowerCase().trim() : "";
    const problems = Array.isArray(j.problems) ? j.problems.filter((p): p is string => typeof p === "string" && !!p.trim()).map((p) => p.trim()) : [];
    return { verdict, problems };
  } catch {
    return { verdict: "", problems: [] };
  }
}

function safeName(router: LlmRouter, task: "summarize"): string | undefined {
  try {
    return router.for(task)?.name;
  } catch {
    return undefined;
  }
}
