import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAutoBlock, readManifest, type KbNode, type KbStore, type NodeDraft } from "@kbx/spec";
import { concurrencyOf, debugLog, mapPool, type LlmProvider } from "@kbx/llm";
import { Graph, docsOf, eachTargets, loadBookData, listTemplates, parseTemplate, templateFills, fillBlock, summaryOf, type FillSpec } from "@kbx/docs";
import { definePlugin, type DiscoveryContext, type DiscoveryResult } from "../plugin.js";
import { chunkText, extractText } from "../intake/text.js";
import { quoteSupport } from "../intake/extract.js";
import { INTERVIEW_FILE } from "../interview/interview.js";
import { readRepoFacts, stackTable, type RepoFacts } from "./repo.js";
import { glossaryNote, glossaryOf, readStyle, styleProblem, voiceProblem, withVoice, type Audience, type DocStyle, type GlossaryTerm } from "../voice.js";

/**
 * Document sections (spec §6.3). The templates in the manifest declare, with `fill` blocks, the sections
 * their documents need; this plugin writes each one as an auto block on the page it belongs to (the
 * capability for a capability BRD, the product for the TDD):
 * - `from: sources`: only from the source documents and interview answers. Every answer must quote them
 *   word for word and every number it states must be in a quote. What no source states is written as
 *   TBD with an open question; it is never guessed.
 * - `from: kb`: from the pages the KB holds for that scope (features, rules, screens, APIs, data).
 * - `from: code`: from the repository's manifest and config files and the API and data pages.
 * Each block records a hash of its inputs and of its own text: unchanged inputs are not rewritten, and a
 * block a person edited (or took over by removing the markers) is never overwritten.
 * The tech stack of the TDD (`stack` block on the product page) is read from the manifests, no model.
 */

export const DOCS_PLUGIN_ID = "discovery.docs";
/** Part of every block's input hash: bump when a prompt or check changes, so blocks are rewritten. */
export const DOCS_PROMPT_VERSION = "docs-3";

export interface DocsOptions {
  /** Templates to read fills from (default: the manifest's docs). */
  templates?: string[];
  /** Rewrite blocks even when their inputs are unchanged (never ones a person edited). */
  force?: boolean;
  /** Quote support needed for a source quote, 0..1 (default 0.8, as intake). */
  minSupport?: number;
  /** Characters of facts a section's writer is given (default 10000; Kiro 30000). */
  maxFacts?: number;
  /** Pages of one kind listed in a section's facts (default 60; Kiro 150). */
  perKind?: number;
  /** Most tokens of one answer (default 1200; Kiro 2000). */
  answerTokens?: number;
}

/** How much a section's writer is given and may answer. */
export interface DocsLimits {
  facts: number;
  perKind: number;
  answerTokens: number;
}

/** The limits from the options, else the defaults: larger for Kiro, whose models read much more at once. */
export function docsLimits(o: Pick<DocsOptions, "maxFacts" | "perKind" | "answerTokens"> = {}, llm?: Pick<LlmProvider, "service">): DocsLimits {
  const big = llm?.service === "kiro";
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  return { facts: num(o.maxFacts, big ? 30_000 : 10_000, 2_000, 200_000), perKind: num(o.perKind, big ? 150 : 60, 5, 1_000), answerTokens: num(o.answerTokens, big ? 2_000 : 1_200, 300, 8_000) };
}

/** What a fact's label stands for: a KB page, or a config file of the repository. */
export type FactRef = { node: KbNode } | { file: string };

/** Labelled facts: the text the writer sees, and what each label ([K3], [C1]) stands for. */
interface Facts {
  text: string;
  refs: Map<string, FactRef>;
}

class Labels {
  readonly refs = new Map<string, FactRef>();
  private keys = new Map<string, string>();
  private n = { K: 0, C: 0 };
  label(r: FactRef): string {
    const key = "node" in r ? `n:${r.node.fm.id}` : `f:${r.file}`;
    let l = this.keys.get(key);
    if (!l) {
      const p = "node" in r ? "K" : "C";
      l = `${p}${++this.n[p]}`;
      this.keys.set(key, l);
      this.refs.set(l, r);
    }
    return `[${l}]`;
  }
}

const GUESS = /\b(likely|probably|presumably|possibly|perhaps|typically|it seems|appears to be|might be|could be)\b/i;
const REFUSAL = /\b(as an ai|i cannot|i can't|i'm sorry|i am unable|language model)\b/i;

