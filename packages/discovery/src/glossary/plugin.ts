import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getAutoBlock, makeId, type KbNode, type NodeDraft } from "@kbx/spec";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { definePlugin, type DiscoveryContext, type DiscoveryResult } from "../plugin.js";
import { VOICE, readStyle, styleNote, voiceProblem } from "../voice.js";

/**
 * The product's glossary: the words of the domain, each defined in one or two plain sentences for people new
 * to it. The words are found without a model: the data the application keeps (its tables, by name) and the
 * roles people have. The writer defines each from what the KB shows about it (fields, the screens and features
 * that use it, what the summaries say). Terms people wrote (kbx ask, the interview, the studio) are theirs:
 * never written over, and not asked again.
 */
export const GLOSSARY_PLUGIN_ID = "discovery.glossary";
/** Bump when the prompt changes: invalidates the cache. */
export const GLOSSARY_PROMPT_VERSION = "1";

export interface GlossaryOptions {
  /** At most this many words, the most used first (default 60). */
  max?: number;
  /** Words never put in the glossary (case ignored). */
  skip?: string[];
}

/** Words of the machinery, not of the business: never a glossary entry. */
const NOT_DOMAIN = new Set(
  "session sessions token tokens verification token migration migrations cache lock locks job jobs queue queues log logs setting settings config configuration metadata counter sequence schema version versions temp test tests example examples item items record records data key keys value values".split(" "),
);

/** The last word of a name that is machinery: "Password reset token", "User session". */
const MACHINERY = new Set("token tokens session sessions migration migrations cache lock locks".split(" "));

const SYSTEM = `You write one entry of the glossary of a software product: one word of its domain, and what it means in this product.
You get what the product's knowledge base shows about the word: the data the application keeps under it, the screens and features that use it, and what their descriptions say.
Answer with JSON only, one of:
{"definition": "...", "synonyms": ["..."]}
{"missing": "..."}    when the facts do not show what the word means in this product
Rules:
- definition: 1 or 2 sentences, at most 45 words. What it is in this product and what people do with it. Start with what it is ("A request to sign one or more documents ..."), not with the word itself.
- synonyms: other words the facts use for the same thing; may be empty.
- Use only the facts given. Never invent rules, numbers or uses. No guessing words (likely, probably, typically).

${VOICE.business}`;

const GUESS = /\b(likely|probably|presumably|possibly|perhaps|typically|it seems|appears to be|might be|could be)\b/i;
const REFUSAL = /\b(as an ai|i cannot|i can't|i'm sorry|i am unable|language model)\b/i;

export interface TermCandidate {
  title: string;
  /** The page the word comes from (an entity or a role). */
  from: KbNode;
  /** How many pages use it: the most used are kept first. */
  uses: number;
  facts: string;
}

/** "DocumentAuditLog", "document_audit_log" → "Document audit log". */
export function humanize(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean);
  return words.map((w, i) => (i === 0 ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase())).join(" ");
}

const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";
const BUSINESS_TEXT = new Set(["Capability", "Feature", "UserFlow", "Page", "Role", "BusinessRule"]);

