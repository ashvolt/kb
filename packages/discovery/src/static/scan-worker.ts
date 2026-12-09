import { parentPort } from "node:worker_threads";
import { parserFor } from "./ts-util.js";
import { extractJs } from "./extractors/javascript.js";
import { extractPython } from "./extractors/python.js";
import { extractJava } from "./extractors/java.js";
import type { FileCtx, FileExtract } from "./extractors/types.js";

/** One file in, its extract out. Runs in a worker so the scan can give up on a file that never finishes. */
export interface FileJob {
  id: number;
  file: string;
  lang: string;
  source: string;
  hints: FileCtx["hints"];
}
export type FileResult = { id: number; ex: FileExtract; ms: number } | { id: number; error: string };

export async function extractFile(job: Omit<FileJob, "id">): Promise<{ ex: FileExtract; ms: number }> {
  const parser = await parserFor(job.lang);
  const t = Date.now();
  const tree = parser.parse(job.source);
  try {
    const ctx: FileCtx = { file: job.file, lang: job.lang, root: tree.rootNode, source: job.source, hints: job.hints };
    const ex = job.lang === "python" ? extractPython(ctx) : job.lang === "java" ? extractJava(ctx) : extractJs(ctx);
    if (hasParseError(tree.rootNode)) ex.warnings.push(`${job.file}: parse errors (partial results)`);
    return { ex, ms: Date.now() - t };
  } finally {
    tree.delete();
    parser.delete();
  }
}

/** web-tree-sitter changed hasError between a method and a getter across versions; accept both. */
export function hasParseError(n: unknown): boolean {
  const v = (n as { hasError: unknown }).hasError;
  return typeof v === "function" ? Boolean(v.call(n)) : Boolean(v);
}

parentPort?.on("message", async (job: FileJob) => {
  try {
    const { ex, ms } = await extractFile(job);
    parentPort!.postMessage({ id: job.id, ex, ms } satisfies FileResult);
  } catch (e) {
    parentPort!.postMessage({ id: job.id, error: (e as Error).message } satisfies FileResult);
  }
});