const SYSTEM_SOURCES = `You write one section of a business document about a software product, from excerpts of its source documents (BRDs, notes, meeting transcripts, interview answers).
Use ONLY what the excerpts state. Never invent numbers, dates, names, teams, systems or reasons.
Answer with JSON only, one of:
{"text": "...", "quotes": ["..."]}            for a prose section
{"items": ["...", "..."], "quotes": ["..."]}  for a list section
{"missing": "..."}                              when the excerpts do not state what the section needs
Rules:
- quotes: the sentences you used, each copied EXACTLY, word for word, from the excerpts. At least one.
- Every number, amount, percentage or date you write must appear in one of your quotes.
- Plain language, short sentences. No headings, code or markdown tables. No guessing words (likely, probably, typically).
- If the excerpts only partly cover the section, write what they state and nothing more.`;

const SYSTEM_KB = `You write one section of a software specification from facts taken from its knowledge base: features, screens, APIs, rules, data and config, as found in the code and approved by people.
Use ONLY the facts given. Never invent screens, fields, APIs, tools, numbers or reasons.
Answer with JSON only, one of:
{"text": "..."}               for a prose section
{"items": ["...", "..."]}     for a list section
{"missing": "..."}            when the facts do not show what the section needs
Rules:
- Each fact starts with a label such as [K3]. End every sentence (in a list: every item) with the labels of the facts it comes from, before its full stop: "Signers get an email when a document is sent [K3][K7]." Use only the labels shown. A sentence no fact supports does not belong in the section.
- Name a screen, API, tool, file or field only as the facts write it. Mention a number only if the facts contain it.
- When the facts show a decision only in part, state that part; do not fill gaps with common practice.
- Plain language, short sentences. No headings, code or markdown tables. No guessing words (likely, probably, typically).`;

interface Corpus {
  id: string;
  title: string;
  chunks: string[];
}

interface Job {
  node: KbNode;
  fill: FillSpec;
  /** Who reads the section: the fill's own `for`, else by its template (tdd, hld, lld: developers). */
  audience: Audience;
}

/** The readers of a template's sections when a fill does not say. */
export const templateAudience = (name: string): Audience => (/^(tdd|hld|lld)(-|$)/.test(name) ? "technical" : "business");

interface Outcome {
  job: Job;
  /** Content for the block (stamp included); undefined = leave the block as it is. */
  content?: string;
  question?: string;
  status: "written" | "current" | "kept" | "tbd" | "failed" | "skipped";
  why?: string;
}

export const docsPlugin = definePlugin({
  id: DOCS_PLUGIN_ID,
  mode: "brownfield",
  description: "document sections the BRD and TDD templates declare (fill blocks), from sources, the KB and the repository's config; TBD where nothing states them",
  async discover(ctx: DiscoveryContext): Promise<DiscoveryResult> {
    const o = ctx.options as DocsOptions;
    const warnings: string[] = [];
    const { nodes } = await ctx.kb.loadAll();
    const g = new Graph(nodes);
    const product = nodes.find((n) => n.fm.type === "Product");
    const jobs = await collectJobs(ctx.kb, g, o.templates, warnings);
    const repo = await readRepoFacts(ctx.repo);
    const corpus = await readCorpus(ctx, nodes, warnings);
    const claims = await readClaims(ctx.kb.root);
    const glossary = glossaryOf(nodes);
    const style = await readStyle(ctx.kb.root);

    let llm: LlmProvider | undefined;
    try {
      llm = ctx.llm?.for("generate");
    } catch (e) {
      warnings.push(`no model: ${(e as Error).message}`);
    }
    if (!llm && jobs.length) warnings.push("llm.routes.generate is not set: only the tech stack and TBD notes for sections no source covers are written; the rest need a model");

    const limits = docsLimits(o, llm);
    let done = 0;
    const outcomes = await mapPool(jobs, llm ? concurrencyOf(llm) : 1, async (job): Promise<Outcome> => {
      ctx.progress?.(`docs: section ${++done}/${jobs.length} ${job.fill.heading} (${job.node.fm.title})`);
      return writeSection(job, { g, repo, corpus, claims, llm, glossary, style, limits, force: !!o.force, minSupport: o.minSupport ?? 0.8 });
    });

    // ---- drafts: every page with sections, so its open questions are kept current
    const byNode = new Map<string, { node: KbNode; blocks: NonNullable<NodeDraft["blocks"]>; questions: string[] }>();
    for (const out of outcomes) {
      const e = byNode.get(out.job.node.fm.id) ?? byNode.set(out.job.node.fm.id, { node: out.job.node, blocks: {}, questions: [] }).get(out.job.node.fm.id)!;
      if (out.content !== undefined) e.blocks[fillBlock(out.job.fill.key)] = { heading: out.job.fill.heading, content: out.content };
      if (out.question) e.questions.push(out.question);
      if (out.status === "failed") warnings.push(`${out.job.node.fm.id} "${out.job.fill.heading}": ${out.why}`);
      debugLog(`docs ${out.job.node.fm.id} ${out.job.fill.key}: ${out.status}${out.why ? ` (${out.why})` : ""}`);
    }
    if (product && repo.stack.length) {
      const e = byNode.get(product.fm.id) ?? byNode.set(product.fm.id, { node: product, blocks: {}, questions: [] }).get(product.fm.id)!;
      e.blocks.stack = { heading: "Technology stack", content: stackTable(repo.stack) };
    }
    const drafts: NodeDraft[] = [...byNode.values()].map(({ node, blocks, questions }) => ({
      id: node.fm.id,
      type: node.fm.type,
      title: node.fm.title,
      attrs: questions.length ? { docQuestions: [...new Set(questions)].sort() } : {},
      blocks,
      // sections are documents about the page, not what it means: a verified page stays verified
      fingerprint: "docs",
    }));

    const count = (s: Outcome["status"]) => outcomes.filter((x) => x.status === s).length;
    return {
      drafts,
      warnings,
      stats: { sections: jobs.length, written: count("written"), current: count("current"), tbd: count("tbd"), kept: count("kept"), failed: count("failed"), ...(count("skipped") ? { "no model": count("skipped") } : {}), stack: repo.stack.length, sources: corpus.length },
    };
  },
});

