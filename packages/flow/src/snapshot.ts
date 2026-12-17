import path from "node:path";
import { KbStore, type KbNode, type ParseIssue } from "@kbx/spec";
import type { Git } from "./git.js";

/**
 * Every node of the KB as it was at a git revision (same file rules as KbStore.listPaths:
 * `*.md` outside `_`-folders, except index.md and README.md). Invalid files are reported, not thrown.
 */
export async function loadKbAt(git: Git, rev: string, kbRel: string): Promise<{ nodes: KbNode[]; issues: ParseIssue[] }> {
  const dir = kbRel.replace(/\\/g, "/").replace(/\/$/, "");
  const prefix = dir && dir !== "." ? `${dir}/` : "";
  const files = (await git.listFiles(rev, dir)).filter((f) => {
    if (!f.endsWith(".md") || !f.startsWith(prefix)) return false;
    const rel = f.slice(prefix.length);
    // reserved _folders are not nodes, except _parts (interactions and forms, shown inside their page)
    if (rel.startsWith("_parts/")) return true;
    return !rel.split("/").some((p) => p.startsWith("_")) && rel !== "index.md" && rel !== "README.md";
  });
  const contents = await git.readFiles(rev, files);
  const parser = new KbStore(".");
  const nodes: KbNode[] = [];
  const issues: ParseIssue[] = [];
  for (const f of files.sort()) {
    const rel = f.slice(prefix.length);
    try {
      nodes.push(parser.parse(rel, contents.get(f) ?? ""));
    } catch (e) {
      issues.push({ path: rel, message: e instanceof Error ? e.message.split("\n")[0]! : String(e) });
    }
  }
  return { nodes, issues };
}

/** KB folder relative to the git root, forward slashes ("" when the KB is the repo root). */
export async function kbPathInRepo(git: Git, kbAbs: string): Promise<string> {
  const rel = path.relative(await git.root(), path.resolve(kbAbs)).replace(/\\/g, "/");
  if (rel.startsWith("..")) throw new Error(`the KB (${kbAbs}) is not inside the git repository at ${await git.root()}`);
  return rel;
}
