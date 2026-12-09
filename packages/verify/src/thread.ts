import type { KbNode } from "@kbx/spec";
import type { Check } from "./verify.js";

/**
 * The traceability thread, checked link by link: screen action → API → server checks → data → table.
 * Deterministic: it reads only what discovery wrote into the KB (no model, no code re-scan), so the
 * same KB always gives the same verdicts.
 *
 * - warn: a broken or inconsistent link (an action calling an API that does not exist, a write to a
 *   column the table does not declare, a field the form checks but the server does not).
 * - info: a gap worth knowing but often intended (no error message on failure, an API no screen calls).
 */
export function threadChecks(nodes: KbNode[]): Map<string, Check[]> {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const incoming = new Map<string, { rel: string; from: KbNode }[]>();
  for (const n of nodes)
    for (const [rel, ids] of Object.entries(n.fm.edges))
      for (const id of ids ?? []) incoming.set(id, [...(incoming.get(id) ?? []), { rel, from: n }]);
  const hasInteractions = nodes.some((n) => n.fm.type === "Interaction");
  const out = new Map<string, Check[]>();
  const add = (id: string, outcome: Check["outcome"], message: string) => out.set(id, [...(out.get(id) ?? []), { check: "thread", outcome, message }]);
  const title = (id: string) => byId.get(id)?.fm.title ?? id;

  for (const n of nodes) {
    const a = n.fm.attrs as Record<string, unknown>;
    const id = n.fm.id;
    switch (n.fm.type) {
      case "Interaction": {
        const calls = (n.fm.edges.calls ?? []).filter((e) => byId.has(e));
        const unresolved = strings(a.unresolvedCalls);
        for (const c of unresolved) add(id, "warn", `calls \`${c}\`, but no endpoint with that method and path was found`);
        const reactions = list<{ kind: string; branch: string }>(a.reactions);
        if (!calls.length && !unresolved.length) {
          if (!reactions.length && !(n.fm.edges.navigates_to ?? []).length) add(id, "info", "calls no API and shows no visible result (local UI change only?)");
          break;
        }
        // UI rules vs server rules, field by field
        const uiRules = list<Rule>(a.validations);
        const uiFields = new Set(uiRules.map((r) => fieldName(r.field)));
        const linked: string[] = [];
        for (const e of calls) {
          const ep = byId.get(e)!;
          const ea = ep.fm.attrs as Record<string, unknown>;
          const server = list<Rule>(ea.validation);
          const writes = ep.fm.edges.writes ?? [];
          const reads = ep.fm.edges.reads ?? [];
          if (writes.length || reads.length) linked.push(`${ep.fm.title} → ${[...writes, ...reads].map(title).join(", ")}`);
          if (!uiFields.size || !isWrite(ea.method)) continue;
          if (!server.length) {
            add(id, "warn", `the form checks ${[...uiFields].join(", ")} before sending, but ${ep.fm.title} shows no server-side check: a direct API call skips them`);
            continue;
          }
          const serverFields = new Set(server.map((r) => fieldName(r.field)));
          const missing = [...uiFields].filter((f) => !serverFields.has(f));
          if (missing.length) add(id, "info", `checked in the form but not by ${ep.fm.title}: ${missing.join(", ")}`);
        }
        if (calls.length && !reactions.some((r) => r.branch === "error")) add(id, "info", "shows the user nothing when the API call fails (no error message or navigation in an error branch)");
        if (linked.length && !unresolved.length) add(id, "pass", `thread complete: ${n.fm.title} → ${linked.join("; ")}`);
        break;
      }
      case "Endpoint": {
        const method = String(a.method ?? "").toUpperCase();
        const access = list<{ entity: string; op: string; call: string; columns?: string[] }>(a.dataAccess);
        const writes = (n.fm.edges.writes ?? []).filter((e) => byId.has(e));
        if (isWrite(method) && !writes.length && !access.some((d) => d.op === "write") && a.handler !== undefined)
          add(id, "info", `${method} but no data write was found in the handler's code (another service, a queue, or a gap in discovery)`);
        // columns written vs the table's declared columns
        for (const d of access) {
          if (d.op !== "write" || !d.columns?.length) continue;
          const entId = [...writes].find((e) => sameTable(byId.get(e), d.entity));
          const ent = entId ? byId.get(entId) : undefined;
          const fields = list<Column>(ent?.fm.attrs.fields);
          if (!ent || !fields.length) continue;
          const declared = new Set(fields.map((f) => f.name.toLowerCase()));
          const unknown = d.columns.filter((c) => !declared.has(c.toLowerCase()));
          if (unknown.length) add(id, "warn", `\`${d.call}\` writes ${unknown.join(", ")}, which ${ent.fm.title} (${String(ent.fm.attrs.table ?? d.entity)}) does not declare`);
          if (/INSERT/i.test(d.call) || /knex insert/.test(d.call)) {
            const written = new Set(d.columns.map((c) => c.toLowerCase()));
            const empty = fields.filter((f) => f.required && !f.default && f.key !== "primary" && !written.has(f.name.toLowerCase())).map((f) => f.name);
            if (empty.length) add(id, "warn", `\`${d.call}\` inserts into ${String(ent.fm.attrs.table ?? d.entity)} without ${empty.join(", ")}, which is required and has no default`);
          }
        }
        for (const e of [...writes, ...(n.fm.edges.reads ?? [])]) if (byId.get(e)?.fm.attrs.declared === false) add(id, "warn", `uses table ${String(byId.get(e)!.fm.attrs.table)}, which no schema or migration in the repository declares`);
        if (hasInteractions && !(incoming.get(id) ?? []).some((x) => x.rel === "calls")) add(id, "info", "no screen or action in the scanned UI calls it (other clients, jobs, or unused?)");
        break;
      }
      case "Entity": {
        const users = (incoming.get(id) ?? []).filter((x) => x.rel === "reads" || x.rel === "writes");
        if (!users.length && nodes.some((x) => x.fm.type === "Endpoint")) add(id, "info", "no endpoint reads or writes it");
        break;
      }
      case "Integration": {
        if (a.kind === "database" && !(incoming.get(id) ?? []).some((x) => x.from.fm.type === "Entity"))
          add(id, "info", "no entity is stored in it (schemas not found in the repository?)");
        break;
      }
    }
  }
  return out;
}

interface Rule {
  field: string;
  rule: string;
}
interface Column {
  name: string;
  required?: boolean;
  key?: string;
  default?: string;
}

const isWrite = (m: unknown) => /^(POST|PUT|PATCH|DELETE)$/i.test(String(m ?? ""));
/** `form.customerEmail`, `customer_email`, `customerEmail` -> `customeremail`. */
const fieldName = (f: string) => f.split(".").pop()!.replace(/[_-]/g, "").toLowerCase();
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
function sameTable(n: KbNode | undefined, table: string): boolean {
  if (!n) return false;
  const t = table.toLowerCase();
  return String(n.fm.attrs.table ?? "").toLowerCase() === t || n.fm.title.toLowerCase() === t || n.fm.id.toLowerCase().endsWith(t.replace(/s$/, ""));
}