// ---------------------------------------------------------------------------- jobs

/** One job per (page, fill) of the templates in the manifest (or `only`); the first template to declare a key wins. */
async function collectJobs(kb: KbStore, g: Graph, only: string[] | undefined, warnings: string[]): Promise<Job[]> {
  const product = g.nodes.find((n) => n.fm.type === "Product");
  const manifest = await readManifest(kb.root);
  const wanted = new Set(only ?? (manifest ? docsOf(manifest) : []));
  const templates = (await listTemplates(kb.root)).filter((t) => wanted.has(t.name));
  const jobs: Job[] = [];
  const seen = new Set<string>();
  for (const t of templates) {
    const text = await readFile(t.file, "utf8");
    let meta: ReturnType<typeof parseTemplate>["meta"];
    try {
      meta = parseTemplate(text).meta;
    } catch (e) {
      warnings.push(`${t.name}: ${(e as Error).message}`);
      continue;
    }
    for (const fill of templateFills(text)) {
      const targets = fill.of === "product" || !meta.each ? (product ? [product] : []) : eachTargets(g, meta);
      for (const node of targets) {
        const k = `${node.fm.id}|${fill.key}`;
        if (seen.has(k)) continue;
        seen.add(k);
        jobs.push({ node, fill, audience: fill.for ?? templateAudience(t.name) });
      }
    }
  }
  if (!product && templates.some((t) => t.name === "tdd")) warnings.push("no Product page: the TDD sections have nowhere to go (kbx init creates one)");
  return jobs;
}

/** What the writer of a section may use: the same facts for writing it and for checking it. */
function factsFor(job: Job, env: { g: Graph; repo: RepoFacts; corpus: Corpus[]; claims?: Claims; limits: DocsLimits }): Facts {
  const { node, fill } = job;
  const labels = new Labels();
  if (fill.from === "sources") return { text: sourceFacts(job, env.g, env.corpus, env.limits), refs: labels.refs };
  const kb = kbFacts(node, env.g, env.claims, env.limits, labels);
  const text = fill.from === "kb" ? kb : `${codeFacts(env.repo, env.limits, labels)}\n\n${kb}`.trim();
  return { text, refs: labels.refs };
}

/** Capability id -> what kbx understand checked in its code (plain sentences). */
type Claims = Map<string, string[]>;

async function readClaims(kbRoot: string): Promise<Claims> {
  const u = (await loadBookData(kbRoot)).understanding;
  const out: Claims = new Map();
  for (const c of u?.capabilities ?? []) out.set(c.id, [...new Set(c.workflows.flatMap((w) => u!.workflows[w]?.claims.map((x) => x.text) ?? []))]);
  return out;
}

export interface WrittenSection {
  node: KbNode;
  fill: FillSpec;
  /** The section as written, without its stamp and provenance note. */
  text: string;
  /** What its writer was given. */
  facts: string;
}

/**
 * The model-written document sections in the KB (not TBD, not edited by a person), each with the facts
 * its writer was given: what `kbx verify --critique` checks them against.
 */
