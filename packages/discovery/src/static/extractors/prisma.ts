import type { Fact } from "../facts.js";

/** Prisma has no tree-sitter grammar bundled; its model syntax is regular enough for a line parser. */
export function extractPrisma(file: string, source: string): Fact[] {
  const facts: Fact[] = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^\s*model\s+(\w+)\s*\{/);
    if (!m) continue;
    const start = i;
    const fields: { name: string; type?: string }[] = [];
    for (i++; i < lines.length && !/^\s*}/.test(lines[i]!); i++) {
      const f = lines[i]!.match(/^\s*(\w+)\s+([\w[\]?]+)/);
      if (f && !f[1]!.startsWith("@@")) fields.push({ name: f[1]!, type: f[2] });
    }
    facts.push({ kind: "entity", name: m[1]!, fields, framework: "prisma", loc: { file, line: start + 1, endLine: i + 1 } });
  }
  return facts;
}
