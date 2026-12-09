import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { stableHash, type NodeDraft } from "@kbx/spec";
import { definePlugin } from "../plugin.js";
import { deriveDrafts, type Draft } from "./derive.js";
import { renderDetails } from "./render.js";
import { scanRepo } from "./scan.js";

const DEFAULT_INCLUDE = ["**/*.{ts,tsx,js,jsx,mjs,cjs,py,java}"];
const DEFAULT_EXCLUDE = [
  "**/node_modules/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/target/**",
  "**/.venv/**",
  "**/venv/**",
  "**/__pycache__/**",
  // tests describe the app's behaviour from outside; their fake routes and fixtures are not the app
  "**/*.test.*",
  "**/*.spec.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
  "**/test_*.py",
  "**/*_test.py",
  "**/conftest.py",
  "**/*.d.ts",
  "**/*.min.js",
];

/**
 * Brownfield, deterministic: tree-sitter static analysis of the codebase.
 * Produces Product, Module, Page, Component, Endpoint, Entity nodes with code evidence.
 */
export const staticPlugin = definePlugin({
  id: "discovery.static",
  mode: "brownfield",
  description: "Static code analysis (tree-sitter): routes, endpoints, UI components, API calls, data models",
  async discover(ctx) {
    const include = (ctx.options.include as string[] | undefined) ?? DEFAULT_INCLUDE;
    const exclude = [...DEFAULT_EXCLUDE, ...((ctx.options.exclude as string[] | undefined) ?? [])];
    // Never scan the KB itself or kbx's work dir
    const kbRel = path.relative(ctx.repo, ctx.kb.root).replace(/\\/g, "/");
    if (kbRel && !kbRel.startsWith("..")) exclude.push(`${kbRel}/**`);

    const scan = await scanRepo({ repo: ctx.repo, include, exclude, onFile: (f) => ctx.progress?.(`scanning ${f}`), onPhase: (p) => ctx.progress?.(p) });
    ctx.progress?.("saving scan results");
    await mkdir(ctx.workDir, { recursive: true });
    await writeFile(path.join(ctx.workDir, "scan.json"), JSON.stringify(scan, null, 2));

    ctx.progress?.(`turning ${scan.facts.length} facts into pages`);
    const all = deriveDrafts(scan);
    const sources = new SourceCache(ctx.repo);
    const drafts: NodeDraft[] = [];
    let n = 0;
    for (const d of all.values()) {
      if (n++ % 100 === 0) ctx.progress?.(`writing pages ${n}/${all.size}`);
      drafts.push({
        id: d.id,
        type: d.type,
        title: d.title,
        attrs: d.attrs,
        edges: d.edges,
        evidence: { code: d.code },
        tags: d.tags,
        blocks: { details: { heading: "Details", content: renderDetails(d, all) } },
        fingerprint: await fingerprint(d, sources),
      });
    }
    const count = (k: string) => scan.facts.filter((f) => f.kind === k).length;
    return {
      drafts,
      warnings: scan.warnings,
      stats: {
        files: `${scan.stats.parsed}/${scan.stats.files}`,
        ms: scan.stats.ms,
        endpoints: count("endpoint"),
        uiRoutes: count("ui-route"),
        components: count("component"),
        apiCalls: count("api-call"),
        entities: count("entity"),
      },
    };
  },
});

/**
 * What the node *means*: its structural facts plus the whitespace-normalized source it was read from.
 * Line numbers are excluded, so code moving down a file does not flip a verified node to `changed`.
 */
async function fingerprint(d: Draft, sources: SourceCache): Promise<string> {
  const snippets: string[] = [];
  for (const ref of d.code) {
    const m = ref.match(/^(.*)#L(\d+)-L(\d+)$/);
    if (!m) continue;
    const lines = await sources.lines(m[1]!);
    snippets.push(lines.slice(Number(m[2]) - 1, Number(m[3])).join("\n").replace(/\s+/g, " ").trim());
  }
  return stableHash({ attrs: d.attrs, edges: d.edges, src: snippets.sort() });
}

class SourceCache {
  private cache = new Map<string, Promise<string[]>>();
  constructor(private readonly root: string) {}
  lines(file: string) {
    let p = this.cache.get(file);
    if (!p) {
      p = readFile(path.join(this.root, file), "utf8").then((s) => s.split(/\r?\n/), () => []);
      this.cache.set(file, p);
    }
    return p;
  }
}