export async function writtenSections(o: { kb: KbStore; repo: string; workDir: string; templates?: string[]; limits?: DocsLimits }): Promise<{ sections: WrittenSection[]; warnings: string[] }> {
  const warnings: string[] = [];
  const { nodes } = await o.kb.loadAll();
  const g = new Graph(nodes);
  const jobs = await collectJobs(o.kb, g, o.templates, warnings);
  const live = jobs
    .map((job) => ({ job, prev: readStamped(job.node.body, fillBlock(job.fill.key), job.fill.heading) }))
    .filter((x): x is { job: Job; prev: { inputs: string; out: string; text: string } } => typeof x.prev === "object" && x.prev.out === hash(x.prev.text) && !/^_?TBD\b/.test(x.prev.text));
  if (!live.length) return { sections: [], warnings };
  const repo = await readRepoFacts(o.repo);
  const corpus = live.some((x) => x.job.fill.from === "sources") ? await readCorpus({ kb: o.kb, repo: o.repo, workDir: path.join(o.workDir, DOCS_PLUGIN_ID) }, nodes, warnings) : [];
  const claims = await readClaims(o.kb.root);
  const sections = live.map(({ job, prev }) => ({
    node: job.node,
    fill: job.fill,
    text: withoutCitations(prev.text.replace(/\n+_(From the sources|Written by a model)[\s\S]*$/, "").trim()),
    facts: factsFor(job, { g, repo, corpus, claims, limits: o.limits ?? docsLimits() }).text,
  }));
  return { sections, warnings };
}

// ---------------------------------------------------------------------------- one section

async function writeSection(
  job: Job,
  env: { g: Graph; repo: RepoFacts; corpus: Corpus[]; claims?: Claims; llm?: LlmProvider; glossary?: GlossaryTerm[]; style?: DocStyle; limits: DocsLimits; force: boolean; minSupport: number },
): Promise<Outcome> {
  const { node, fill } = job;
  const block = fillBlock(fill.key);
  const prev = readStamped(node.body, block, fill.heading);
  const question = `${fill.heading} (${node.fm.title}): ${fill.ask}`;
  if (prev === "human") return { job, status: "kept", why: "you own it (markers removed)" };
  // unchanged blocks are emitted as they are, so the ledger keeps knowing they are this producer's
  const asIs = getAutoBlock(node.body, block);
  if (prev && prev.out !== hash(prev.text)) return { job, status: "kept", why: "edited by hand", content: asIs };

  const { text: facts, refs } = factsFor(job, env);
  const system = withVoice(fill.from === "sources" ? SYSTEM_SOURCES : SYSTEM_KB, job.audience, env.style);
  const prompt = sectionPrompt(job, facts, env.glossary);
  const inputs = hash(`${DOCS_PROMPT_VERSION}\n${system}\n${prompt}`);
  // a TBD note says nothing new while its inputs are unchanged; its question still stands
  const stillTbd = prev && /^_?TBD\b/.test(prev.text) ? question : undefined;
  if (prev && prev.inputs === inputs && !env.force) return { job, status: "current", question: stillTbd, content: asIs };
  const stamp = (text: string, stampInputs = inputs) => `<!-- kbx:${block} inputs=${stampInputs} out=${hash(text)} -->\n${text}`;

  if (!facts) {
    const why = fill.from === "sources" ? "no source document or interview answer covers it yet. Add one with `kbx ask <file>`, or answer `kbx ask`" : "the KB holds nothing to write it from yet";
    return { job, status: "tbd", content: stamp(`_TBD: ${why}._`), question };
  }
  // no model: nothing to write; the document says the section is not written yet
  if (!env.llm) return { job, status: "skipped", content: asIs, question: stillTbd };

  // the first answer must cite a fact in every sentence; the second may leave some out: those are dropped
  const check = (raw: string, lenient = false) => checkAnswer(raw, fill, facts, env.minSupport, { refs, from: node.path, audience: job.audience, lenient });
  const maxTokens = env.limits.answerTokens;
  try {
    const first = await env.llm.complete({ system, prompt, maxTokens });
    let r = check(first);
    if ("problem" in r) {
      // one repair round: the model sees why its answer was refused
      const retry = `${prompt}\n\nYour previous answer was refused (${r.problem}):\n${first.slice(0, 3000)}\n\nWrite the corrected answer now, as JSON. Remove anything the facts above do not contain.`;
      r = check(await env.llm.complete({ system, prompt: retry, maxTokens }), true);
    }
    // a business section with code names, or words the house style rules out: asked once more; kept if the second answer is no better
    const plain = "text" in r ? withoutCitations(r.text) : "";
    const voice = "text" in r ? (voiceProblem(plain, job.audience, [node.fm.title]) ?? styleProblem(plain, env.style, [node.fm.title])) : undefined;
    if (voice && "text" in r) {
      const retry = `${prompt}\n\nYour previous answer was refused (${voice}):\n${first.slice(0, 3000)}\n\nWrite the corrected answer now, as JSON.`;
      const second = check(await env.llm.complete({ system, prompt: retry, maxTokens }), true);
      if ("text" in second) r = second;
    }
    if ("problem" in r) {
      // an earlier answer from other inputs is out of date: replace it; the note's stamp has no inputs, so the next run tries again
      return { job, status: "failed", why: `answer not used: ${r.problem}`, content: stamp(`_TBD: the model's last answer was refused (${r.problem}). Run \`kbx book\` again, or write it here._`, "0"), question };
    }
    if ("missing" in r) return { job, status: "tbd", content: stamp(`_TBD: ${fill.from === "sources" ? "the sources do not say" : "the KB does not show"} ${r.missing}._`), question };
    return { job, status: "written", content: stamp(r.text) };
  } catch (e) {
    return { job, status: "failed", why: (e as Error).message, question: stillTbd, content: asIs };
  }
}

