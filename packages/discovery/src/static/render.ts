import path from "node:path";
import { EDGE_LABELS, nodePath, type EdgeType } from "@kbx/spec";
import type { Draft } from "./derive.js";

/** Relative markdown link between node files, so links work in any viewer (GitHub, MkDocs, editor). */
const linkFrom = (from: Draft) => (id: string, all: Map<string, Draft>) => {
  const t = all.get(id);
  if (!t) return `\`${id}\``;
  const rel = path.posix.relative(path.posix.dirname(nodePath(from.type, from.id)), nodePath(t.type, t.id));
  return `[${t.title}](${rel})`;
};

/** Deterministic, evidence-backed "details" auto block. Regenerated on every discovery run. */
/** Who links to each node, built once per set of drafts (scanning every draft per node is quadratic). */
const incomingCache = new WeakMap<Map<string, Draft>, Map<string, Draft[]>>();
function incomingOf(all: Map<string, Draft>): Map<string, Draft[]> {
  let idx = incomingCache.get(all);
  if (idx) return idx;
  idx = new Map();
  for (const o of all.values()) {
    const targets = new Set(Object.values(o.edges).flatMap((v) => v ?? []));
    for (const t of targets) {
      const list = idx.get(t);
      if (list) list.push(o);
      else idx.set(t, [o]);
    }
  }
  incomingCache.set(all, idx);
  return idx;
}

export function renderDetails(d: Draft, all: Map<string, Draft>): string {
  const lines: string[] = [];
  const link = linkFrom(d);
  const a = d.attrs;

  switch (d.type) {
    case "Endpoint":
      lines.push("| Method | Path | Framework | Handler |", "|---|---|---|---|", `| \`${a.method}\` | \`${a.path}\` | ${a.framework} | ${a.handler ? `\`${a.handler}\`` : "inline"} |`);
      lines.push(...contractLines(a));
      lines.push(...serverRuleLines(a));
      lines.push(...reachLines(a));
      break;
    case "Interaction":
      lines.push(...interactionLines(a));
      break;
    case "Entity":
      lines.push(...entityLines(a));
      break;
    case "Integration":
      if (a.kind === "database") {
        lines.push(`- **Database:** ${a.engine}`, `- **Client library:** \`${a.client}\``);
        if (Array.isArray(a.env) && a.env.length) lines.push(`- **Connection settings (environment variables):** ${code(a.env as string[])}`);
      }
      break;
    case "Page":
      lines.push(`- **Route:** ${a.route ? `\`${a.route}\`` : "_not routed (found by naming convention)_"}`);
      if (a.component) lines.push(`- **Component:** \`${a.component}\``);
      break;
    case "Component":
      if (a.selector) lines.push(`- **Selector:** \`${a.selector}\``);
      if (Array.isArray(a.inputs) && a.inputs.length) lines.push(`- **Inputs (from the parent):** ${code(a.inputs)}`);
      if (Array.isArray(a.outputs) && a.outputs.length) lines.push(`- **Outputs (events to the parent):** ${code(a.outputs)}`);
      if (a.template) lines.push(`- **Template:** \`${a.template}\``);
      if (Array.isArray(a.styles) && a.styles.length) lines.push(`- **Styles:** ${(a.styles as string[]).map((s) => (s === "inline" ? "written in the component" : `\`${s}\``)).join(", ")}`);
      if (Array.isArray(a.unresolvedCalls) && a.unresolvedCalls.length)
        lines.push(`- **Warning: API calls with no matching endpoint:** ${a.unresolvedCalls.map((c) => `\`${c}\``).join(", ")}`);
      lines.push(...componentSpecLines(d, all, (id) => link(id, all)));
      break;
  }

  const rels = Object.entries(d.edges).filter(([, v]) => v && v.length) as [EdgeType, string[]][];
  if (rels.length) {
    lines.push("", "**Relationships**", "");
    for (const [rel, ids] of rels) lines.push(`- ${EDGE_LABELS[rel].out}: ${ids.map((i) => link(i, all)).join(", ")}`);
  }
  const incoming = incomingOf(all).get(d.id) ?? [];
  if (incoming.length) lines.push(`- Used by: ${incoming.map((o) => link(o.id, all)).join(", ")}`);

  const diagram = mermaid(d, all);
  if (diagram) lines.push("", "```mermaid", diagram, "```");

  lines.push("", "**Evidence**", "", ...d.code.map((c) => `- \`${c}\``));
  return lines.join("\n");
}

