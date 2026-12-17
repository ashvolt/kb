import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { findByTitle } from "../titles.js";
import { makeId, nodePath, slugify, stableHash, type EdgeType, type NodeDraft, type NodeType } from "@kbx/spec";
import { definePlugin } from "../plugin.js";
import { extractChunk, cleanQuestion, isOpenDecision, questionGrounded, quoteSupport, repairQuotes, type ExtractedItem, type IntakeType } from "./extract.js";
import { concurrencyOf, mapPool } from "@kbx/llm";
import { chunkText, extractText, kindOf } from "./text.js";

export const INTAKE_PLUGIN_ID = "discovery.intake";
/** Source documents kept inside the KB, so provenance travels with it. */
export const SOURCES_DIR = "_assets/sources";

export interface IntakeOptions {
  /** Extra globs, relative to the repo, besides everything in kb/_assets/sources. */
  sources?: string[];
  /** Local speech-to-text command for recordings ({input}, {output}); see text.ts. */
  transcribe?: string;
  chunkChars?: number;
  /** Minimum quote support (0..1) for an item to be accepted. Default 0.8. */
  minSupport?: number;
}

interface Collected {
  type: IntakeType;
  title: string;
  description: string;
  parents: Set<string>;
  quotes: { source: string; quote: string; support: number }[];
}

/** When one title comes back as several kinds, the first kind in this list wins. */
const TYPE_RANK: IntakeType[] = ["Capability", "Feature", "UserFlow", "BusinessRule", "NFR", "Requirement", "AcceptanceCriteria", "Integration", "Role", "Stakeholder", "Persona", "Term"];

/**
 * Greenfield intake: BRDs, PRDs, notes, meeting transcripts and recordings -> proposed business nodes.
 * Generator: an LLM extracts candidate capabilities, features, requirements, rules, people, terms.
 * Discriminator: every candidate must quote its source; quotes not found in the text are rejected
 * and listed on the Source page, so nothing unsupported enters the KB silently.
 */