function sectionPrompt(job: Job, facts: string, glossary: GlossaryTerm[] = []): string {
  const { node, fill } = job;
  const scope = node.fm.type === "Product" ? `the whole product "${node.fm.title}"` : `the ${node.fm.type.toLowerCase()} "${node.fm.title}"`;
  return [
    `Section: ${fill.heading}`,
    `About: ${scope}`,
    `What the section must say: ${fill.ask}`,
    `Format: ${fill.format === "list" ? 'a list ("items"), one short line per item, 1 to 12 items' : 'prose ("text"), 1 to 5 sentences'}`,
    fill.from === "sources" ? `<excerpts>\n${facts}\n</excerpts>` : `<facts>\n${facts}\n</facts>`,
    glossaryNote(facts, glossary),
    "Write the section now, as JSON.",
  ].filter(Boolean).join("\n\n");
}

// ---------------------------------------------------------------------------- facts

async function readCorpus(ctx: Pick<DiscoveryContext, "kb" | "repo" | "workDir">, nodes: KbNode[], warnings: string[]): Promise<Corpus[]> {
  const out: Corpus[] = [];
  for (const s of nodes.filter((n) => n.fm.type === "Source" && n.fm.status !== "deprecated").sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
    const rel = typeof s.fm.attrs.path === "string" ? s.fm.attrs.path : undefined;
    if (!rel) continue;
    const abs = [path.join(ctx.kb.root, rel), path.join(ctx.repo, rel)].find((p) => existsSync(p));
    if (!abs) {
      warnings.push(`${s.fm.id}: source file ${rel} not found`);
      continue;
    }
    try {
      const text = await extractText(abs, { cacheDir: path.join(ctx.workDir, "..", "discovery.intake", "transcripts") });
      out.push({ id: s.fm.id, title: s.fm.title, chunks: chunkText(text, 1500) });
    } catch (e) {
      warnings.push(`${s.fm.id}: ${(e as Error).message}`);
    }
  }
  const interview = await readFile(ctx.kb.abs(INTERVIEW_FILE), "utf8").catch(() => "");
  if (interview.trim()) {
    const text = interview.replace(/<!--[\s\S]*?-->/g, "").replace(/_\(nothing\)_/g, "").trim();
    if (text) out.push({ id: "SRC-interview", title: "Interview answers", chunks: chunkText(text, 1500) });
  }
  return out;
}

const STOP = new Set(["about", "after", "also", "before", "from", "have", "into", "more", "must", "only", "other", "over", "should", "that", "their", "them", "then", "there", "these", "they", "this", "what", "when", "where", "which", "while", "with", "would", "your", "each", "line", "item", "items", "sources", "section", "state", "states", "give", "gives", "sentence", "sentences"]);
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.replace(/(ies|es|s)$/, "")));

/** Source excerpts most about this page and section: linked sources first, then the rest, by shared words. */
function sourceFacts(job: Job, g: Graph, corpus: Corpus[], lim: DocsLimits): string {
  if (!corpus.length) return "";
  const { node, fill } = job;
  const scope = node.fm.type === "Product" ? [node] : [...g.scope(node.fm.id)].map((id) => g.byId.get(id)!).filter(Boolean);
  const topic = words([node.fm.title, ...scope.filter((n) => n.fm.type !== "Product").slice(0, 40).map((n) => n.fm.title), fill.heading, fill.ask].join(" "));
  const linked = new Set(scope.flatMap((n) => [...(n.fm.edges.sourced_from ?? []), ...n.fm.evidence.sources.map((s) => s)]));
  const scored: { src: Corpus; i: number; text: string; score: number }[] = [];
  for (const src of corpus)
    src.chunks.forEach((text, i) => {
      const w = words(text);
      let score = 0;
      for (const t of topic) if (w.has(t)) score++;
      const isLinked = linked.has(src.id) || [...linked].some((l) => l.endsWith(src.title));
      if (score > 0) scored.push({ src, i, text, score: score + (isLinked ? 2 : 0) });
    });
  scored.sort((a, b) => b.score - a.score || a.src.id.localeCompare(b.src.id) || a.i - b.i);
  const picked: typeof scored = [];
  let size = 0;
  for (const s of scored) {
    if (size + s.text.length > lim.facts) continue;
    picked.push(s);
    size += s.text.length;
  }
  picked.sort((a, b) => a.src.id.localeCompare(b.src.id) || a.i - b.i);
  return picked.map((p) => `[${p.src.title}]\n${p.text}`).join("\n\n");
}

