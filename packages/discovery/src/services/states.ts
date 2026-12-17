/**
 * Entity states: an enum-typed field (Document.status: DRAFT, PENDING, COMPLETED) and the code that moves
 * it from one value to another. Found from the code each screen and API runs (through its helpers):
 * `status: DocumentStatus.PENDING` in an update is a move to PENDING; `status === DocumentStatus.DRAFT`
 * or `where: { status: DocumentStatus.DRAFT }` is the state it moves from.
 */
import type { KbNode } from "@kbx/spec";

export interface EnumUse {
  /** Values the code sets. */
  to: Set<string>;
  /** Values the code requires first (`=== X`, `where: { field: X }`). */
  from: Set<string>;
  /** Values the code rules out first (`!== X`). */
  notFrom: Set<string>;
}

export interface Transition {
  to: string;
  /** The states it moves from; empty: from any state. */
  from: string[];
  /** The screen or API whose code makes the move. */
  by: string;
  /** No check found in the code: the move is assumed to come from the state declared before it. */
  assumed?: boolean;
}

export interface FieldStates {
  field: string;
  values: string[];
  initial?: string;
  transitions: Transition[];
}

/** Whether `before` (the code up to a match) ends inside a `where: { … }` object (or a condition object). */
function inWhere(before: string): boolean {
  // `where: {`, or an object built for one (`let recipientCondition: any = {`)
  const last = [...before.matchAll(/\b\w*(?:where|condition|filter|criteria)\w*\s*(?::\s*[\w<>[\]]+\s*=|:|=)\s*\{/gi)].pop();
  if (!last) return false;
  let depth = 0;
  for (const ch of before.slice(last.index!)) {
    depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
    if (ch === "}" && depth === 0) return false; // the where object closed before the match
  }
  return depth > 0;
}

/** How a piece of code uses each enum's values: what it sets, and what it checks first. */
export function enumUses(code: string, enums: Map<string, string[]>): Map<string, EnumUse> {
  const out = new Map<string, EnumUse>();
  for (const [name, values] of enums) {
    const re = new RegExp(`\\b${name}\\.(\\w+)\\b`, "g");
    for (const m of code.matchAll(re)) {
      const v = m[1]!;
      if (!values.includes(v)) continue;
      const at = m.index!;
      const before = code.slice(Math.max(0, at - 300), at);
      const after = code.slice(at + m[0].length, at + m[0].length + 8);
      const use = out.get(name) ?? { to: new Set(), from: new Set(), notFrom: new Set() };
      out.set(name, use);
      if (/\bcase\s*$/.test(before)) continue; // a switch that shows a state
      const cmp = before.match(/([!=])==?\s*$/) ?? after.match(/^\s*([!=])==?/);
      if (cmp) {
        (cmp[1] === "!" ? use.notFrom : use.from).add(v);
        continue;
      }
      if (inWhere(before)) {
        use.from.add(v);
        continue;
      }
      // the statement the value sits in: `status: cond ? A : B` or `doc.status = A`
      const tail = before.split(/[,{;(\n]/).pop() ?? "";
      if (/^\s*\w+\s*:/.test(tail) || /[\w$\]]\s*=(?![=>])[^=]*$/.test(tail)) use.to.add(v);
    }
  }
  for (const [k, u] of out) if (!u.to.size && !u.from.size && !u.notFrom.size) out.delete(k);
  return out;
}

const STATE_FIELD = /(status|state|stage|phase)$/i;
const bare = (s: string | undefined) => (s ?? "").replace(/[^\w]/g, "");

/**
 * The states of each enum-typed field of each entity, with the moves the given code makes.
 * `code` maps a screen or API id to the code it runs.
 */
export function entityStates(entities: KbNode[], code: Map<string, string>): Map<string, FieldStates[]> {
  // enum name -> the entity fields typed with it
  const enums = new Map<string, string[]>();
  const fieldsOf = new Map<string, { entity: string; field: string; values: string[]; initial?: string }[]>();
  for (const e of entities) {
    const fields = (e.fm.attrs.fields as { name: string; type?: string; values?: string[]; default?: string }[] | undefined) ?? [];
    for (const f of fields) {
      // a state is a status-like field (status, state, stage, phase); a kind (Field.type) is not
      if (!f.values?.length || !f.type || !STATE_FIELD.test(f.name)) continue;
      const en = f.type.replace(/[[\]?]/g, "");
      enums.set(en, f.values);
      const initial = f.values.includes(bare(f.default)) ? bare(f.default) : undefined;
      fieldsOf.set(en, [...(fieldsOf.get(en) ?? []), { entity: e.fm.id, field: f.name, values: f.values, ...(initial ? { initial } : {}) }]);
    }
  }
  const out = new Map<string, FieldStates[]>();
  if (!enums.size) return out;
  const moves = new Map<string, Transition[]>(); // enum -> moves
  for (const [by, text] of [...code].sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const [en, use] of enumUses(text, enums)) {
      const values = enums.get(en)!;
      // no check in the code: assume it starts from the state declared before the latest one it sets
      // (code that sets PENDING or COMPLETED moves a PENDING document; one that stays PENDING is no move)
      const latest = Math.max(...[...use.to].map((v) => values.indexOf(v)));
      const guess = latest > 0 ? values[latest - 1] : undefined;
      for (const to of use.to) {
        let from = [...use.from].filter((x) => x !== to);
        let assumed = false;
        if (!from.length && use.notFrom.size) from = values.filter((x) => x !== to && !use.notFrom.has(x));
        if (!from.length && !use.from.size && !use.notFrom.size) {
          if (!guess || guess === to) continue;
          (from = [guess]), (assumed = true);
        }
        moves.set(en, [...(moves.get(en) ?? []), { to, from, by, ...(assumed ? { assumed } : {}) }]);
      }
    }
  }
  for (const [en, fields] of fieldsOf)
    for (const f of fields) {
      const list = out.get(f.entity) ?? [];
      list.push({ field: f.field, values: [...f.values], ...(f.initial ? { initial: f.initial } : {}), transitions: (moves.get(en) ?? []).map((t) => ({ ...t, from: [...t.from] })) });
      out.set(f.entity, list);
    }
  return out;
}
