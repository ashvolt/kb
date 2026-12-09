import type { Column, Fact, Loc } from "../facts.js";

/** One table touched by one SQL statement. */
export interface SqlOp {
  table: string;
  op: "read" | "write";
  /** Columns the statement names (INSERT column list, UPDATE SET, SELECT list); empty for `*`. */
  columns: string[];
}

const SQL_START = /^\s*(?:\/\*[\s\S]*?\*\/\s*)?(SELECT|INSERT|UPDATE|DELETE|WITH|MERGE|UPSERT|REPLACE)\b/i;
const IDENT = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[A-Za-z_][\w$]*)`;
const QUALIFIED = String.raw`${IDENT}(?:\s*\.\s*${IDENT})?`;
const SQL_WORDS = new Set(["select", "where", "set", "values", "on", "using", "lateral", "unnest", "generate_series", "json_to_recordset", "jsonb_to_recordset"]);

/** Does this string look like a SQL statement (not just a sentence starting with "Select")? */
export function isSql(s: string): boolean {
  if (!SQL_START.test(s)) return false;
  return /\b(FROM|INTO|SET|VALUES|RETURNING|JOIN|WHERE)\b/i.test(s) || /^\s*DELETE\b/i.test(s);
}

/** Tables and operations of one SQL statement (CTEs and sub-selects included). Parameters ($1, ?, :name) are ignored. */
export function sqlOps(sql: string): SqlOp[] {
  const s = stripSql(sql);
  const ops: SqlOp[] = [];
  const cte = new Set<string>();
  for (const m of s.matchAll(new RegExp(String.raw`(?:WITH|,)\s*(?:RECURSIVE\s+)?(${IDENT})\s+AS\s*\(`, "gi"))) cte.add(clean(m[1]!));
  const add = (table: string, op: SqlOp["op"], columns: string[] = []) => {
    const t = clean(table);
    if (!t || cte.has(t) || SQL_WORDS.has(t.toLowerCase())) return;
    const hit = ops.find((o) => o.table === t && o.op === op);
    if (hit) hit.columns = [...new Set([...hit.columns, ...columns])];
    else ops.push({ table: t, op, columns });
  };
  for (const m of s.matchAll(new RegExp(String.raw`\bINSERT\s+(?:IGNORE\s+)?INTO\s+(${QUALIFIED})\s*(?:\(([^)]*)\))?`, "gi"))) add(m[1]!, "write", splitCols(m[2]));
  for (const m of s.matchAll(new RegExp(String.raw`\b(?:REPLACE|UPSERT)\s+INTO\s+(${QUALIFIED})\s*(?:\(([^)]*)\))?`, "gi"))) add(m[1]!, "write", splitCols(m[2]));
  for (const m of s.matchAll(new RegExp(String.raw`\bUPDATE\s+(?:ONLY\s+)?(${QUALIFIED})\s+(?:AS\s+\w+\s+|\w+\s+)?SET\s+([\s\S]*?)(?=\bWHERE\b|\bFROM\b|\bRETURNING\b|$)`, "gi")))
    add(m[1]!, "write", [...m[2]!.matchAll(new RegExp(String.raw`(${IDENT})\s*=`, "g"))].map((c) => clean(c[1]!)));
  for (const m of s.matchAll(new RegExp(String.raw`\bDELETE\s+FROM\s+(?:ONLY\s+)?(${QUALIFIED})`, "gi"))) add(m[1]!, "write");
  for (const m of s.matchAll(new RegExp(String.raw`\bMERGE\s+INTO\s+(${QUALIFIED})`, "gi"))) add(m[1]!, "write");
  // reads: FROM / JOIN, except the target of DELETE FROM
  const selectCols = selectList(s);
  for (const m of s.matchAll(new RegExp(String.raw`\b(FROM|JOIN)\s+(?:ONLY\s+|LATERAL\s+)?(${QUALIFIED})`, "gi"))) {
    const before = s.slice(Math.max(0, m.index! - 12), m.index!);
    if (/DELETE\s*$/i.test(before) && m[1]!.toUpperCase() === "FROM") continue;
    if (s[m.index! + m[0].length] === "(") continue; // function call: generate_series(…)
    add(m[2]!, "read", selectCols);
  }
  return ops;
}

/** CREATE TABLE / ALTER TABLE ADD COLUMN in a migration or schema file. */
export function ddlEntities(file: string, source: string): Fact[] {
  const out: Fact[] = [];
  const s = source.replace(/--[^\n]*/g, (c) => " ".repeat(c.length)).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const lineAt = (i: number) => s.slice(0, i).split("\n").length;
  for (const m of s.matchAll(new RegExp(String.raw`\bCREATE\s+(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${QUALIFIED})\s*\(`, "gi"))) {
    const open = m.index! + m[0].length - 1;
    const close = matchParen(s, open);
    if (close < 0) continue;
    const body = s.slice(open + 1, close);
    const table = clean(m[1]!);
    const columns: Column[] = [];
    const tableKeys: { cols: string[]; key: "primary" | "unique" }[] = [];
    const fks: { cols: string[]; ref: string }[] = [];
    for (const part of splitTop(body)) {
      const p = part.trim();
      if (!p) continue;
      const pk = p.match(/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([^)]*)\)/i);
      if (pk) {
        tableKeys.push({ cols: splitCols(pk[1]), key: "primary" });
        continue;
      }
      const uq = p.match(/^(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*(?:KEY\s+\S+\s*)?\(([^)]*)\)/i);
      if (uq) {
        tableKeys.push({ cols: splitCols(uq[1]), key: "unique" });
        continue;
      }
      const fk = p.match(/^(?:CONSTRAINT\s+\S+\s+)?FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(\S+?)\s*\(\s*([^)]*)\)/i);
      if (fk) {
        fks.push({ cols: splitCols(fk[1]), ref: `${clean(fk[2]!)}.${clean(fk[3]!.split(",")[0]!)}` });
        continue;
      }
      if (/^(CONSTRAINT|CHECK|INDEX|KEY|EXCLUDE)\b/i.test(p)) continue;
      const col = p.match(new RegExp(String.raw`^(${IDENT})\s+([\s\S]*)$`));
      if (!col) continue;
      columns.push(columnOf(clean(col[1]!), col[2]!));
    }
    for (const k of tableKeys) for (const c of columns) if (k.cols.includes(c.name)) c.key ??= k.key;
    for (const f of fks) for (const c of columns) if (f.cols.includes(c.name)) c.references ??= f.ref;
    const loc: Loc = { file, line: lineAt(m.index!), endLine: lineAt(close) };
    out.push({ kind: "entity", name: table, table, fields: columns, framework: "sql", loc });
  }
  for (const m of s.matchAll(new RegExp(String.raw`\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${QUALIFIED})\s+ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(${IDENT})\s+([^;,]*)`, "gi"))) {
    const table = clean(m[1]!);
    if (/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|INDEX)$/i.test(clean(m[2]!))) continue;
    out.push({ kind: "entity", name: table, table, fields: [columnOf(clean(m[2]!), m[3]!)], framework: "sql", loc: { file, line: lineAt(m.index!), endLine: lineAt(m.index!) } });
  }
  return out;
}

function columnOf(name: string, rest: string): Column {
  const type = rest.match(/^\s*((?:"[^"]+"|[A-Za-z_][\w]*)(?:\s+(?:VARYING|PRECISION|WITH(?:OUT)?\s+TIME\s+ZONE))*(?:\s*\([^)]*\))?(?:\s*\[\])?)/i)?.[1]?.trim();
  const c: Column = { name, ...(type ? { type } : {}) };
  // constraints outside CHECK (…): `CHECK (x IS NULL OR (x->>'id') IS NOT NULL)` does not make x required
  let plain = rest;
  for (let m = plain.match(/\bCHECK\s*\(/i); m; m = plain.match(/\bCHECK\s*\(/i)) {
    const open = m.index! + m[0].length - 1;
    const close = matchParen(plain, open);
    if (close < 0) break;
    plain = plain.slice(0, m.index!) + plain.slice(close + 1);
  }
  if (/(?<!\bIS\s+)\bNOT\s+NULL\b/i.test(plain) || /\bPRIMARY\s+KEY\b/i.test(plain)) c.required = true;
  if (/\bPRIMARY\s+KEY\b/i.test(rest)) c.key = "primary";
  else if (/\bUNIQUE\b/i.test(rest)) c.key = "unique";
  const ref = rest.match(/\bREFERENCES\s+(\S+?)\s*(?:\(\s*([^)\s]+)\s*\))?(?:\s|$)/i);
  if (ref) c.references = `${clean(ref[1]!)}${ref[2] ? `.${clean(ref[2])}` : ""}`;
  const def = rest.match(/\bDEFAULT\s+('(?:[^']|'')*'|\S+(?:\([^)]*\))?)/i);
  if (def) c.default = def[1]!;
  const check = rest.match(/\bCHECK\s*\(/i);
  if (check) {
    const open = check.index! + check[0].length - 1;
    const close = matchParen(rest, open);
    if (close > 0) c.check = rest.slice(open + 1, close).replace(/\s+/g, " ").trim();
  }
  return c;
}

function selectList(s: string): string[] {
  const m = s.match(/^\s*(?:WITH[\s\S]*?\)\s*)?SELECT\s+(?:DISTINCT\s+)?([\s\S]*?)\s+FROM\b/i);
  if (!m || /\*/.test(m[1]!)) return [];
  return splitTop(m[1]!)
    .map((c) => c.trim().split(/\s+AS\s+|\s+/i)[0]!.split(".").pop()!)
    .map(clean)
    .filter((c) => /^[A-Za-z_]\w*$/.test(c));
}

function splitCols(s: string | undefined): string[] {
  return s ? s.split(",").map((c) => clean(c.trim())).filter(Boolean) : [];
}

/** Split on commas that are not inside parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function clean(id: string): string {
  const last = id.split(/\s*\.\s*/).pop()!;
  return last.replace(/^["`[]|["`\]]$/g, "");
}

/** Remove comments, string literals and template parameters so keywords are found reliably. */
function stripSql(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/\$\{[^}]*\}/g, "?")
    .replace(/\s+/g, " ");
}

function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  return -1;
}