/** What the KB holds for the page's scope, one fact per line, each labelled with the page it comes from. */
function kbFacts(node: KbNode, g: Graph, claims: Claims | undefined, lim: DocsLimits, labels: Labels): string {
  const scope = [...g.scope(node.fm.id)].map((id) => g.byId.get(id)!).filter((n) => n && n.fm.status !== "deprecated" && n.fm.id !== node.fm.id);
  const lines: string[] = [];
  const own = summaryOf(node).replace(/\s+/g, " ").trim();
  if (own && !/^_.*_$/.test(own)) lines.push(`${labels.label({ node })} ${node.fm.type} "${node.fm.title}": ${own}`);
  const order = ["Capability", "Module", "Feature", "Objective", "Kpi", "Requirement", "BusinessRule", "AcceptanceCriteria", "UserFlow", "Role", "Persona", "Page", "Endpoint", "Entity", "Integration", "Service", "NFR", "SecurityControl", "Risk", "Environment"];
  for (const t of order) {
    for (const n of scope.filter((x) => x.fm.type === t).slice(0, lim.perKind)) {
      const a = n.fm.attrs as Record<string, unknown>;
      const where = t === "Endpoint" ? ` (${a.method} ${a.rawPath ?? a.path}${Array.isArray(a.responses) && a.responses.length ? `; status ${a.responses.join(", ")}` : ""}${Array.isArray(a.auth) && a.auth.length ? `; access check ${a.auth.join(", ")}` : ""})` : t === "Page" && a.route ? ` (route ${a.rawRoute ?? a.route})` : t === "Entity" && a.table ? ` (table ${a.table}${a.store ? ` in ${a.store}` : ""})` : t === "Integration" && a.kind ? ` (${a.kind})` : "";
      const s = summaryOf(n).replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").trim();
      const first = s && !/^_.*_$/.test(s) ? (s.match(/^.+?[.!?](\s|$)/)?.[0] ?? s).trim().slice(0, 240) : "";
      lines.push(`- ${labels.label({ node: n })} ${t} "${n.fm.title}"${where}${first ? `: ${first}` : ""}`);
      // what was checked in its code: the surest facts there are about a capability
      if (t === "Capability") for (const c of (claims?.get(n.fm.id) ?? []).slice(0, 8)) lines.push(`  - checked in the code: ${c}`);
    }
  }
  if (node.fm.type === "Capability") for (const c of (claims?.get(node.fm.id) ?? []).slice(0, 15)) lines.push(`- ${labels.label({ node })} checked in the code: ${c}`);
  return cutLines(lines, lim.facts);
}

function codeFacts(repo: RepoFacts, lim: DocsLimits, labels: Labels): string {
  const stack = repo.stack.map((x) => `- ${labels.label({ file: x.file })} ${x.layer}: ${x.tech}${x.version ? ` ${x.version}` : ""} (${x.file})`);
  const files = repo.lines.map((l) => `- ${labels.label({ file: l.split(": ")[0]! })} ${l}`);
  const parts = [stack.length ? `Detected stack:\n${stack.join("\n")}` : "", files.length ? `Repository files:\n${files.join("\n")}` : ""];
  return cutLines(parts.filter(Boolean).join("\n\n").split("\n"), lim.facts / 2);
}

