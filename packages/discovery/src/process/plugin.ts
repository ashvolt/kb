import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { Graph, PROCESS_DIR, loadBookData, processModel, type ProcessBox, type ProcessModel, type ProcessNames } from "@kbx/docs";
import { definePlugin, type DiscoveryContext, type DiscoveryResult } from "../plugin.js";
import { VOICE, readStyle, styleNote, styleProblem, voiceProblem } from "../voice.js";

/**
 * Names in business words for the boxes of each feature's process diagram (kbx book). The diagram itself is
 * drawn without a model, from the code and the recordings (@kbx/docs process.ts); the writer only renames its
 * boxes so a business reader follows them ("Clicks “btnSubmit”" → "Sends the order for approval"). Each name is
 * checked: it must be for a box the diagram has, short, free of code names and of the words the house style
 * rules out. Names are kept in kb/_process/names.json; a box a person renamed in the studio keeps their name.
 */
export const PROCESS_PLUGIN_ID = "discovery.process";
/** Bump when the prompt changes: names are asked for again. */
export const PROCESS_PROMPT_VERSION = "1";

export interface ProcessPluginOptions {
  /** Most boxes drawn (default 24). */
  maxBoxes?: number;
}

const SYSTEM = `You name the steps of a business process diagram of a software product, for business readers.
You get the boxes of one feature's diagram: each with its id, its kind (action: what a person does; system: what the product does; decision; outcome: how the process ends; object: a business object it changes) and its current name, with facts about it.
Answer with JSON only: {"names": {"<box id>": "<new name>", ...}}
Rules:
- A name per box you can say better; leave out a box whose name is already clear.
- At most 8 words. Actions: what the person does, starting with a verb ("Asks to cancel the order"). System: what the product does ("Saves the cancellation"). Decisions: a short question ending with "?" ("Order not shipped yet?"). Outcomes: how it ends ("Order cancelled, money returned", "Cancellation refused: already shipped"). Objects: the business object and its new state ("Order: cancelled").
- Keep the meaning: use only the facts given. Never add steps, rules or numbers.

${VOICE.business}`;

const MAX_WORDS = 8;

/** The boxes a model may name, with what the KB says about each. */
function namingPrompt(m: ProcessModel, g: Graph): string {
  const lines = m.boxes
    .filter((b) => b.kind !== "start" && b.kind !== "end")
    .map((b) => {
      const ref = b.ref ? g.byId.get(b.ref) : undefined;
      const summary = ref ? (ref.body.match(/<!-- kbx:auto:summary -->\n([\s\S]*?)\n<!-- \/kbx:auto:summary -->/)?.[1] ?? "").trim().split("\n")[0]!.slice(0, 200) : "";
      return `- ${b.id} (${b.kind}): ${b.label.replace(/<br\/>.*$/, "")}${ref ? ` | page: ${ref.fm.title}` : ""}${summary ? ` | ${summary}` : ""}`;
    });
  return `Feature: ${m.title}\n\n<boxes>\n${lines.join("\n")}\n</boxes>\n\nName the boxes now, as JSON.`;
}

/** The model's answer: names for boxes it has, each short and in business words; the rest refused with why. */
export function checkNames(raw: string, boxes: ProcessBox[], allowed: string[] = []): { names: Record<string, string>; refused: string[] } {
  const ids = new Set(boxes.filter((b) => b.kind !== "start" && b.kind !== "end").map((b) => b.id));
  const a = raw.indexOf("{");
  const z = raw.lastIndexOf("}");
  let j: { names?: Record<string, unknown> } = {};
  try {
    if (a < 0 || z <= a) throw new Error("no JSON");
    j = JSON.parse(raw.slice(a, z + 1)) as typeof j;
  } catch {
    return { names: {}, refused: ["the answer is not JSON"] };
  }
  const names: Record<string, string> = {};
  const refused: string[] = [];
  for (const [id, v] of Object.entries(j.names ?? {})) {
    if (!ids.has(id)) refused.push(`${id}: not a box of this diagram`);
    else if (typeof v !== "string" || !v.trim()) refused.push(`${id}: empty`);
    else if (v.trim().split(/\s+/).length > MAX_WORDS) refused.push(`${id}: more than ${MAX_WORDS} words`);
    else {
      const why = voiceProblem(v, "business", allowed);
      if (why) refused.push(`${id}: ${why}`);
      else names[id] = v.trim().replace(/\.$/, "");
    }
  }
  return { names, refused };
}

