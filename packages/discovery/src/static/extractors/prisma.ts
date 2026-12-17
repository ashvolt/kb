import type { Column, Fact } from "../facts.js";

/** Prisma has no tree-sitter grammar bundled; its model syntax is regular enough for a line parser. */
export function extractPrisma(file: string, source: string): Fact[] {
  const facts: Fact[] = [];
  const lines = source.split(/\r?\n/);
  // enums first: a field typed with one gets its allowed values (an entity's states)
  const enums = new Map<string, string[]>();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^\s*enum\s+(\w+)\s*\{/);
    if (!m) continue;
    const values: string[] = [];
    for (i++; i < lines.length && !/^\s*}/.test(lines[i]!); i++) {
      const v = lines[i]!.match(/^\s*([A-Za-z_]\w*)/);
      if (v && !lines[i]!.trim().startsWith("//")) values.push(v[1]!);
    }
    enums.set(m[1]!, values);
  }
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^\s*model\s+(\w+)\s*\{/);
    if (!m) continue;
    const start = i;
    const fields: Column[] = [];
    for (i++; i < lines.length && !/^\s*}/.test(lines[i]!); i++) {
      const f = lines[i]!.match(/^\s*(\w+)\s+([\w[\]?]+)/);
      if (!f || f[1]!.startsWith("@@")) continue;
      const col: Column = { name: f[1]!, type: f[2] };
      const values = enums.get(f[2]!.replace(/[[\]?]/g, ""));
      if (values) {
        col.values = values;
        const d = lines[i]!.match(/@default\(\s*(\w+)\s*\)/);
        if (d && values.includes(d[1]!)) col.default = d[1];
      }
      fields.push(col);
    }
    facts.push({ kind: "entity", name: m[1]!, fields, framework: "prisma", loc: { file, line: start + 1, endLine: i + 1 } });
  }
  return facts;
}
