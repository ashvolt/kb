import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheId, type LlmProvider } from "@kbx/llm";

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
  "Objective",
  "Kpi",
  "Risk",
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
export const PROMPT_VERSION = "intake-3";

/** Item types that state what the product must do; an undecided point must never become one. */
const DECIDED_TYPES = new Set<IntakeType>(["Feature", "UserFlow", "Requirement", "BusinessRule", "AcceptanceCriteria", "NFR"]);

/**
 * True when the supporting sentence is an open question or an undecided point ("We still need to decide
 * who approves refunds."), so the item is not a requirement. Deterministic, applied after the model.
 */
export function isOpenDecision(item: Pick<ExtractedItem, "type" | "quote">): boolean {
  if (!DECIDED_TYPES.has(item.type)) return false;
  const q = item.quote.trim();
  return (
    /\?["'”’)]*$/.test(q) ||
    /\b(need to (decide|agree|confirm|clarify|check)|have to (decide|agree)|not (yet )?(decided|agreed|confirmed)|undecided|to be (decided|confirmed|defined|agreed)|tbd|tbc|open question|yet to (decide|agree)|haven'?t (decided|agreed)|unclear (who|whether|if|how|what))\b/i.test(q)
  );
}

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
- Role: a kind of user of the product (customers, administrators, warehouse staff, operations manager).
- Stakeholder: a person or group with an interest who may not use the product (finance team, sponsors).
- Persona: a described archetype of a user, only when the text describes one.
- Term: domain vocabulary that needs a definition.
- Integration: an external system the product talks to.
- Objective: a business outcome the product is meant to achieve ("Reduce order processing time"). parent = Capability title, if any.
- Kpi: a measure of success with a number or target ("Average time to submit a request from 12 to 3 minutes"). parent = Objective title, if any.
- Risk: something that may go wrong for the project or product, as the text states it. parent = Capability title, if any.

Rules:
- Titles: short, plain language, sentence case, no IDs. Features start with a verb ("Export orders to CSV").
- description: 1-3 plain sentences a business reader understands, faithful to the text.
- parent must be the exact title of another item you return (or omit it).
- People: return EVERY person, role or group the text names as its own Role or Stakeholder item, even when they also appear inside a feature or rule. Title = the role in plural or as named ("Customers", "Finance team").
- questions: things the text leaves open or contradicts (decisions not made, missing numbers, conflicts). A decision that is still open ("we still need to decide who…") goes ONLY in questions, never as a Requirement, BusinessRule or Feature.
- If the text has nothing relevant, return {"items": [], "questions": []}.

Answer with JSON only:
{"items":[{"type":"Feature","title":"…","description":"…","parent":"…","quote":"…"}],"questions":["…"]}`;

export async function extractChunk(llm: LlmProvider, chunk: string, ctx: { source: string; cacheDir: string }): Promise<Extraction> {
  const key = createHash("sha1").update(`${PROMPT_VERSION}\n${cacheId(llm)}\n${chunk}`).digest("hex").slice(0, 20);
  const cacheFile = path.join(ctx.cacheDir, `${key}.json`);
  const cached = await readFile(cacheFile, "utf8").catch(() => undefined);
  if (cached) return JSON.parse(cached) as Extraction;

  const raw = await llm.complete({ system: SYSTEM, prompt: `Source: ${ctx.source}\n\n<text>\n${chunk}\n</text>`, maxTokens: 4000 }); // a full extraction needs far less; caps a rambling model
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
  const key = createHash("sha1").update(`repair-1\n${cacheId(llm)}\n${chunk}\n${list}`).digest("hex").slice(0, 20);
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

/** "Capability: Capability: Order management" -> "Order management" (small models repeat the type in the title). */
const TYPE_PREFIX = new RegExp(`^(?:\\s*(?:${INTAKE_TYPES.join("|")})\\s*:)+`, "i");

/** Lenient JSON parsing: models wrap JSON in prose or code fences. Malformed items are dropped. */
export function parseExtraction(raw: string): Extraction {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const items = jsonList(raw, "items")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({
      type: str(x.type) as IntakeType,
      title: str(x.title).replace(TYPE_PREFIX, "").trim(),
      description: str(x.description),
      parent: str(x.parent) || undefined,
      quote: str(x.quote),
    }))
    .filter((x) => (INTAKE_TYPES as readonly string[]).includes(x.type) && x.title);
  const questions = jsonList(raw, "questions").map(str).filter(Boolean);
  return { items, questions: [...new Set(questions)] };
}

/**
 * The list under `key` in a model's JSON answer, tolerating what small models do: prose or code fences
 * around the JSON, the key repeated ({"items":[…],"items":[]}, where JSON.parse would keep only the last,
 * empty one), or a broken object around a list that is itself fine.
 */
export function jsonList(raw: string, key: string): unknown[] {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return [];
  const body = text.slice(start, end + 1);
  const found = arraysUnder(body, key);
  let parsed: unknown;
  try {
    parsed = (JSON.parse(body) as Record<string, unknown>)[key];
  } catch {
    return found.flat();
  }
  if (found.length > 1) return found.flat();
  return Array.isArray(parsed) ? parsed : [];
}

/** Every JSON array that follows `"key":` in the text, parsed; arrays that do not parse are skipped. */
function arraysUnder(text: string, key: string): unknown[][] {
  const out: unknown[][] = [];
  const re = new RegExp(`"${key}"\\s*:\\s*\\[`, "g");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let inStr = false;
    for (let i = open; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (ch === "\\") i++;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === "[" || ch === "{") depth++;
      else if (ch === "]" || ch === "}") {
        if (--depth === 0) {
          try {
            const v = JSON.parse(text.slice(open, i + 1)) as unknown;
            if (Array.isArray(v)) out.push(v);
          } catch {
            /* skip */
          }
          re.lastIndex = i + 1;
          break;
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- discriminator: is it grounded?

/** Words that carry no topic in a question ("Who will decide…?"). */
const QUESTION_FILLER = new Set(
  "what which when where whom whose will would should could must need needs still decide decided decision responsible about there their they this that with from have does into been being whether clarify confirm".split(" "),
);

/** "Priya (Product): We still need to decide…" -> "We still need to decide…" (transcript speaker labels). */
export function cleanQuestion(q: string): string {
  return q.replace(/^\s*[A-Z][\w .'-]{0,30}(\([^)]{0,30}\))?\s*:\s+/, "").trim();
}

/**
 * A question is about the text when most of its topic words (4+ letters, not filler) occur in it.
 * Models also ask about things the text never mentions; those questions are dropped.
 */
export function questionGrounded(question: string, source: string): boolean {
  const words = [...new Set(norm(question).split(" ").filter((w) => w.length >= 4 && !QUESTION_FILLER.has(w)))];
  if (!words.length) return false;
  const text = ` ${norm(source)} `;
  // "refunds" matches "refund", "approves" matches "approve"
  const found = words.filter((w) => text.includes(` ${w}`) || text.includes(` ${w.replace(/(es|s)$/, "")}`));
  return found.length / words.length >= 0.6;
}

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