export const processPlugin = definePlugin({
  id: PROCESS_PLUGIN_ID,
  mode: "brownfield",
  description: "names in business words for the boxes of each feature's process diagram (the diagram is drawn from the code and recordings)",
  async discover(ctx: DiscoveryContext): Promise<DiscoveryResult> {
    const o = ctx.options as ProcessPluginOptions;
    const warnings: string[] = [];
    const { nodes } = await ctx.kb.loadAll();
    const g = new Graph(nodes);
    const book = await loadBookData(ctx.kb.root);
    let llm: LlmProvider | undefined;
    try {
      llm = ctx.llm?.for("generate");
    } catch (e) {
      warnings.push(`no model: ${(e as Error).message}`);
    }
    if (!llm) {
      warnings.push("llm.routes.generate is not set: the process diagrams keep the names from the code");
      return { drafts: [], warnings, stats: { features: 0 } };
    }
    const style = await readStyle(ctx.kb.root);
    const note = styleNote(style);
    const system = note ? `${SYSTEM}\n\n${note}` : SYSTEM;
    const cacheDir = path.join(ctx.workDir, "process");
    const file = path.join(ctx.kb.root, PROCESS_DIR, "names.json");
    const before: ProcessNames = existsSync(file) ? ((JSON.parse(await readFile(file, "utf8").catch(() => "{}")) as ProcessNames) ?? {}) : {};
    // drawn without the model's names, so the names are asked for what the code and recordings show
    const data = { edits: book.process?.edits ?? {}, names: {} };
    const models = g
      .select("Feature")
      .map((f) => processModel(g, f.fm.id, { data, claims: book.understanding?.workflows, maxBoxes: o.maxBoxes }))
      .filter((m): m is ProcessModel => !!m);
    const out: ProcessNames = {};
    let done = 0;
    let named = 0;
    await mapPool(models, concurrencyOf(llm), async (m) => {
      ctx.progress?.(`process: ${++done}/${models.length} ${m.title}`);
      const prompt = namingPrompt(m, g);
      const hash = createHash("sha1").update(`${PROCESS_PROMPT_VERSION}\n${cacheId(llm!)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
      if (before[m.feature]?.hash === hash) return void (out[m.feature] = before[m.feature]!);
      const allowed = [m.title, ...m.boxes.map((b) => b.ref && g.byId.get(b.ref)?.fm.title).filter((x): x is string => !!x)];
      try {
        const ask = async (p: string) => {
          const key = createHash("sha1").update(`${hash}\n${p}`).digest("hex").slice(0, 20);
          const cached = path.join(cacheDir, `${key}.txt`);
          let raw = await readFile(cached, "utf8").catch(() => undefined);
          if (raw === undefined) {
            raw = await llm!.complete({ system, prompt: p, maxTokens: 900 });
            await mkdir(cacheDir, { recursive: true });
            await writeFile(cached, raw);
          }
          return checkNames(raw, m.boxes, allowed);
        };
        let r = await ask(prompt);
        const ruled = Object.entries(r.names).map(([id, v]) => [id, styleProblem(v, style, allowed)] as const).filter(([, why]) => why);
        if (r.refused.length || ruled.length) {
          const why = [...r.refused, ...ruled.map(([id, w]) => `${id}: ${w}`)].slice(0, 6).join("; ");
          const second = await ask(`${prompt}\n\nSome names were refused (${why}). Answer again with the corrected names, as JSON.`);
          r = { names: { ...Object.fromEntries(Object.entries(r.names).filter(([id]) => !ruled.some(([x]) => x === id))), ...second.names }, refused: second.refused };
        }
        if (r.refused.length) warnings.push(`${m.title}: ${r.refused.length} name(s) not used (${r.refused[0]})`);
        named += Object.keys(r.names).length;
        out[m.feature] = { hash, names: r.names };
      } catch (e) {
        warnings.push(`${m.title}: ${(e as Error).message}`);
        if (before[m.feature]) out[m.feature] = before[m.feature]!;
      }
    });
    await mkdir(path.dirname(file), { recursive: true });
    const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
    return { drafts: [], warnings, stats: { features: models.length, "boxes named": named } };
  },
});
