import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { Graph, SCREEN_DIR, loadBookData, screenModel, screens, type Region, type ScreenModel, type ScreenNames } from "@kbx/docs";
import { definePlugin, type DiscoveryContext, type DiscoveryResult } from "../plugin.js";
import { VOICE, readStyle, styleNote, styleProblem, voiceProblem } from "../voice.js";

/**
 * Names in business words for each screen and the parts it is built from (kbx book). The parts themselves, what
 * they are built as and whose they are come from the code and recordings with no model (@kbx/docs screen.ts);
 * the writer only names them so a business reader knows them ("WaitingCard" -> "Documents waiting for you"). Each
 * name is checked: it must be for a part the screen has, short, free of code names and of the words the house
 * style rules out. Names are kept in kb/_screens/names.json; a part a person renamed in the studio keeps theirs.
 */
export const SCREENS_PLUGIN_ID = "discovery.screens";
/** Bump when the prompt changes: names are asked for again. */
export const SCREENS_PROMPT_VERSION = "1";

const SYSTEM = `You name the screens of a software product and the parts each screen is built from, for business readers who have never seen the product.
You get one screen: its current name, and each part with its id, what it is built as (card, table, form, tabs, dialog...), its headings, how the running app showed it when people used it, the actions in it, and the capability it belongs to.
Answer with JSON only: {"screen": "<name of the screen>", "names": {"<part id>": "<name of the part>", ...}}
Rules:
- The screen: at most 5 words, what a person does or sees there ("My documents", "Send a document", "Order details").
- Each part: at most 6 words, what it holds or lets a person do ("Documents waiting for you", "Usage this month", "Order actions"). Prefer the app's own heading or name when it is clear.
- Leave out a part whose current name is already clear.
- Use only the facts given: never add features, data or numbers. No code names, no ids, no routes.

${VOICE.business}`;

const MAX_SCREEN_WORDS = 5;
const MAX_PART_WORDS = 6;
const CODE_LIKE = /[a-z][A-Z]|[_/#<>{}]|\b(PAGE|CMP|ACT|API|FEAT|CAP)-/;

const all = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...all(r.regions)]);

/** The screen and its parts, with what the KB says about each. */
export function screenPrompt(m: ScreenModel): string {
  const lines = all(m.regions).map((r) => {
    const facts = [
      r.patterns.length ? `built as: ${r.patterns.map((p) => p.label).join(", ")}` : "",
      r.seenAs.length ? `seen in the app as: ${r.seenAs.join("; ")}` : "",
      r.actions.length ? `actions: ${r.actions.slice(0, 8).map((a) => `${a.label} (${a.kind})`).join(", ")}` : "",
      r.owner.titles.length ? `belongs to: ${r.owner.titles.join(", ")}` : r.owner.kind === "navigation" ? "navigation" : "",
    ].filter(Boolean);
    return `- ${r.id}: ${r.name}${facts.length ? ` | ${facts.join(" | ")}` : ""}`;
  });
  return `Screen: ${m.title}${m.hub ? " (a hub: parts from several capabilities)" : ""}${m.owners.length ? ` | belongs to: ${m.owners.map((o) => o.title).join(", ")}` : ""}\n\n<parts>\n${lines.join("\n")}\n</parts>\n\nName the screen and its parts now, as JSON.`;
}

/** The model's answer: a name for the screen and for parts it has, each short and in business words; the rest refused with why. */
export function checkScreenNames(raw: string, m: ScreenModel, allowed: string[] = []): { names: Record<string, string>; refused: string[] } {
  const ids = new Set(all(m.regions).map((r) => r.id));
  const a = raw.indexOf("{");
  const z = raw.lastIndexOf("}");
  let j: { screen?: unknown; names?: Record<string, unknown> } = {};
  try {
    if (a < 0 || z <= a) throw new Error("no JSON");
    j = JSON.parse(raw.slice(a, z + 1)) as typeof j;
  } catch {
    return { names: {}, refused: ["the answer is not JSON"] };
  }
  const names: Record<string, string> = {};
  const refused: string[] = [];
  const check = (id: string, v: unknown, max: number) => {
    if (typeof v !== "string" || !v.trim()) return void refused.push(`${id}: empty`);
    const t = v.trim().replace(/\.$/, "");
    if (t.split(/\s+/).length > max) return void refused.push(`${id}: more than ${max} words`);
    if (CODE_LIKE.test(t)) return void refused.push(`${id}: a code name, id or route`);
    const why = voiceProblem(t, "business", allowed);
    if (why) return void refused.push(`${id}: ${why}`);
    names[id] = t;
  };
  if (j.screen !== undefined) check("screen", j.screen, MAX_SCREEN_WORDS);
  for (const [id, v] of Object.entries(j.names ?? {})) {
    if (!ids.has(id)) refused.push(`${id}: not a part of this screen`);
    else check(id, v, MAX_PART_WORDS);
  }
  return { names, refused };
}

export const screensPlugin = definePlugin({
  id: SCREENS_PLUGIN_ID,
  mode: "brownfield",
  description: "names in business words for each screen and its parts (the parts and their owners come from the code and recordings)",
  async discover(ctx: DiscoveryContext): Promise<DiscoveryResult> {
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
      warnings.push("llm.routes.generate is not set: screens and their parts keep the names from the code");
      return { drafts: [], warnings, stats: { screens: 0 } };
    }
    const style = await readStyle(ctx.kb.root);
    const note = styleNote(style);
    const system = note ? `${SYSTEM}\n\n${note}` : SYSTEM;
    const cacheDir = path.join(ctx.workDir, "screens");
    const file = path.join(ctx.kb.root, SCREEN_DIR, "names.json");
    const before: ScreenNames = existsSync(file) ? ((JSON.parse(await readFile(file, "utf8").catch(() => "{}")) as ScreenNames) ?? {}) : {};
    // drawn with the code's names and people's owners: a person's rename is theirs and does not ask for names again
    const edits = Object.fromEntries(Object.entries(book.screens?.edits ?? {}).map(([id, e]) => [id, { owner: e.owner }]));
    const data = { names: {}, edits };
    const models = screens(g)
      .filter((p) => !p.fm.attrs.shell)
      .map((p) => screenModel(g, p.fm.id, { data }))
      .filter((m): m is ScreenModel => !!m && m.regions.length > 0);
    const out: ScreenNames = {};
    let done = 0;
    let named = 0;
    await mapPool(models, concurrencyOf(llm), async (m) => {
      ctx.progress?.(`screens: ${++done}/${models.length} ${m.title}`);
      const prompt = screenPrompt(m);
      const hash = createHash("sha1").update(`${SCREENS_PROMPT_VERSION}\n${cacheId(llm!)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
      if (before[m.screen]?.hash === hash) return void (out[m.screen] = before[m.screen]!);
      // the app's own words may be used as they are: headings, names the running app showed, owners, labels
      const allowed = [m.title, ...m.owners.map((o) => o.title), ...all(m.regions).flatMap((r) => [r.name, ...r.seenAs, ...r.actions.map((a) => a.label)])];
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
          return checkScreenNames(raw, m, allowed);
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
        out[m.screen] = { hash, names: r.names };
      } catch (e) {
        warnings.push(`${m.title}: ${(e as Error).message}`);
        if (before[m.screen]) out[m.screen] = before[m.screen]!;
      }
    });
    await mkdir(path.dirname(file), { recursive: true });
    const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
    return { drafts: [], warnings, stats: { screens: models.length, "names given": named } };
  },
});