const code = (xs: unknown) => (Array.isArray(xs) ? xs.map((x) => `\`${x}\``).join(", ") : "");

/** Request, responses and access checks as the handler's code shows them. */
export function contractLines(a: Record<string, unknown>): string[] {
  const r = (a.request ?? {}) as { path?: string[]; query?: string[]; body?: string[]; bodyType?: string; bodyPassThrough?: boolean };
  const out: string[] = [];
  if (r.path?.length) out.push(`- **Path parameters:** ${code(r.path)}`);
  if (r.query?.length) out.push(`- **Query parameters:** ${code(r.query)}`);
  const body = [r.body?.length ? code(r.body) : "", r.bodyType ? `type \`${r.bodyType}\`` : "", r.bodyPassThrough ? "the whole body is passed on (fields not listed in the handler)" : ""].filter(Boolean);
  if (body.length) out.push(`- **Request body:** ${body.join("; ")}`);
  if (Array.isArray(a.responses) && a.responses.length) out.push(`- **Responses:** ${a.responses.map((s) => `\`${s}\``).join(", ")}`);
  if (Array.isArray(a.auth) && a.auth.length) out.push(`- **Access check:** ${code(a.auth)}`);
  return out.length ? ["", "**Interface** (as the handler's code shows it)", "", ...out] : [];
}

/** The handler's path through the code, and the data it reads or writes there. */
export function reachLines(a: Record<string, unknown>): string[] {
  const out: string[] = [];
  const chain = Array.isArray(a.handlerChain) ? (a.handlerChain as string[]) : [];
  if (chain.length > 1) out.push(`- **Handled by:** ${chain.map((c) => `\`${c}\``).join(" → ")}`);
  const data = Array.isArray(a.dataAccess) ? (a.dataAccess as { entity: string; op: string; call: string; ref: string; columns?: string[] }[]) : [];
  if (data.length)
    out.push(`- **Data:** ${data.map((d) => `${d.op === "read" ? "reads" : "writes"} ${d.entity}${d.columns?.length ? ` (${d.columns.join(", ")})` : ""} via \`${d.call}\``).join("; ")}`);
  return out.length ? ["", "**In the code**", "", ...out] : [];
}

interface Column {
  name: string;
  type?: string;
  required?: boolean;
  key?: string;
  references?: string;
  default?: string;
  check?: string;
  values?: string[];
}

/** The entity's fields as the schema declares them: types, required, keys, references, defaults, checks. */
export function entityLines(a: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (a.table) out.push(`- **Table:** \`${a.table}\`${a.store ? ` in the ${a.store}` : ""}`);
  else if (a.store) out.push(`- **Stored in:** ${a.store}`);
  if (a.declared === false) out.push("- **Warning:** The code queries this table, but no schema or migration in the repository declares it.");
  if (out.length) out.push("");
  const fields = (a.fields as Column[]) ?? [];
  if (!fields.length) return out;
  const model = (a.model as { fields?: { name: string; type: string; required?: boolean; key?: string; ref?: string; values?: string[]; maxLength?: number; of?: { name: string; type: string }[] }[]; key?: string[]; implicitKey?: string } | undefined)?.fields;
  if (model?.length) {
    // stack-neutral first; the type as the code spells it last, for the developer
    const m = a.model as { key?: string[]; implicitKey?: string };
    const t = (f: (typeof model)[number]) =>
      f.type === "enum" ? `one of ${(f.values ?? []).join(", ")}` : f.type === "list" && f.of?.length ? `list of ${f.of.length === 1 && f.of[0]!.name === "item" ? f.of[0]!.type : `{ ${f.of.map((x) => `${x.name}: ${x.type}`).join(", ")} }`}` : f.maxLength ? `${f.type}, up to ${f.maxLength}` : f.type;
    out.push("| Field | Type | Required | Key | Points at | Default | As built |", "|---|---|---|---|---|---|---|");
    for (const f of model) {
      const c = fields.find((x) => x.name === f.name);
      out.push(`| ${f.name} | ${t(f).replace(/\|/g, "\\|")} | ${f.required ? "yes" : f.required === false ? "no" : ""} | ${f.key ?? ""} | ${f.ref ?? ""} | ${c?.default ? `\`${c.default}\`` : ""} | ${c?.type ? `\`${c.type}\`` : ""}${c?.check ? ` check \`${c.check.replace(/\|/g, "\\|")}\`` : ""} |`);
    }
    if (!m.key?.length && m.implicitKey) out.push("", `The store adds the key itself (\`${m.implicitKey}\`).`);
    return out;
  }
  const rich = fields.some((f) => f.required || f.key || f.references || f.default || f.check);
  const typeOf = (f: Column) => (f.type ? `\`${f.type}\`` : "") + (f.values?.length ? ` (${f.values.join(", ")})` : "");
  if (!rich) return [...out, "| Field | Type |", "|---|---|", ...fields.map((f) => `| ${f.name} | ${typeOf(f)} |`)];
  out.push("| Field | Type | Required | Key | References | Default | Check |", "|---|---|---|---|---|---|---|");
  for (const f of fields)
    out.push(
      `| ${f.name} | ${typeOf(f)} | ${f.required ? "yes" : ""} | ${f.key ?? ""} | ${f.references ? `\`${f.references}\`` : ""} | ${f.default ? `\`${f.default}\`` : ""} | ${f.check ? `\`${f.check.replace(/\|/g, "\\|")}\`` : ""} |`,
    );
  return out;
}

/** What the server checks before it does anything: validation middleware, schemas, and checks in the handler. */
export function serverRuleLines(a: Record<string, unknown>): string[] {
  const rules = Array.isArray(a.validation) ? (a.validation as (Rule & { in?: string; status?: string; source: string })[]) : [];
  if (!rules.length) return [];
  const out = ["", "**Checked by the server**", "", "| Field | Rule | Message | Status | Checked by |", "|---|---|---|---|---|"];
  for (const r of rules)
    out.push(`| ${r.in && r.in !== "body" ? `${r.in}.` : ""}${r.field} | ${r.rule}${r.value ? ` ${r.value.replace(/\|/g, "\\|")}` : ""} | ${r.message ?? ""} | ${r.status ?? ""} | ${r.source} |`);
  return out;
}

interface Rule {
  field: string;
  rule: string;
  value?: string;
  message?: string;
}

/** customerEmail / customer_email → "customer email" */
const words = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_.-]+/g, " ")
    .toLowerCase()
    .trim();

/** A validation rule in plain words: "at least 1", "a valid email". */
export function ruleWords(r: Pick<Rule, "rule" | "value">): string {
  const v = r.value;
  switch (r.rule) {
    case "required":
      return "required";
    case "email":
      return "a valid email";
    case "min":
      return `at least ${v}`;
    case "max":
      return `at most ${v}`;
    case "minLength":
      return `at least ${v} characters`;
    case "maxLength":
      return `at most ${v} characters`;
    case "length":
      return `${v} characters`;
    case "integer":
    case "int":
      return "a whole number";
    case "number":
    case "numeric":
      return "a number";
    case "pattern":
    case "matches":
      return v ? `matching \`${v}\`` : "in the expected format";
    case "url":
      return "a web address";
    case "uuid":
      return "an id";
    case "date":
    case "isoDate":
      return "a date";
    case "boolean":
      return "yes or no";
    case "in":
    case "enum":
    case "oneOf":
      return v ? `one of ${v}` : "one of the allowed values";
    default:
      return `${words(r.rule)}${v ? ` ${v}` : ""}`;
  }
}