/** Whole lines up to a size: a label is never cut from its fact. */
function cutLines(lines: string[], max: number): string {
  const out: string[] = [];
  let size = 0;
  for (const l of lines) {
    if (size + l.length + 1 > max) break;
    out.push(l);
    size += l.length + 1;
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------- checks

type Checked = { text: string } | { missing: string } | { problem: string };

/** How a section's answer cites its facts: what the labels stand for, and the page the section is written on. */
export interface Citing {
  refs: Map<string, FactRef>;
  /** KB path of the page the section is written on: links are relative to it. */
  from: string;
  audience: Audience;
  /** Drop sentences that cite nothing (the second answer) instead of refusing the answer. */
  lenient?: boolean;
}

const MARK = /\s*\[((?:[KC]\d+)(?:\s*,\s*[KC]\d+)*)\]/g;

/** Sentences (list: items) with the labels each cites, the labels taken out. */
function citedUnits(units: string[], prose: boolean): { body: string; labels: string[] }[] {
  const out: { body: string; labels: string[] }[] = [];
  for (const u of units) {
    // a label after the full stop belongs to the sentence before it
    const t = u.replace(/([.!?])((?:\s*\[(?:[KC]\d+)(?:\s*,\s*[KC]\d+)*\])+)/g, "$2$1");
    for (const part of prose ? t.split(/(?<=[.!?])\s+(?=\S)/) : [t]) {
      const labels = [...part.matchAll(MARK)].flatMap((m) => m[1]!.split(/\s*,\s*/));
      const body = part.replace(MARK, "").replace(/\s+([.!?,;:])/g, "$1").trim();
      if (body) out.push({ body, labels });
    }
  }
  return out;
}

/** The section's text without its citation links: what its voice and style are checked on. */
export const withoutCitations = (text: string) => text.replace(/ \((?:\[[^\]]*\]\([^)]*\)|`[^`]*`)(?:, (?:\[[^\]]*\]\([^)]*\)|`[^`]*`))*\)/g, "");

/** Deterministic checks of an answer; the text it returns is what goes on the page. */
export function checkAnswer(raw: string, fill: FillSpec, facts: string, minSupport = 0.8, cite?: Citing): Checked {
  const j = parseJson(raw);
  if (!j) return { problem: "not the requested JSON" };
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const missing = str(j.missing);
  const items = Array.isArray(j.items) ? j.items.map(str).map((s) => s.replace(/^[-*•]\s+|^\d+[.)]\s+/, "")).filter(Boolean) : [];
  let text = fill.format === "list" ? (items.length ? items : str(j.text).split(/\n+/).map((s) => s.replace(/^[-*•]\s+|^\d+[.)]\s+/, "").trim()).filter(Boolean)) : [str(j.text) || items.join(" ")].filter(Boolean);
  if (!text.length) return missing ? { missing: shortMissing(missing) } : { problem: "an empty answer" };
  // citations: every sentence names the facts it comes from; they become links to those KB pages
  let cited: string[][] | undefined;
  if (cite && fill.from !== "sources" && cite.refs.size) {
    const units = citedUnits(text, fill.format !== "list");
    const unknown = units.flatMap((u) => u.labels).find((l) => !cite.refs.has(l));
    if (unknown) return { problem: `cites [${unknown}], which is not one of the facts` };
    const bare = units.filter((u) => !u.labels.length).length;
    const what = fill.format === "list" ? "items" : "sentences";
    if (bare && !cite.lenient) return { problem: `${bare} of its ${units.length} ${what} cite no fact: end each with the labels of the facts it comes from, e.g. [K1]` };
    const kept = units.filter((u) => u.labels.length);
    if (!kept.length) return { problem: "it cites no fact" };
    text = kept.map((u) => u.body);
    cited = kept.map((u) => u.labels);
  }
  const all = text.join("\n");
  if (REFUSAL.test(all)) return { problem: "a refusal or a note about the model" };
  const guess = all.match(GUESS);
  if (guess) return { problem: `guesses ("${guess[0]}") instead of stating what the ${fill.from === "sources" ? "sources say" : "facts show"}` };
  if (/```|^\s*#|^\s*\|/m.test(all)) return { problem: "headings, code or a table" };
  if (fill.format === "list" && text.length > 15) return { problem: `${text.length} items (at most 15)` };
  // a list item is one line; prose is held to its word count instead (160 words run past 400 characters)
  if (fill.format === "list" && text.some((t) => t.length > 400)) return { problem: "a line longer than 400 characters" };
  const nwords = all.split(/\s+/).length;
  if (fill.format === "prose" && nwords > 160) return { problem: `too long (${nwords} words)` };

  // grounding: numbers, quoted names and paths only from the facts (sources: from the quotes)
  let ground = facts;
  let quotes: string[] = [];
  if (fill.from === "sources") {
    quotes = (Array.isArray(j.quotes) ? j.quotes : []).map(str).filter(Boolean);
    const good = quotes.filter((q) => quoteSupport(q, facts) >= minSupport);
    if (!good.length) return { problem: quotes.length ? `none of its quotes is in the sources (${quotes.length} given)` : "no quote from the sources" };
    if (good.length < quotes.length) return { problem: `${quotes.length - good.length} of its quotes are not in the sources` };
    ground = good.join("\n");
    quotes = good;
    // a real sentence is not enough: one quote must be about what the section asks
    if (fill.cues.length) {
      const stem = (w: string) => norm(w).replace(/[^\p{L}\p{N} ]+/gu, " ").split(" ").filter(Boolean).map((x) => x.replace(/(ies|es|s|ed|ing)$/, "")).join(" ");
      const said = quotes.map((q) => ` ${stem(q)} `);
      if (!fill.cues.some((c) => said.some((q) => q.includes(` ${stem(c)}`)))) return { missing: `anything that answers it (no quoted sentence mentions ${fill.cues.slice(0, 4).map((c) => `"${c}"`).join(", ")})` };
    }
  }
  // whole numbers only: "2" is not in "2027"
  const numbers = (t: string) => new Set([...t.matchAll(/\d[\d.,:%]*/g)].map((m) => m[0].replace(/[.,:%]+$/, "")));
  const known = numbers(ground);
  for (const num of numbers(all)) {
    if (/^\d$/.test(num) && fill.format === "list") continue; // "Step 1", "2 screens"
    if (!known.has(num)) return { problem: `states ${num}, which ${fill.from === "sources" ? "no quote" : "the facts do not"} contain${fill.from === "sources" ? "s" : ""}` };
  }
  for (const m of all.matchAll(/['"‘“`]([^'"’”`\n]{3,80})['"’”`]/g)) {
    const q = m[1]!.trim();
    if (/[a-z]/i.test(q) && !norm(facts).includes(norm(q))) return { problem: `names "${q}", which is not in the ${fill.from === "sources" ? "sources" : "facts"}` };
  }
  for (const m of all.matchAll(/(?:^|[\s(])(\/[A-Za-z0-9_\-/:{}.]+)/g)) {
    const p = m[1]!.replace(/[.)]+$/, "");
    if (p.length > 1 && !facts.toLowerCase().includes(p.toLowerCase())) return { problem: `names ${p}, which is not in the facts` };
  }
  // most of what it says must be in what it was shown
  const said = [...words(all)];
  const base = words(facts);
  const found = said.filter((w) => base.has(w)).length;
  if (said.length >= 6 && found / said.length < 0.5) return { problem: "most of its words are not in the facts (invented content?)" };

  const linked = cited && cite ? text.map((t, i) => withLinks(t, cited![i]!, cite)) : text;
  const body = fill.format === "list" ? linked.map((t) => `- ${t}`).join("\n") : linked.join(" ");
  const note =
    fill.from === "sources"
      ? `_From the sources: ${quotes.map((q) => `"${q.replace(/\s+/g, " ").slice(0, 200)}"`).join(" · ")}_`
      : `_Written by a model from ${fill.from === "code" ? "the repository's config files and the KB" : "the KB"}${cited ? "; each statement links to what it comes from" : ""}. Check it before approving._`;
  return { text: `${body}\n\n${note}` };
}

