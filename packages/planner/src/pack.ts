import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAutoBlock, mayQuote, type EdgeType, type KbNode } from "@kbx/spec";
import { describeChange, diffKb, formatValue } from "./diff.js";

export interface PackOptions {
  /** The KB now (head). */
  nodes: KbNode[];
  /** Work item to build (Story, Task, Bug, Epic). */
  id: string;
  /** Repository root, for code excerpts. */
  repo: string;
  /** The KB before the change (e.g. the CR's base), to show what changed. */
  base?: KbNode[];
  /** Lines of context around each code reference. */
  contextLines?: number;
  /** Cap per excerpt, in lines. */
  maxExcerptLines?: number;
  /** Cap on the number of code excerpts. */
  maxExcerpts?: number;
  /** Which code the facts come from (pinLabel), and the cited files changed since (driftOf). */
  asOf?: { label: string; changed: string[]; nodes: string[] };
}

export interface ContextPack {
  id: string;
  markdown: string;
  /** Spec nodes the builder must satisfy. */
  spec: string[];
  /** Neighbouring nodes included for context. */
  related: string[];
  /** Repository files quoted. */
  files: string[];
}

const REL_ORDER: EdgeType[] = ["part_of", "derived_from", "changes"];

/**
 * Everything a builder (a developer or an agent) needs for one work item, in one Markdown file:
 * the work item and its parents, the spec it must satisfy (with what changed), the neighbouring
 * nodes, and the code those nodes point at. Everything comes from the KB; nothing is invented.
 */
export async function buildContextPack(o: PackOptions): Promise<ContextPack> {
  const byId = new Map(o.nodes.map((n) => [n.fm.id, n]));
  const item = byId.get(o.id);
  if (!item) throw new Error(`no node ${o.id}`);

  // parents: Task -> Story -> Epic -> CR
  const chain: KbNode[] = [];
  let cur: KbNode | undefined = item;
  const seen = new Set<string>([item.fm.id]);
  while (cur) {
    const next: string | undefined = [...(cur.fm.edges.part_of ?? []), ...(cur.fm.edges.derived_from ?? [])].find((x) => {
      const t = byId.get(x)?.fm.type;
      return !seen.has(x) && (t === "Story" || t === "Epic" || t === "CR");
    });
    cur = next ? byId.get(next) : undefined;
    if (cur) {
      seen.add(cur.fm.id);
      chain.push(cur);
    }
  }

  // the spec: what this item (or, for a story/epic, its children) changes
  const specIds = new Set<string>(item.fm.edges.changes ?? []);
  if (item.fm.type === "Task") for (const p of chain.filter((c) => c.fm.type === "Story")) for (const x of p.fm.edges.satisfies ?? []) specIds.add(x);
  for (const x of item.fm.edges.derived_from ?? []) if (byId.get(x) && !["CR", "Epic", "Story"].includes(byId.get(x)!.fm.type)) specIds.add(x);
  const spec = [...specIds].filter((x) => byId.has(x)).sort();

  const changes = o.base ? new Map(diffKb(o.base.filter((n) => specIds.has(n.fm.id)), spec.map((x) => byId.get(x)!)).changes.map((c) => [c.id, c])) : undefined;

  // neighbours of the spec nodes (1 hop, both directions), minus work items
  const related = new Set<string>();
  for (const id of spec) {
    const n = byId.get(id)!;
    for (const x of Object.values(n.fm.edges).flat()) related.add(x);
  }
  for (const n of o.nodes) if (Object.values(n.fm.edges).flat().some((x) => specIds.has(x))) related.add(n.fm.id);
  for (const x of [...related]) {
    const t = byId.get(x)?.fm.type;
    if (!t || specIds.has(x) || seen.has(x) || ["Epic", "Story", "Task", "CR", "Bug", "Source"].includes(t)) related.delete(x);
  }
  const relatedIds = [...related].sort();

  // code excerpts: spec nodes first, then related implementation nodes
  const refs: { ref: string; node: string }[] = [];
  for (const id of [...spec, ...relatedIds]) for (const r of byId.get(id)!.fm.evidence.code) refs.push({ ref: r, node: id });
  const excerpts: string[] = [];
  const files = new Set<string>();
  for (const { ref, node } of refs.slice(0, o.maxExcerpts ?? 12)) {
    const ex = await excerpt(o.repo, ref, o.contextLines ?? 3, o.maxExcerptLines ?? 80);
    if (!ex) continue;
    files.add(ex.file);
    excerpts.push(`### \`${ref}\` (${node})\n\n\`\`\`${ex.lang}\n${ex.text}\n\`\`\``);
  }
  if (refs.length > (o.maxExcerpts ?? 12)) excerpts.push(`_${refs.length - (o.maxExcerpts ?? 12)} more code references omitted: ${refs.slice(o.maxExcerpts ?? 12).map((r) => `\`${r.ref}\``).join(", ")}_`);

  const md: string[] = [];
  md.push(`# Context pack: ${item.fm.title}`, "");
  if (o.asOf) {
    md.push(`*Facts from the code as of ${o.asOf.label}.*`, "");
    // the pack's own pages rest on code that changed since: the builder would build on stale facts
    const mine = new Set([item.fm.id, ...spec, ...relatedIds]);
    const hit = o.asOf.nodes.filter((id) => mine.has(id));
    if (hit.length)
      md.push(
        `> **STOP: the code changed since these facts were read.** ${hit.length} page(s) of this pack cite changed files (${hit.slice(0, 6).map((x) => `\`${x}\``).join(", ")}${hit.length > 6 ? ", …" : ""}; files: ${o.asOf.changed.slice(0, 6).map((f) => `\`${f}\``).join(", ")}). Run \`kbx map\` and \`kbx check --current\`, then make the pack again.`,
        "",
      );
  }
  md.push(
    `> Generated by kbx from the knowledge base. The KB is the spec: build what it describes, nothing more. ` +
      `If the work needs behaviour the spec does not describe, stop and propose a KB change instead of guessing.`,
    "",
  );
  md.push(`## Work item`, "", nodeSection(item, 3), "");
  if (chain.length) {
    md.push(`## Why (parents)`, "");
    for (const p of chain) md.push(`### ${p.fm.type} \`${p.fm.id}\`: ${p.fm.title}`, "", clean(summaryOf(p)), "");
  }
  md.push(`## Spec to satisfy`, "");
  if (!spec.length) md.push("_This work item does not link any spec node (`changes` edges)._", "");
  for (const id of spec) {
    const n = byId.get(id)!;
    md.push(nodeSection(n, 3));
    const c = changes?.get(id);
    if (c && !c.generatedOnly) md.push("", `**What changed:** ${c.kind === "added" ? "new in this change" : describeChange(c).join("; ")}`);
    md.push("");
  }
  if (relatedIds.length) {
    md.push(`## Related (context only, do not change unless the spec above requires it)`, "");
    for (const id of relatedIds) {
      const n = byId.get(id)!;
      const s = clean(summaryOf(n)).split(/\n\s*\n/)[0] ?? "";
      md.push(`- **${n.fm.type}** \`${id}\` ${n.fm.title}${n.fm.status !== "verified" ? ` _(${n.fm.status})_` : ""}${s ? `: ${s.replace(/\n/g, " ")}` : ""}`);
    }
    md.push("");
  }
  if (excerpts.length) md.push(`## Code`, "", ...excerpts.flatMap((e) => [e, ""]));
  md.push(
    `## Definition of done`,
    "",
    "- Every acceptance criterion above has a passing automated test.",
    "- New or changed pages, endpoints and data are reflected in the KB (`kbx discover` finds them; add a node by hand if it cannot).",
    "- `kbx verify` reports no failures for the spec nodes above.",
    "- The pull request links this work item.",
    "",
  );
  return { id: o.id, markdown: md.join("\n"), spec, related: relatedIds, files: [...files].sort() };
}