type Reaction = { kind: string; text: string; branch: string };
const reactionWords = (r: Reaction) => (r.kind === "navigate" ? `goes to \`${r.text}\`` : r.kind === "emit" ? `tells the parent (\`${r.text}\`)` : `shows “${r.text}”`);

/**
 * Component spec, one view per reader: what the user can do (plain words, for business and BA),
 * the events with handler, call chain and API (for developers), and the form checks with their
 * messages (for developers and testers). Built only from the component's Interactions.
 */
export function componentSpecLines(d: Draft, all: Map<string, Draft>, link: (id: string) => string): string[] {
  const acts = [...all.values()].filter((x) => x.type === "Interaction" && x.edges.part_of?.includes(d.id)).sort((x, y) => x.id.localeCompare(y.id));
  if (!acts.length) return [];
  const out: string[] = ["", "**What the user can do**", ""];
  for (const x of acts) {
    const a = x.attrs;
    const el = (a.element ?? {}) as { tag?: string; label?: string; control?: string };
    const what = el.label ? `“${el.label}”` : el.control ? `the ${words(el.control)} field` : `\`<${el.tag}>\``;
    const rules = (Array.isArray(a.validations) ? a.validations : []) as Rule[];
    const byField = new Map<string, string[]>();
    for (const r of rules) byField.set(r.field, [...(byField.get(r.field) ?? []), ruleWords(r)]);
    const parts: string[] = [];
    if (byField.size) parts.push(`checks ${[...byField].map(([f, w]) => `${words(f)} (${[...new Set(w)].join(", ")})`).join("; ")}`);
    const calls = x.edges.calls ?? [];
    if (calls.length) parts.push(`sends ${calls.map(link).join(", ")}`);
    const reactions = (Array.isArray(a.reactions) ? a.reactions : []) as Reaction[];
    const ok = reactions.filter((r) => r.branch !== "error").map(reactionWords);
    const bad = reactions.filter((r) => r.branch === "error").map(reactionWords);
    if (ok.length) parts.push(`${calls.length ? "on success " : ""}${ok.join(", ")}`);
    if (bad.length) parts.push(`on error ${bad.join(", ")}`);
    else if (calls.length) parts.push("_no message when it fails_");
    out.push(`- ${what} (${a.event}): ${parts.length ? parts.join("; ") : "_no visible effect found_"}.`);
  }
  out.push("", "**Events**", "", "| Element | Event | Handler | Runs | API | After |", "|---|---|---|---|---|---|");
  for (const x of acts) {
    const a = x.attrs;
    const el = (a.element ?? {}) as { tag?: string; label?: string; control?: string };
    const chain = Array.isArray(a.chain) ? (a.chain as string[]) : [];
    const reactions = (Array.isArray(a.reactions) ? a.reactions : []) as Reaction[];
    out.push(
      `| \`<${el.tag}>\`${el.label ? ` “${el.label.replace(/\|/g, "\\|")}”` : ""} | \`${a.event}\` | ${a.handler ? `\`${String(a.handler).replace(/\|/g, "\\|")}\`` : ""} | ${chain.map((c) => `\`${c}\``).join(" → ")} | ${(x.edges.calls ?? []).map(link).join(", ")} | ${reactions.map((r) => `${r.branch === "error" ? "error: " : ""}${reactionWords(r)}`).join("; ").replace(/\|/g, "\\|")} |`,
    );
  }
  const rules = new Map<string, Rule>();
  for (const x of acts) for (const r of (Array.isArray(x.attrs.validations) ? x.attrs.validations : []) as Rule[]) rules.set(`${r.field}|${r.rule}|${r.value ?? ""}`, r);
  if (rules.size) {
    out.push("", "**Checked in the form**", "", "| Field | Rule | Message shown |", "|---|---|---|");
    for (const r of rules.values()) out.push(`| ${r.field} | ${ruleWords(r)} | ${(r.message ?? "").replace(/\|/g, "\\|")} |`);
  }
  return out;
}

/** The action as a reader needs it: where, what it runs, what is checked first, what the user sees after. */
export function interactionLines(a: Record<string, unknown>): string[] {
  const el = (a.element ?? {}) as { tag?: string; label?: string; control?: string };
  const out: string[] = [
    `- **Element:** \`<${el.tag}>\`${el.label ? ` “${el.label}”` : ""}${el.control ? ` (control \`${el.control}\`)` : ""}`,
    `- **Event:** \`${a.event}\``,
  ];
  if (a.handler) out.push(`- **Handler:** \`${a.handler}\``);
  const chain = Array.isArray(a.chain) ? (a.chain as string[]) : [];
  if (chain.length) out.push(`- **Runs:** ${chain.map((c) => `\`${c}\``).join(" → ")}`);
  const rules = Array.isArray(a.validations) ? (a.validations as Rule[]) : [];
  if (rules.length) {
    out.push("", "**Checked before sending**", "", "| Field | Rule | Message shown |", "|---|---|---|");
    for (const r of rules) out.push(`| ${r.field} | ${r.rule}${r.value ? ` ${r.value}` : ""} | ${r.message ?? ""} |`);
  }
  const reactions = Array.isArray(a.reactions) ? (a.reactions as { kind: string; text: string; branch: string }[]) : [];
  if (reactions.length) {
    out.push("", "**What the user sees after**", "");
    for (const r of reactions)
      out.push(
        `- ${r.branch === "error" ? "On error" : "On success"}: ${r.kind === "navigate" ? `goes to \`${r.text}\`` : r.kind === "emit" ? `sends event \`${r.text}\` to the parent component` : `message “${r.text}”`}`,
      );
  }
  if (Array.isArray(a.unresolvedCalls) && a.unresolvedCalls.length) out.push("", `- **Warning: API calls with no matching endpoint:** ${code(a.unresolvedCalls)}`);
  return out;
}

/** Small neighbourhood diagram: what this node touches, two hops out. */
function mermaid(d: Draft, all: Map<string, Draft>): string | undefined {
  if (!["Page", "Component", "Endpoint", "Module", "Interaction"].includes(d.type)) return undefined;
  const edges: string[] = [];
  const nodes = new Map<string, Draft>();
  const visit = (n: Draft, depth: number) => {
    nodes.set(n.id, n);
    if (depth === 0) return;
    for (const rel of ["renders", "calls", "reads", "writes", "navigates_to"] as EdgeType[])
      for (const t of n.edges[rel] ?? []) {
        const tn = all.get(t);
        if (!tn) continue;
        edges.push(`  ${safe(n.id)} -->|${rel}| ${safe(t)}`);
        visit(tn, depth - 1);
      }
  };
  if (d.type === "Module") {
    nodes.set(d.id, d);
    for (const o of all.values()) if (o.edges.part_of?.includes(d.id)) {
      nodes.set(o.id, o);
      edges.push(`  ${safe(o.id)} -.->|part of| ${safe(d.id)}`);
    }
  } else visit(d, 3);
  if (!edges.length) return undefined;
  const shape = (n: Draft) =>
    n.type === "Page" ? `[["${n.title}"]]` : n.type === "Endpoint" ? `(["${n.title}"])` : n.type === "Entity" ? `[("${n.title}")]` : n.type === "Module" ? `{{"${n.title}"}}` : `["${n.title}"]`;
  return ["flowchart LR", ...[...nodes.values()].map((n) => `  ${safe(n.id)}${shape(n)}`), ...uniq(edges)].join("\n");
}

const safe = (id: string) => id.replace(/[^A-Za-z0-9_]/g, "_");
const uniq = <T>(a: T[]) => [...new Set(a)];