/** A sentence with links to the pages (technical readers: also the files) it comes from, before its full stop. */
function withLinks(s: string, labels: string[], cite: Citing): string {
  const dir = path.posix.dirname(cite.from);
  const links = [...new Set(labels)]
    .map((l) => cite.refs.get(l)!)
    .map((r) => ("node" in r ? `[${r.node.fm.title.replace(/[[\]|]/g, "")}](${path.posix.relative(dir, r.node.path)})` : cite.audience === "technical" ? `\`${r.file}\`` : undefined))
    .filter((x, i, a): x is string => !!x && a.indexOf(x) === i)
    .slice(0, 3);
  if (!links.length) return s;
  const m = s.match(/^([\s\S]*?)([.!?:;]*)$/)!;
  return `${m[1]} (${links.join(", ")})${m[2]}`;
}

function parseJson(raw: string): Record<string, unknown> | undefined {
  const t = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return undefined;
  try {
    const j = JSON.parse(t.slice(a, b + 1));
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const norm = (s: string) => s.toLowerCase().replace(/[‘’“”"'`´]/g, "").replace(/\s+/g, " ");

function shortMissing(s: string) {
  const t = s.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  return (t.charAt(0).toLowerCase() + t.slice(1)).slice(0, 200);
}

function hash(s: string) {
  return createHash("sha256").update(s).digest("hex").slice(0, 16);
}

function readStamped(body: string, block: string, heading: string): { inputs: string; out: string; text: string } | "human" | undefined {
  const raw = getAutoBlock(body, block);
  if (raw === undefined) return new RegExp(`^## ${heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").test(body) ? "human" : undefined;
  const m = raw.match(new RegExp(`^<!-- kbx:${block} inputs=([0-9a-f]+) out=([0-9a-f]+) -->\\n?`));
  if (!m) return { inputs: "", out: "", text: raw };
  return { inputs: m[1]!, out: m[2]!, text: raw.slice(m[0].length).trim() };
}
