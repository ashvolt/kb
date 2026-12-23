import { readFile } from "node:fs/promises";
import path from "node:path";
import { SUMMARY_PLACEHOLDER, getAutoBlock, setAutoBlock, type KbNode, type KbStore } from "@kbx/spec";
import { concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { audienceOf, glossaryNote, glossaryOf, readStyle, styleProblem, voiceProblem, withVoice, type DocStyle, type GlossaryTerm } from "./voice.js";

const SYSTEM = `You write entries for a software knowledge base.
Write a plain-language summary of ONE item from an application: what it does for the user or the business, who uses it, and anything notable (validation, permissions, side effects) that is visible in the code.
Rules:
- 2 to 4 sentences. No headings, no bullet points, no code.
- Every statement must be directly supported by the code or facts below. Do not infer from what "typical" systems do.
- Mention permissions, roles, validation or confirmations ONLY if the code shown contains them. If none are shown, say nothing about them.
- Do not guess who uses the item (no "business analysts use…"). Do not attribute facts from one item to another.
- If something looks incomplete or inconsistent in the code (e.g. a stub returning null, a form sending empty data), state it plainly; that is valuable.
- When no code is shown (areas, groupings), describe the item only from the facts. Never call it incomplete because code is not shown.
- Use the product's own terms (page names, field names) rather than technical identifiers where possible.
- No guessing words ("likely", "probably", "presumably"): if the code does not show it, leave it out.
- Start directly with the summary: no preamble, no links.`;

/** The summary's writer, in the voice of the page's readers (business pages: no code names; code pages: exact names), in the house style. */
export const summarySystem = (type: KbNode["fm"]["type"], style?: DocStyle) => withVoice(SYSTEM, audienceOf(type), style);

const MAX_SNIPPET_LINES = 120;
/** 2 to 4 sentences fit well inside this; a model that rambles is cut off early (on a CPU a token is ~0.2 s). */
const MAX_ANSWER_TOKENS = 320;
/**
 * Pages whose summary no document shows: a screen's actions are listed by name on its screen, tests by name in
 * their run. Each would cost a model call (half a minute on a laptop) for text nobody reads; `only` still asks.
 */
export const NOT_SUMMARISED = new Set(["Interaction", "TestCase"]);

export interface EnrichReport {
  enriched: string[];
  skipped: string[];
  failed: { id: string; error: string }[];
}

/**
 * Generator step: fill the plain-language Summary of nodes that still have the placeholder.
 * Never overwrites a summary a human wrote (markers removed) or one already generated, unless `force`.
 */
export async function enrichSummaries(opts: {
  store: KbStore;
  repo: string;
  llm: LlmProvider;
  force?: boolean;
  only?: string[];
  onProgress?: (id: string, i: number, total: number) => void;
}): Promise<EnrichReport> {
  const { nodes } = await opts.store.loadAll();
  const report: EnrichReport = { enriched: [], skipped: [], failed: [] };
  const glossary = glossaryOf(nodes);
  const style = await readStyle(opts.store.root);
  const targets = nodes.filter((n) => {
    if (opts.only && !opts.only.includes(n.fm.id)) return false;
    // a source document is not part of the app: the writer would only see its file name and guess
    if (n.fm.type === "Source") return false;
    // the product's vision is the business's to write; from the code a model can only list modules
    if (n.fm.type === "Product") return false;
    if (NOT_SUMMARISED.has(n.fm.type) && !opts.only?.includes(n.fm.id)) return false;
    const s = getAutoBlock(n.body, "summary");
    if (s === undefined) return false; // human owns it
    return opts.force || s === SUMMARY_PLACEHOLDER;
  });

  // pages are independent: split across `concurrency` model instances; each summary is saved when it
  // arrives, so a stopped run keeps the finished ones. Report lists stay in page order.
  let i = 0;
  type Outcome = { id: string; skipped?: true; error?: string };
  const results = await mapPool(targets, concurrencyOf(opts.llm), async (n): Promise<Outcome> => {
    opts.onProgress?.(n.fm.id, ++i, targets.length);
    try {
      const prompt = await buildPrompt(n, opts.repo, glossary);
      const system = summarySystem(n.fm.type, style);
      const audience = audienceOf(n.fm.type);
      let text = cleanSummary(await opts.llm.complete({ system, prompt, maxTokens: MAX_ANSWER_TOKENS }));
      if (!text) return { id: n.fm.id, skipped: true };
      let problem = summaryProblem(text) ?? voiceProblem(text, audience, [n.fm.title]) ?? styleProblem(text, style, [n.fm.title]);
      if (problem) {
        // one repair round: the model sees why its answer was refused (else the same refusal comes back every run)
        const retry = `${prompt}\n\nYour previous answer was refused (${problem}):\n${text.slice(0, 1500)}\n\nWrite the corrected summary now: state only what the code and facts show.`;
        const again = cleanSummary(await opts.llm.complete({ system, prompt: retry, maxTokens: MAX_ANSWER_TOKENS }));
        // code names or a ruled-out word left after the second try: still better than none
        if (again && (!summaryProblem(again) || summaryProblem(text))) text = again;
        problem = text ? summaryProblem(text) : "an empty answer";
      }
      if (problem) return { id: n.fm.id, error: `answer not used: ${problem}` };
      n.body = setAutoBlock(n.body, "summary", text);
      await opts.store.write(n);
      return { id: n.fm.id };
    } catch (e) {
      return { id: n.fm.id, error: (e as Error).message };
    }
  });
  for (const r of results) {
    if (r.skipped) report.skipped.push(r.id);
    else if (r.error !== undefined) report.failed.push({ id: r.id, error: r.error });
    else report.enriched.push(r.id);
  }
  return report;
}

/** Drop what small models wrap around the summary: a label or preamble, markdown links (kept as plain text). */
export function cleanSummary(text: string): string {
  return text
    .trim()
    .replace(/^(here is|here's|below is)\b[^:\n]{0,80}:\s*/i, "")
    .replace(/^\**\s*summary\s*\**\s*:?\**\s*/i, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim();
}

/** Deterministic shape check of a generated summary: junk never replaces the placeholder. */
export function summaryProblem(text: string): string | undefined {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (/```|^\s*[{[<]/.test(text)) return "code or JSON instead of prose";
  if (/^\s*#|^\s*[-*•]\s|^\s*\d+\.\s/m.test(text)) return "headings or a list instead of 2 to 4 sentences";
  if (/\b(as an ai|i cannot|i can't|i'm sorry|i am unable|language model)\b/i.test(text)) return "a refusal or a note about the model";
  const guess = text.match(/\b(likely|probably|presumably|possibly|perhaps|typically|it seems|appears to be)\b/i);
  if (guess) return `guesses ("${guess[0]}") instead of stating what the code shows`;
  if (words < 8) return `too short (${words} words)`;
  if (words > 220) return `too long (${words} words)`;
  if (!/[.!?)"'’”*_`]$/.test(text.trim())) return "cut off mid-sentence";
  return undefined;
}

async function buildPrompt(n: KbNode, repo: string, glossary: GlossaryTerm[] = []): Promise<string> {
  // endpoints: show the path as the code writes it (/orders/:id), not the normalised id form (/orders/:param)
  const { path: norm, rawPath } = n.fm.attrs as { path?: unknown; rawPath?: unknown };
  const asWritten = (s: string) => (typeof norm === "string" && typeof rawPath === "string" && norm ? s.split(norm).join(rawPath) : s);
  const parts = [
    `Item type: ${n.fm.type}`,
    `Title: ${asWritten(n.fm.title)}`,
    `Facts:\n${asWritten(getAutoBlock(n.body, "details") ?? "")}`,
  ];
  for (const ref of n.fm.evidence.code.slice(0, 3)) {
    const m = ref.match(/^(.*)#L(\d+)-L(\d+)$/);
    if (!m) continue;
    const [, file, a, b] = m;
    const src = await readFile(path.join(repo, file!), "utf8").catch(() => undefined);
    if (!src) continue;
    const start = Number(a) - 1;
    const end = Math.min(Number(b), start + MAX_SNIPPET_LINES);
    parts.push(`Code from ${file} lines ${a}-${end}:\n\`\`\`\n${src.split(/\r?\n/).slice(start, end).join("\n")}\n\`\`\``);
  }
  const words = glossaryNote(parts.join("\n"), glossary);
  if (words) parts.push(words);
  parts.push("Write the summary now.");
  return parts.join("\n\n");
}
