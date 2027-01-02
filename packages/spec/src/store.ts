import { mkdir, readFile, writeFile, rm, rmdir } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import matter from "gray-matter";
import { FrontmatterSchema, nodePath, type Frontmatter, type KbNode } from "./schema.js";

/**
 * Sections between these markers are owned by the generator and rewritten on rebuild.
 * Everything outside them belongs to humans and is never touched.
 *   <!-- kbx:auto:details -->  ...  <!-- /kbx:auto:details -->
 * Delete the markers to take ownership of a section.
 */
const AUTO_RE = (name: string) =>
  new RegExp(`<!-- kbx:auto:${name} -->[\\s\\S]*?<!-- /kbx:auto:${name} -->`);

export function autoBlock(name: string, content: string): string {
  return `<!-- kbx:auto:${name} -->\n${content.trim()}\n<!-- /kbx:auto:${name} -->`;
}

export function hasAutoBlock(body: string, name: string): boolean {
  return AUTO_RE(name).test(body);
}

export function getAutoBlock(body: string, name: string): string | undefined {
  const m = body.match(AUTO_RE(name));
  if (!m) return undefined;
  return m[0]
    .replace(`<!-- kbx:auto:${name} -->`, "")
    .replace(`<!-- /kbx:auto:${name} -->`, "")
    .trim();
}

/** Replace an auto block's content. Returns body unchanged if the human removed the markers. */
export function setAutoBlock(body: string, name: string, content: string): string {
  // function replacer: `$` in content must not be treated as a replacement pattern
  return hasAutoBlock(body, name) ? body.replace(AUTO_RE(name), () => autoBlock(name, content)) : body;
}

/**
 * Add a new auto block under `## heading`. Inserted before "## Notes" (human section) when present,
 * so generated sections stay above free text.
 */
export function appendAutoBlock(body: string, name: string, heading: string, content: string): string {
  const section = `## ${heading}\n${autoBlock(name, content)}\n`;
  const notes = body.search(/^## Notes\b/m);
  if (notes >= 0) return body.slice(0, notes) + section + "\n" + body.slice(notes);
  return body.replace(/\s*$/, "\n\n") + section;
}

/** Take an auto block out, with the heading right above it. Unchanged if the human removed the markers. */
export function removeAutoBlock(body: string, name: string): string {
  if (!hasAutoBlock(body, name)) return body;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const withHeading = new RegExp(`(^|\\n)## [^\\n]*\\r?\\n<!-- kbx:auto:${esc} -->[\\s\\S]*?<!-- /kbx:auto:${esc} -->\\r?\\n?(\\r?\\n)?`);
  if (withHeading.test(body)) return body.replace(withHeading, (_m, lead: string) => lead);
  return body.replace(AUTO_RE(name), "");
}

/** Names of all auto blocks in a body, in order. */
export function autoBlockNames(body: string): string[] {
  return [...body.matchAll(/<!-- kbx:auto:([\w.-]+) -->/g)].map((m) => m[1]!);
}

export interface ParseIssue {
  path: string;
  message: string;
}

export class KbStore {
  constructor(readonly root: string) {}

  abs(rel: string) {
    return path.join(this.root, rel);
  }

  async listPaths(): Promise<string[]> {
    // spec §1: reserved folders start with "_"; index.md is the generated landing page
    // …except _parts: the parts of pages (interactions, forms) are nodes, kept out of sight
    const pages = await fg("**/*.md", { cwd: this.root, ignore: ["**/_*/**", "index.md", "README.md"] });
    const parts = await fg("_parts/**/*.md", { cwd: this.root });
    return [...pages, ...parts].sort();
  }

  parse(rel: string, raw: string): KbNode {
    // git's autocrlf may check files out with CRLF: content must not depend on the platform
    const { data, content } = matter(raw.replace(/\r\n?/g, "\n"));
    const fm = FrontmatterSchema.parse(data);
    return { fm, body: content.replace(/^\n+/, ""), path: rel.replace(/\\/g, "/") };
  }

  async read(rel: string): Promise<KbNode> {
    return this.parse(rel, await readFile(this.abs(rel), "utf8"));
  }

  /** Load every node. Invalid files are reported, not thrown, so one bad edit can't break the KB. */
  async loadAll(): Promise<{ nodes: KbNode[]; issues: ParseIssue[] }> {
    const nodes: KbNode[] = [];
    const issues: ParseIssue[] = [];
    for (const rel of await this.listPaths()) {
      try {
        nodes.push(await this.read(rel));
      } catch (e) {
        issues.push({ path: rel, message: e instanceof Error ? e.message.split("\n")[0]! : String(e) });
      }
    }
    const seen = new Map<string, string>();
    for (const n of nodes) {
      const prev = seen.get(n.fm.id);
      if (prev) issues.push({ path: n.path, message: `duplicate id ${n.fm.id} (also in ${prev})` });
      seen.set(n.fm.id, n.path);
    }
    return { nodes, issues };
  }

  async write(node: { fm: Frontmatter; body: string; path?: string }): Promise<string> {
    const rel = node.path ?? nodePath(node.fm.type, node.fm.id);
    const file = this.abs(rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, serialize(node.fm, node.body), "utf8");
    return rel;
  }

  async remove(rel: string) {
    await rm(this.abs(rel), { force: true });
    // a folder left empty goes too (rmdir refuses one that is not empty)
    await rmdir(path.dirname(this.abs(rel))).catch(() => {});
  }
}

/** Stable, human-friendly frontmatter: fixed key order, empty values dropped. */
export function serialize(fm: Frontmatter, body: string): string {
  const order = ["id", "type", "title", "status", "confidence", "origin", "owner", "tags", "attrs", "edges", "evidence", "external", "updated"];
  const clean: Record<string, unknown> = {};
  const keys = [...order, ...Object.keys(fm).filter((k) => !order.includes(k))];
  for (const k of keys) {
    const v = (fm as Record<string, unknown>)[k];
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === "object" && !Array.isArray(v)) {
      const pruned = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          ([, x]) => x !== undefined && !(Array.isArray(x) && x.length === 0),
        ),
      );
      if (Object.keys(pruned).length === 0) continue;
      clean[k] = pruned;
      continue;
    }
    clean[k] = v;
  }
  // a list or object used twice would be written as a YAML alias (&ref_0 … *ref_0): write each copy in full
  return matter.stringify("\n" + body.trim() + "\n", unshare(clean) as Record<string, unknown>);
}

function unshare(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unshare);
  if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unshare(x)]));
  return v;
}