function summaryOf(n: KbNode) {
  return getAutoBlock(n.body, "summary") ?? n.body;
}

/**
 * Body without kbx markers, placeholders, empty sections and KB-relative links (the pack is read
 * outside the KB, so `[Title](../x/ID.md)` becomes `Title`). Headings are shifted below `level`.
 */
function clean(body: string, level = 3): string {
  const text = body
    .replace(/^# .*\n?/m, "")
    .replace(/<!-- \/?kbx:auto:[\w.-]+ -->\n?/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^_Not summarised yet[^\n]*$/m, "")
    .replace(/!?\[([^\]]*)\]\((?!https?:)[^)]*\.(?:md|svg|png|jpe?g)\)/g, "$1")
    .replace(/^(#+) /gm, (_, hs: string) => `${"#".repeat(Math.min(6, hs.length + level - 1))} `);
  // drop headings whose section is empty (e.g. an unsummarised "Summary", the "Notes" boilerplate)
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^(#+) /);
    if (m) {
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      const next = lines[j]?.match(/^(#+) /);
      if (j >= lines.length || (next && next[1]!.length <= m[1]!.length)) continue;
    }
    out.push(lines[i]!);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function nodeSection(n: KbNode, level: number): string {
  const h = "#".repeat(level);
  const facts: string[] = [`type ${n.fm.type}`, `status ${n.fm.status}`];
  const attrs = Object.entries(n.fm.attrs).filter(([, v]) => v !== undefined && v !== "");
  const edges = (Object.entries(n.fm.edges) as [EdgeType, string[]][]).sort(
    ([a], [b]) => (REL_ORDER.indexOf(a) + 1 || 99) - (REL_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b),
  );
  const lines = [`${h} \`${n.fm.id}\`: ${n.fm.title}`, "", `_${facts.join(" · ")}_`];
  if (attrs.length) lines.push("", ...attrs.map(([k, v]) => `- ${k}: ${formatValue(v)}`));
  if (edges.length) lines.push("", ...edges.map(([rel, ids]) => `- ${rel} → ${ids.map((x) => `\`${x}\``).join(", ")}`));
  const body = clean(n.body, level);
  if (body) lines.push("", body);
  return lines.join("\n");
}

const LANG: Record<string, string> = { ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", mjs: "js", py: "python", java: "java", kt: "kotlin", cs: "csharp", go: "go", rb: "ruby", sql: "sql", vue: "vue" };

async function excerpt(repo: string, ref: string, ctx: number, max: number) {
  const m = ref.match(/^(.*?)(?:#L(\d+)(?:-L(\d+))?)?$/);
  if (!m) return undefined;
  const file = m[1]!;
  const abs = path.resolve(repo, file);
  if (path.relative(repo, abs).startsWith("..")) return undefined; // evidence must stay in the repo
  if (!mayQuote(file)) return undefined; // secrets always, seed and fixture data on real data
  let text: string;
  try {
    text = await readFile(abs, "utf8");
  } catch {
    return undefined;
  }
  const all = text.split(/\r?\n/);
  const from = m[2] ? Math.max(1, Number(m[2]) - ctx) : 1;
  const to = Math.min(all.length, m[3] ? Number(m[3]) + ctx : m[2] ? Number(m[2]) + ctx : all.length, from + max - 1);
  const width = String(to).length;
  const body = all
    .slice(from - 1, to)
    .map((l, i) => `${String(from + i).padStart(width)}  ${l}`)
    .join("\n");
  return { file, lang: LANG[path.extname(file).slice(1)] ?? "", text: body };
}