export const intakePlugin = definePlugin({
  id: INTAKE_PLUGIN_ID,
  mode: "greenfield",
  description: "Documents, transcripts and recordings -> proposed capabilities, features, requirements, rules (LLM + quote check)",
  async discover(ctx) {
    const o = ctx.options as IntakeOptions;
    const llm = ctx.llm?.for("generate");
    if (!llm) throw new Error(`${INTAKE_PLUGIN_ID} needs a model: set llm.routes.generate in kbx.config.json (a local model is fine)`);
    const minSupport = o.minSupport ?? 0.8;
    const warnings: string[] = [];
    const failures: string[] = [];

    const kbFiles = await fg(`${SOURCES_DIR}/**/*`, { cwd: ctx.kb.root, onlyFiles: true });
    const repoFiles = o.sources?.length ? await fg(o.sources, { cwd: ctx.repo, onlyFiles: true, ignore: ["**/node_modules/**"] }) : [];
    const files = [
      ...kbFiles.map((f) => ({ abs: path.join(ctx.kb.root, f), shown: f, kbRel: f })),
      ...repoFiles.map((f) => ({ abs: path.join(ctx.repo, f), shown: f, kbRel: undefined as string | undefined })),
    ]
      .filter((f) => kindOf(f.abs))
      .sort((a, b) => a.shown.localeCompare(b.shown));
    if (!files.length) {
      warnings.push(`no sources: add files with \`kbx intake <files…>\` (stored in kb/${SOURCES_DIR}) or set discovery.options.intake.sources`);
      return { drafts: [], warnings };
    }

    const { nodes } = await ctx.kb.loadAll();
    const collected = new Map<string, Collected>();
    const sources: NodeDraft[] = [];
    const perSource = new Map<string, { accepted: string[]; rejected: { item: ExtractedItem; support: number }[]; questions: string[]; droppedQuestions: string[] }>();
    let chunksTotal = 0;

    for (const f of files) {
      const srcId = makeId("Source", f.shown.replace(/^_assets\/sources\//, "").replace(/\.[^.]+$/, ""));
      let text: string;
      try {
        text = await extractText(f.abs, { transcribe: o.transcribe, cacheDir: path.join(ctx.workDir, "transcripts") });
      } catch (e) {
        warnings.push(`${f.shown}: ${(e as Error).message}`);
        continue;
      }
      const rec = { accepted: [] as string[], rejected: [] as { item: ExtractedItem; support: number }[], questions: [] as string[], droppedQuestions: [] as string[] };
      perSource.set(srcId, rec);
      const chunks = chunkText(text, o.chunkChars ?? 8000);
      // a part whose answer loops is split in half and asked again: a shorter text gives a shorter answer
      // the parts are independent: split across `concurrency` model instances, then used in part order
      // (the same result however many ran at once)
      const cacheDir = path.join(ctx.workDir, "extractions");
      type Part = { chunk: string; ex: Awaited<ReturnType<typeof extractChunk>>; fixed: Map<ExtractedItem, string | undefined> } | { failed: string };
      const ask = async (chunk: string, label: string): Promise<Part[]> => {
        chunksTotal++;
        ctx.progress?.(`intake ${f.shown} ${label}`);
        let ex: Awaited<ReturnType<typeof extractChunk>>;
        try {
          ex = await extractChunk(llm, chunk, { source: f.shown, cacheDir });
        } catch (e) {
          const why = (e as Error).message;
          const halves = /repeating itself/.test(why) && chunk.length >= 1200 ? chunkText(chunk, Math.ceil(chunk.length / 2) + 200) : [];
          if (halves.length > 1) {
            const out: Part[] = [];
            for (const [k, h] of halves.entries()) out.push(...(await ask(h, `${label}.${k + 1}`)));
            return out;
          }
          // keep going so the other answers are cached; the step fails at the end and changes nothing
          return [{ failed: `${f.shown} part ${label}: ${why}` }];
        }
        // one repair round for quotes that are missing or not in the text; the answer is checked again
        const weak = ex.items.filter((item) => quoteSupport(item.quote, chunk) < minSupport);
        const repaired = await repairQuotes(llm, chunk, weak, { cacheDir }).catch(() => weak.map(() => undefined));
        return [{ chunk, ex, fixed: new Map(weak.map((item, i) => [item, repaired[i]])) }];
      };
      const parts = (await mapPool(chunks, concurrencyOf(llm), (chunk, i) => ask(chunk, `${i + 1}/${chunks.length}`))).flat();
      for (const part of parts) {
        if ("failed" in part) {
          failures.push(part.failed);
          continue;
        }
        const { chunk, ex, fixed } = part;
        // a question must be about this text; models also ask about things it never mentions
        for (const q of ex.questions) (questionGrounded(q, chunk) ? rec.questions : rec.droppedQuestions).push(cleanQuestion(q));
        for (const item0 of ex.items) {
          const again = fixed.get(item0);
          const item = again && quoteSupport(again, chunk) >= minSupport ? { ...item0, quote: again } : item0;
          const support = quoteSupport(item.quote, chunk);
          if (support < minSupport) {
            rec.rejected.push({ item, support });
            continue;
          }
          if (isOpenDecision(item)) {
            // an open decision is a question for the business, not something the product must do
            rec.questions.push(cleanQuestion(item.quote));
            continue;
          }
          const key = `${item.type}:${slugify(item.title)}`;
          const c = collected.get(key) ?? { type: item.type, title: item.title, description: item.description, parents: new Set<string>(), quotes: [] };
          if (item.parent) c.parents.add(item.parent);
          c.quotes.push({ source: srcId, quote: item.quote, support });
          collected.set(key, c);
          rec.accepted.push(makeId(item.type, item.title));
        }
      }
      sources.push({
        id: srcId,
        type: "Source",
        title: path.basename(f.shown),
        attrs: {
          kind: kindOf(f.abs),
          path: f.kbRel ?? f.shown,
          sha1: createHash("sha1").update(text).digest("hex").slice(0, 12),
          chunks: chunks.length,
          // decisions the source leaves open; documents list them so they are answered before building
          ...(rec.questions.length ? { openQuestions: [...new Set(rec.questions)] } : {}),
        },
        evidence: { sources: [f.kbRel ?? f.shown] },
        status: "verified", // a source document is a fact: it exists and says what it says
        confidence: 1,
      });
    }

    if (failures.length)
      throw new Error(
        `${failures.length} model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):\n  ${failures.join("\n  ")}`,
      );

    // ---- groupings (capabilities, features, user flows) are often not stated in one sentence: one is
    // grounded when accepted items name it as their parent, and its evidence is their quotes
    const GROUPS: IntakeType[] = ["Capability", "Feature", "UserFlow"];
    for (let changed = true; changed; ) {
      changed = false;
      for (const rec of perSource.values()) {
        for (const r of [...rec.rejected]) {
          if (!GROUPS.includes(r.item.type)) continue;
          const key = `${r.item.type}:${slugify(r.item.title)}`;
          const kids = [...collected.values()].filter((c) => [...c.parents].some((p) => slugify(p) === slugify(r.item.title)) && !(c.type === r.item.type && slugify(c.title) === slugify(r.item.title)));
          if (!kids.length) continue;
          const c = collected.get(key) ?? { type: r.item.type, title: r.item.title, description: r.item.description, parents: new Set<string>(), quotes: [] };
          if (r.item.parent) c.parents.add(r.item.parent);
          for (const k of kids) for (const q of k.quotes) if (!c.quotes.some((x) => x.quote === q.quote)) c.quotes.push({ ...q, support: q.support * 0.9 });
          collected.set(key, c);
          rec.rejected.splice(rec.rejected.indexOf(r), 1);
          rec.accepted.push(makeId(r.item.type, r.item.title));
          changed = true;
        }
      }
    }

    // ---- one title, one item: a model often returns "Export orders to CSV" as Feature, Requirement and
    // acceptance criterion at once. Keep the most specific kind and merge the evidence into it.
    const bySlug = new Map<string, Collected[]>();
    for (const c of collected.values()) bySlug.set(slugify(c.title), [...(bySlug.get(slugify(c.title)) ?? []), c]);
    const renamed = new Map<string, string>();
    for (const same of bySlug.values()) {
      if (same.length < 2) continue;
      const [keep, ...drop] = same.sort((a, b) => TYPE_RANK.indexOf(a.type) - TYPE_RANK.indexOf(b.type));
      for (const d of drop) {
        for (const p of d.parents) if (slugify(p) !== slugify(keep!.title)) keep!.parents.add(p);
        for (const q of d.quotes) if (!keep!.quotes.some((x) => x.quote === q.quote)) keep!.quotes.push(q);
        collected.delete(`${d.type}:${slugify(d.title)}`);
        renamed.set(makeId(d.type, d.title), makeId(keep!.type, keep!.title));
      }
    }
    for (const rec of perSource.values()) rec.accepted = [...new Set(rec.accepted.map((id) => renamed.get(id) ?? id))];

    // ---- resolve parents to node ids (extracted items first, then existing KB nodes)
    const titleIndex = new Map<string, { id: string; type: NodeType }>();
    for (const n of nodes) titleIndex.set(slugify(n.fm.title), { id: n.fm.id, type: n.fm.type });
    for (const c of collected.values()) titleIndex.set(slugify(c.title), { id: makeId(c.type, c.title), type: c.type });

    // a capability several features name but the model never listed: create it, grounded by their quotes
    const named = new Map<string, Collected[]>();
    for (const c of collected.values())
      if (c.type === "Feature") for (const p of c.parents) if (!titleIndex.has(slugify(p))) named.set(p, [...(named.get(p) ?? []), c]);
    for (const [title, feats] of named) {
      if (new Set(feats.map((f) => slugify(f.title))).size < 2) continue; // one mention is not enough to invent a grouping
      const quotes = feats.flatMap((f) => f.quotes.map((q) => ({ ...q, support: q.support * 0.8 })));
      const list = [...new Set(feats.map((f) => f.title))].sort();
      const description = `Named as the capability of ${list.length} features in the sources: ${list.join(", ")}.`;
      collected.set(`Capability:${slugify(title)}`, { type: "Capability", title, description, parents: new Set(), quotes });
      titleIndex.set(slugify(title), { id: makeId("Capability", title), type: "Capability" });
    }

    // a parent named a little differently ("Place an order" for "Place an order online"): one clear match only
    const resolve = (p: string) => findByTitle(titleIndex, p);
    const product = nodes.filter((n) => n.fm.type === "Product");

    const drafts = new Map<string, NodeDraft>();
    const edgesOf = (id: string) => (drafts.get(id)!.edges ??= {});
    const addEdge = (from: string, rel: EdgeType, to: string) => {
      const e = edgesOf(from);
      e[rel] = [...new Set([...(e[rel] ?? []), to])];
    };

    for (const c of [...collected.values()].sort((a, b) => a.type.localeCompare(b.type) || a.title.localeCompare(b.title))) {
      const id = makeId(c.type, c.title);
      const srcIds = [...new Set(c.quotes.map((q) => q.source))].sort();
      const support = Math.max(...c.quotes.map((q) => q.support));
      drafts.set(id, {
        id,
        type: c.type,
        title: c.title,
        attrs: {},
        edges: { sourced_from: srcIds },
        evidence: { sources: srcIds },
        tags: ["intake"],
        status: "proposed",
        confidence: Math.round(support * 0.7 * 100) / 100,
        blocks: {
          summary: { heading: "Summary", content: c.description || "_No description in the source._" },
          sources: { heading: "From the sources", content: renderQuotes(c.quotes, c.type, id) },
        },
        fingerprint: stableHash({ d: c.description, q: c.quotes.map((q) => q.quote).sort() }),
      });
    }

    for (const c of collected.values()) {
      const id = makeId(c.type, c.title);
      for (const p of [...c.parents].sort()) {
        const target = resolve(p);
        if (!target || target.id === id) {
          warnings.push(`${id}: parent "${p}" not found`);
          continue;
        }
        if (c.type === "Feature" && target.type === "Capability") addEdge(id, "realizes", target.id);
        else if (c.type === "Requirement" && target.type === "Feature" && drafts.has(target.id)) addEdge(target.id, "satisfies", id);
        else if (c.type === "Requirement" && target.type === "Objective") addEdge(id, "satisfies", target.id);
        else if (c.type === "Kpi" && target.type === "Objective") addEdge(id, "verifies", target.id);
        else addEdge(id, "part_of", target.id);
      }
      if (c.type === "Capability" && product.length === 1) addEdge(id, "part_of", product[0]!.fm.id);
    }

    for (const s of sources) {
      const rec = perSource.get(s.id)!;
      s.blocks = { extracted: { heading: "What was taken from it", content: renderSourceReport(rec, drafts) } };
      drafts.set(s.id, s);
    }

    const rejected = [...perSource.values()].reduce((n, r) => n + r.rejected.length, 0);
    if (rejected) warnings.push(`${rejected} extracted item(s) rejected: their quotes are not in the source (listed on the Source pages)`);
    const out = [...drafts.values()].sort((a, b) => a.id.localeCompare(b.id));
    return {
      drafts: out,
      warnings,
      stats: { sources: sources.length, chunks: chunksTotal, proposed: out.length - sources.length, rejected },
    };
  },
});

function renderQuotes(quotes: Collected["quotes"], type: NodeType, id: string): string {
  const from = nodePath(type, id).split("/").length - 1;
  const seen = new Set<string>();
  return quotes
    .filter((q) => !seen.has(q.source + q.quote) && seen.add(q.source + q.quote))
    .map((q) => `> ${q.quote.replace(/\n+/g, " ")}\n>\n> — [${q.source}](${"../".repeat(from)}${nodePath("Source", q.source)})`)
    .join("\n\n");
}

function renderSourceReport(rec: { accepted: string[]; rejected: { item: ExtractedItem; support: number }[]; questions: string[]; droppedQuestions?: string[] }, drafts: Map<string, NodeDraft>): string {
  const lines: string[] = [];
  const accepted = [...new Set(rec.accepted)].sort();
  if (accepted.length) {
    lines.push(`Proposed ${accepted.length} item(s):`, "");
    for (const id of accepted) {
      const d = drafts.get(id);
      if (d) lines.push(`- ${d.type}: [${d.title}](../${nodePath(d.type, id)})`);
    }
  } else lines.push("_Nothing was extracted._");
  const qs = [...new Set(rec.questions)];
  if (qs.length) lines.push("", "**Open questions**", "", ...qs.map((q) => `- ${q}`));
  if (rec.rejected.length) {
    lines.push("", "**Rejected** (the model claimed it, but the quoted text is not in the source):", "");
    for (const r of rec.rejected) lines.push(`- ${r.item.type}: ${r.item.title} — support ${Math.round(r.support * 100)}%`);
  }
  const dropped = [...new Set(rec.droppedQuestions ?? [])];
  if (dropped.length) lines.push("", "**Questions dropped** (the model asked about things this text does not mention):", "", ...dropped.map((q) => `- ${q}`));
  return lines.join("\n");
}