/** The words of the domain and what the KB shows about each, without a model. */
export function termCandidates(nodes: KbNode[], o: GlossaryOptions = {}): TermCandidate[] {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const skip = new Set((o.skip ?? []).map((s) => s.toLowerCase()));
  const into = new Map<string, Set<string>>();
  const link = (from: string, to: string) => (into.get(to) ?? into.set(to, new Set()).get(to)!).add(from);
  for (const n of nodes) for (const ids of Object.values(n.fm.edges)) for (const to of ids ?? []) link(n.fm.id, to);
  // who uses a node, two steps out (a table ← its API ← the screen or feature that calls it), by title
  const users = (id: string) => {
    const seen = new Set<string>();
    for (const a of into.get(id) ?? []) {
      seen.add(a);
      for (const b of into.get(a) ?? []) seen.add(b);
    }
    return [...seen].map((x) => byId.get(x)).filter((x): x is KbNode => !!x && live(x));
  };
  const sentences = nodes
    .filter((n) => BUSINESS_TEXT.has(n.fm.type) && live(n))
    .flatMap((n) => (getAutoBlock(n.body, "summary") ?? "").split(/(?<=[.!?])\s+/).filter((s) => s.length > 20 && !s.startsWith("_")).map((s) => ({ n, s })));

  const out = new Map<string, TermCandidate>();
  for (const n of nodes) {
    if (!live(n) || (n.fm.type !== "Entity" && n.fm.type !== "Role")) continue;
    if (n.fm.title.startsWith("_")) continue;
    const title = n.fm.type === "Entity" ? humanize(n.fm.title) : n.fm.title.trim();
    const key = title.toLowerCase();
    // "Password reset token", "User session": machinery named after what it serves
    const last = key.split(" ").pop()!;
    if (!title || NOT_DOMAIN.has(key) || MACHINERY.has(last) || skip.has(key) || out.has(key)) continue;
    const used = users(n.fm.id);
    // what people see: screens, features, workflows (not the code's component names)
    const shown = used.filter((u) => ["Page", "Feature", "Capability", "UserFlow"].includes(u.fm.type));
    const word = new RegExp(`\\b${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`, "i");
    const said = sentences.filter((x) => word.test(x.s)).slice(0, 6);
    const facts: string[] = [];
    if (n.fm.type === "Entity") {
      const fields = ((n.fm.attrs as { fields?: { name?: unknown }[] }).fields ?? []).map((f) => f?.name).filter((x): x is string => typeof x === "string");
      facts.push(`The application keeps data called "${n.fm.title}"${fields.length ? `, with the fields: ${fields.slice(0, 20).join(", ")}` : ""}.`);
    } else facts.push(`"${n.fm.title}" is a role people have in the application.`);
    const own = getAutoBlock(n.body, "summary");
    if (own && !own.startsWith("_")) facts.push(`Its description: ${own.replace(/\s+/g, " ")}`);
    if (shown.length) facts.push(`Used by: ${[...new Set(shown.map((u) => `${u.fm.type === "Page" ? "screen" : u.fm.type.toLowerCase()} "${u.fm.title}"`))].slice(0, 12).join(", ")}.`);
    for (const x of said) facts.push(`The ${x.n.fm.type === "Page" ? "screen" : x.n.fm.type.toLowerCase()} "${x.n.fm.title}" is described so: ${x.s}`);
    out.set(key, { title, from: n, uses: used.length + said.length, facts: facts.join("\n") });
  }
  return [...out.values()].sort((a, b) => b.uses - a.uses || a.title.localeCompare(b.title)).slice(0, o.max ?? 60);
}

export type TermAnswer = { definition: string; synonyms: string[] } | { missing: string } | { problem: string };

/** The writer's answer, checked: plain JSON, a short definition, no guesses; code names are a soft problem. */
export function checkTerm(raw: string, title: string): TermAnswer & { voice?: string } {
  const m = raw.match(/\{[\s\S]*\}/);
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m?.[0] ?? "") as Record<string, unknown>;
  } catch {
    return { problem: "not JSON" };
  }
  if (typeof j.missing === "string" && !j.definition) return { missing: j.missing };
  const definition = typeof j.definition === "string" ? j.definition.replace(/\s+/g, " ").trim() : "";
  const synonyms = Array.isArray(j.synonyms) ? [...new Set(j.synonyms.filter((s): s is string => typeof s === "string" && !!s.trim() && s.trim().toLowerCase() !== title.toLowerCase()).map((s) => s.trim()))].slice(0, 5) : [];
  if (!definition) return { problem: "no definition" };
  const words = definition.split(" ").length;
  if (words > 70) return { problem: `too long (${words} words; at most 45)` };
  if (words < 5) return { problem: `too short (${words} words)` };
  if (REFUSAL.test(definition)) return { problem: "a refusal or a note about the model" };
  const guess = definition.match(GUESS);
  if (guess) return { problem: `guesses ("${guess[0]}") instead of what the facts show` };
  const voice = voiceProblem(definition, "business", [title, ...synonyms]);
  return { definition, synonyms, ...(voice ? { voice } : {}) };
}

