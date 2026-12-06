import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LlmProvider } from "@kbx/llm";

/** Node types intake may propose. Everything else (pages, APIs, code) comes from brownfield discovery. */
export const INTAKE_TYPES = [
  "Capability",
  "Feature",
  "UserFlow",
  "Requirement",
  "BusinessRule",
  "AcceptanceCriteria",
  "NFR",
  "Persona",
  "Role",
  "Stakeholder",
  "Term",
  "Integration",
] as const;
export type IntakeType = (typeof INTAKE_TYPES)[number];

export interface ExtractedItem {
  type: IntakeType;
  title: string;
  description: string;
  /** Title of the item this belongs to (feature -> capability, rule -> feature, …). */
  parent?: string;
  /** Verbatim sentence from the source that supports the item. */
  quote: string;
}

export interface Extraction {
  items: ExtractedItem[];
  questions: string[];
}

/** Bump when the prompt changes: invalidates the extraction cache. */
export const PROMPT_VERSION = "intake-1";

const SYSTEM = `You turn business documents and meeting transcripts into a structured knowledge base for a software product.
Extract ONLY what the text states. Never invent features, rules, numbers, roles or systems.
Every item MUST include "quote": a sentence copied EXACTLY, word for word, from the text, that supports it. Items without an exact supporting quote will be discarded.

Item types:
- Capability: a broad business ability ("Order management").
- Feature: something users can do in the product ("Cancel an order"). parent = its Capability title, if any.
- UserFlow: a sequence of steps a user goes through. parent = Feature title.
- Requirement: a "must/shall/should" statement. parent = Feature title, if any.
- BusinessRule: a constraint or policy ("Orders over 1000 EUR need approval"). parent = Feature title.
- AcceptanceCriteria: a testable condition ("Given…when…then", "it is done when…"). parent = Feature or Requirement title.
- NFR: performance, availability, security, compliance, usability targets.
- Persona / Role / Stakeholder: people or groups (users, admins, finance team, sponsors).
- Term: domain vocabulary that needs a definition.
- Integration: an external system the product talks to.

Rules:
- Titles: short, plain language, sentence case, no IDs. Features start with a verb ("Export orders to CSV").
- description: 1-3 plain sentences a business reader understands, faithful to the text.
- parent must be the exact title of another item you return (or omit it).
- questions: things the text leaves open or contradicts (decisions not made, missing numbers, conflicts).
- If the text has nothing relevant, return {"items": [], "questions": []}.

Answer with JSON only:
{"items":[{"type":"Feature","title":"…","description":"…","parent":"…","quote":"…"}],"questions":["…"]}`;

export async function extractChunk(llm: LlmProvider, chunk: string, ctx: { source: string; cacheDir: string }): Promise<Extraction> {
  const key = createHash("sha1").update(`${PROMPT_VERSION}\n${llm.name}\n${chunk}`).digest("hex").slice(0, 20);
  const cacheFile = path.join(ctx.cacheDir, `${key}.json`);
  const cached = await readFile(cacheFile, "utf8").catch(() => undefined);
  if (cached) return JSON.parse(cached) as Extraction;

  const raw = await llm.complete({ system: SYSTEM, prompt: `Source: ${ctx.source}\n\n<text>\n${chunk}\n</text>`, maxTokens: 8000 });
  const parsed = parseExtraction(raw);
  await mkdir(ctx.cacheDir, { recursive: true });
  await writeFile(cacheFile, JSON.stringify(parsed, null, 2));
  return parsed;
}

const REPAIR = `You check items that were extracted from a text. For each numbered item, copy ONE sentence from the text, exactly word for word, that states it.
If the text does not state the item, answer null for it. Never write a sentence that is not in the text.
Answer with JSON only, one entry per item, in order: {"quotes":["…", null]}`;

/**
 * Second chance for items whose quote is missing or not in the text: small models often leave the
 * quote empty or paraphrase it. They are asked once for the exact sentence; the caller checks the
 * answer again, so a made-up quote still fails.
 */
export async function repairQuotes(llm: LlmProvider, chunk: string, items: ExtractedItem[], ctx: { cacheDir: string }): Promise<(string | undefined)[]> {
  if (!items.length) return [];
  const list = items.map((x, i) => `${i + 1}. ${x.type}: ${x.title}${x.description ? ` (${x.description})` : ""}`).join("\n");
  const key = createHash("sha1").update(`repair-1\n${llm.name}\n${chunk}\n${list}`).digest("hex").slice(0, 20);
  const cacheFile = path.join(ctx.cacheDir, `repair-${key}.json`);
  const cached = await readFile(cacheFile, "utf8").catch(() => undefined);
  let quotes: unknown;
  if (cached) quotes = JSON.parse(cached);
  else {
    const raw = await llm.complete({ system: REPAIR, prompt: `<text>\n${chunk}\n</text>\n\nItems:\n${list}`, maxTokens: 2000 });
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    try {
      quotes = (JSON.parse(raw.slice(start, end + 1)) as { quotes?: unknown }).quotes;
    } catch {
      quotes = [];
    }
    await mkdir(ctx.cacheDir, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(quotes ?? []));
  }
  const arr = Array.isArray(quotes) ? quotes : [];
  return items.map((_, i) => (typeof arr[i] === "string" && arr[i].trim() ? (arr[i] as string).trim() : undefined));
}

/** Lenient JSON parsing: models wrap JSON in prose or code fences. Malformed items are dropped. */
export function parseExtraction(raw: string): Extraction {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) return { items: [], questions: [] };
  let j: { items?: unknown; questions?: unknown };
  try {
    j = JSON.parse(raw.slice(start, end + 1)) as typeof j;
  } catch {
    return { items: [], questions: [] };
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const items = (Array.isArray(j.items) ? j.items : [])
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({
      type: str(x.type) as IntakeType,
      title: str(x.title),
      description: str(x.description),
      parent: str(x.parent) || undefined,
      quote: str(x.quote),
    }))
    .filter((x) => (INTAKE_TYPES as readonly string[]).includes(x.type) && x.title);
  const questions = (Array.isArray(j.questions) ? j.questions : []).map(str).filter(Boolean);
  return { items, questions };
}

// ---------------------------------------------------------------- discriminator: is it grounded?

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’“”"'`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * How well a quote is supported by the source text, 0..1.
 * 1 = verbatim (ignoring case/punctuation); otherwise the share of the quote's words that occur,
 * in order, within a window of the source of similar length. Short or missing quotes score 0.
 */
export function quoteSupport(quote: string, source: string): number {
  const q = norm(quote);
  const words = q.split(" ").filter(Boolean);
  if (words.length < 4) return 0;
  const s = norm(source);
  if (s.includes(q)) return 1;
  const sw = s.split(" ");
  const want = new Set(words);
  let best = 0;
  const span = Math.ceil(words.length * 1.5);
  for (let i = 0; i < sw.length; i++) {
    if (!want.has(sw[i]!)) continue;
    // in-order match of quote words inside the window; a word the source lacks is skipped, not fatal
    const stop = Math.min(sw.length, i + span);
    let pos = i;
    let hit = 0;
    for (const w of words) {
      for (let j = pos; j < stop; j++)
        if (sw[j] === w) {
          hit++;
          pos = j + 1;
          break;
        }
    }
    best = Math.max(best, hit / words.length);
    if (best === 1) break;
  }
  return best;
}
