import { readFile } from "node:fs/promises";
import path from "node:path";
import { SUMMARY_PLACEHOLDER, getAutoBlock, setAutoBlock, type KbNode, type KbStore } from "@kbx/spec";
import type { LlmProvider } from "@kbx/llm";

const SYSTEM = `You write entries for a software knowledge base read by managers, business analysts, QA and developers.
Write a plain-language summary of ONE item from an application: what it does for the user or the business, who uses it, and anything notable (validation, permissions, side effects) that is visible in the code.
Rules:
- 2 to 4 sentences. No headings, no bullet points, no code.
- Every statement must be directly supported by the code or facts below. Do not infer from what "typical" systems do.
- Mention permissions, roles, validation or confirmations ONLY if the code shown contains them. If none are shown, say nothing about them.
- Do not guess who uses the item (no "business analysts use…"). Do not attribute facts from one item to another.
- If something looks incomplete or inconsistent in the code (e.g. a stub returning null, a form sending empty data), state it plainly; that is valuable.
- Use the product's own terms (page names, field names) rather than technical identifiers where possible.`;

const MAX_SNIPPET_LINES = 120;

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
  const targets = nodes.filter((n) => {
    if (opts.only && !opts.only.includes(n.fm.id)) return false;
    const s = getAutoBlock(n.body, "summary");
    if (s === undefined) return false; // human owns it
    return opts.force || s === SUMMARY_PLACEHOLDER;
  });

  let i = 0;
  for (const n of targets) {
    opts.onProgress?.(n.fm.id, ++i, targets.length);
    try {
      const prompt = await buildPrompt(n, opts.repo);
      const text = await opts.llm.complete({ system: SYSTEM, prompt, maxTokens: 1024 });
      if (!text) {
        report.skipped.push(n.fm.id);
        continue;
      }
      n.body = setAutoBlock(n.body, "summary", text);
      await opts.store.write(n);
      report.enriched.push(n.fm.id);
    } catch (e) {
      report.failed.push({ id: n.fm.id, error: (e as Error).message });
    }
  }
  return report;
}

async function buildPrompt(n: KbNode, repo: string): Promise<string> {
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
  parts.push("Write the summary now.");
  return parts.join("\n\n");
}