export const glossaryPlugin = definePlugin({
  id: GLOSSARY_PLUGIN_ID,
  mode: "brownfield",
  description: "the product's glossary: the words of its domain (its data and roles), each defined in plain words from what the KB shows",
  async discover(ctx: DiscoveryContext): Promise<DiscoveryResult> {
    const o = ctx.options as GlossaryOptions;
    const warnings: string[] = [];
    const { nodes } = await ctx.kb.loadAll();
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    // words people defined (documents, the interview, the studio) are theirs
    const people = nodes.filter((n) => n.fm.type === "Term" && n.fm.origin !== GLOSSARY_PLUGIN_ID);
    const theirs = new Set(people.flatMap((n) => [n.fm.title.toLowerCase(), n.fm.id]));
    const candidates = termCandidates(nodes, o).filter((c) => !theirs.has(c.title.toLowerCase()) && !theirs.has(makeId("Term", c.title)));

    let llm: LlmProvider | undefined;
    try {
      llm = ctx.llm?.for("generate");
    } catch (e) {
      warnings.push(`no model: ${(e as Error).message}`);
    }
    if (!llm) warnings.push("llm.routes.generate is not set: no new glossary words are defined; those defined before are kept");

    const dir = path.join(ctx.workDir, "glossary");
    const style = styleNote(await readStyle(ctx.kb.root));
    const system = style ? `${SYSTEM}\n\n${style}` : SYSTEM;
    let done = 0;
    let missing = 0;
    const drafts: NodeDraft[] = [];
    const results = await mapPool(candidates, llm ? concurrencyOf(llm) : 1, async (c) => {
      ctx.progress?.(`glossary: ${++done}/${candidates.length} ${c.title}`);
      const id = makeId("Term", c.title);
      const before = byId.get(id);
      const kept = (): NodeDraft | undefined => {
        // no model, or its answer was refused: what was defined before stays as it is
        const def = before && before.fm.origin === GLOSSARY_PLUGIN_ID ? getAutoBlock(before.body, "summary") : undefined;
        if (!def || def.startsWith("_")) return undefined;
        return draftOf(c, id, def, ((before!.fm.attrs as { synonyms?: string[] }).synonyms ?? []));
      };
      if (!llm) return kept();
      const prompt = `Word: ${c.title}\n\n<facts>\n${c.facts}\n</facts>\n\nWrite the glossary entry now, as JSON.`;
      try {
        let r = await cached(llm, system, prompt, dir, c.title);
        if ("problem" in r || r.voice) {
          const why = "problem" in r ? r.problem : r.voice!;
          const again = `${prompt}\n\nYour previous answer was refused (${why}). Write the corrected answer now, as JSON.`;
          const second = await cached(llm, system, again, dir, c.title);
          // code names left after the second try: the definition is still used
          if (!("problem" in second) || "problem" in r) r = second;
        }
        if ("missing" in r) {
          missing++;
          return undefined;
        }
        if ("problem" in r) {
          warnings.push(`${c.title}: answer not used (${r.problem})`);
          return kept();
        }
        return draftOf(c, id, r.definition, r.synonyms);
      } catch (e) {
        warnings.push(`${c.title}: ${(e as Error).message}`);
        return kept();
      }
    });
    for (const d of results) if (d) drafts.push(d);
    return { drafts, warnings, stats: { words: candidates.length, defined: drafts.length, "not shown by the KB": missing, "yours (kept)": people.length } };
  },
});

function draftOf(c: TermCandidate, id: string, definition: string, synonyms: string[]): NodeDraft {
  return {
    id,
    type: "Term",
    title: c.title,
    attrs: { ...(synonyms.length ? { synonyms } : {}), from: c.from.fm.type === "Entity" ? "data" : "role" },
    edges: { traces_to: [c.from.fm.id] },
    evidence: { code: c.from.fm.evidence.code.slice(0, 2) },
    blocks: { summary: { heading: "Summary", content: definition } },
    fingerprint: createHash("sha1").update(`${c.title}\n${definition}`).digest("hex").slice(0, 16),
  };
}

async function cached(llm: LlmProvider, system: string, prompt: string, dir: string, title: string): Promise<ReturnType<typeof checkTerm>> {
  const key = createHash("sha1").update(`${GLOSSARY_PROMPT_VERSION}\n${cacheId(llm)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `${key}.txt`);
  let raw = await readFile(file, "utf8").catch(() => undefined);
  if (raw === undefined) {
    raw = await llm.complete({ system, prompt, maxTokens: 400 });
    await mkdir(dir, { recursive: true });
    await writeFile(file, raw);
  }
  return checkTerm(raw, title);
}
