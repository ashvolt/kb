/**
 * OpenAPI 3.1 from the KB: one operation per Endpoint, with path/query parameters and a request body
 * built from what the server checks (`attrs.validation`) and what the handler reads (`attrs.request`),
 * the status codes the code returns, and entity schemas from the data model. Nothing is guessed:
 * response bodies the code does not show stay undescribed, and every operation carries `x-kbx-id`
 * so a reader can go back to the KB page and its evidence.
 */
import YAML from "yaml";
import { contractOf, modelOf, type ContractBody, type KbNode, type Manifest, type ModelField } from "@kbx/spec";
import { firstSentence, summaryOf } from "./query.js";

interface Rule {
  field: string;
  rule: string;
  value?: string;
  message?: string;
  in?: string;
  status?: string | number;
}
interface Request {
  path?: string[];
  query?: string[];
  body?: string[];
}
type Schema = Record<string, unknown>;

const METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
const STATUS: Record<number, string> = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No content",
  301: "Moved permanently",
  302: "Found (redirect)",
  304: "Not modified",
  400: "Bad request",
  401: "Not signed in",
  403: "Forbidden",
  404: "Not found",
  409: "Conflict",
  410: "Gone",
  422: "Unprocessable",
  429: "Too many requests",
  500: "Server error",
  502: "Bad gateway",
  503: "Unavailable",
};

/** OpenAPI path for a route: /orders/:id → /orders/{id}, /files/* → /files/{path}. */
export function openApiPath(route: string): string {
  return route.replace(/:(\w+)/g, "{$1}").replace(/\/\*$/, "/{path}");
}

/** JSON schema for one field, from its server-side rules. */
export function fieldSchema(rules: Rule[]): Schema {
  const s: Schema = {};
  const messages: string[] = [];
  const num = (v?: string) => (v !== undefined && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
  for (const r of rules) {
    switch (r.rule) {
      case "email":
        (s.type = "string"), (s.format = "email");
        break;
      case "integer":
      case "int":
        s.type = "integer";
        break;
      case "number":
      case "numeric":
      case "float":
      case "decimal":
        s.type ??= "number";
        break;
      case "boolean":
        s.type = "boolean";
        break;
      case "uuid":
        (s.type = "string"), (s.format = "uuid");
        break;
      case "url":
        (s.type = "string"), (s.format = "uri");
        break;
      case "date":
      case "isoDate":
        (s.type = "string"), (s.format = "date-time");
        break;
      case "array":
        s.type = "array";
        break;
      case "min":
        if (num(r.value) !== undefined) s.minimum = num(r.value);
        break;
      case "max":
        if (num(r.value) !== undefined) s.maximum = num(r.value);
        break;
      case "minLength":
        if (num(r.value) !== undefined) s.minLength = num(r.value);
        break;
      case "maxLength":
        if (num(r.value) !== undefined) s.maxLength = num(r.value);
        break;
      case "length":
        if (num(r.value) !== undefined) (s.minLength = num(r.value)), (s.maxLength = num(r.value));
        break;
      case "pattern":
      case "matches":
        if (r.value) s.pattern = r.value;
        break;
      case "in":
      case "enum":
      case "oneOf":
        if (r.value) s.enum = r.value.split(/\s*[,|]\s*/).map((x) => x.replace(/^['"]|['"]$/g, "")).filter(Boolean);
        break;
    }
    if (r.message) messages.push(r.message);
  }
  if (!s.type) s.type = s.minimum !== undefined || s.maximum !== undefined ? "number" : "string";
  if (messages.length) s.description = `Messages: ${[...new Set(messages)].map((m) => `“${m}”`).join(", ")}`;
  return s;
}

const schemaName = (title: string) => title.replace(/[^\w]+/g, "") || "Entity";

/**
 * JSON Schema of one field of the neutral model. `refTo` gives the schema reference of an entity id (OpenAPI:
 * #/components/schemas/X; model.schema.json: #/$defs/X). A reference field holds the other record's key.
 */
export function neutralSchema(f: ModelField, refTo: (id: string) => string | undefined): Schema {
  const s: Schema = {};
  switch (f.type) {
    case "integer":
      s.type = "integer";
      break;
    case "number":
      s.type = "number";
      break;
    case "decimal":
      (s.type = "string"), (s.format = "decimal");
      break;
    case "boolean":
      s.type = "boolean";
      break;
    case "date":
      (s.type = "string"), (s.format = "date");
      break;
    case "datetime":
      (s.type = "string"), (s.format = "date-time");
      break;
    case "time":
      (s.type = "string"), (s.format = "time");
      break;
    case "uuid":
      (s.type = "string"), (s.format = "uuid");
      break;
    case "json":
      s.type = "object";
      break;
    case "binary":
      (s.type = "string"), (s.contentEncoding = "base64");
      break;
    case "enum":
      (s.type = "string"), (s.enum = f.values ?? []);
      break;
    case "list": {
      s.type = "array";
      const of = f.of ?? [];
      if (of.length === 1 && of[0]!.name === "item") s.items = neutralSchema(of[0]!, refTo);
      else if (of.length) s.items = objectSchema(of, refTo);
      break;
    }
    case "object":
      Object.assign(s, f.of?.length ? objectSchema(f.of, refTo) : { type: "object" });
      break;
    case "unknown":
      break;
    default:
      s.type = "string";
  }
  if (f.ref) {
    const r = refTo(f.ref);
    s["x-kbx-references"] = r ?? f.ref;
  }
  if (f.maxLength !== undefined) s.maxLength = f.maxLength;
  if (f.default !== undefined) s.default = f.type === "integer" || f.type === "number" ? Number(f.default) : f.type === "boolean" ? f.default === "true" : f.default;
  if (f.derived) s.description = `Worked out: ${f.derived.formula}${f.derived.source ? ` (${f.derived.source})` : ""}`;
  return s;
}

export function objectSchema(fields: ModelField[], refTo: (id: string) => string | undefined): Schema {
  const properties = Object.fromEntries(fields.map((f) => [f.name, neutralSchema(f, refTo)]));
  const required = fields.filter((f) => f.required).map((f) => f.name);
  return { type: "object", properties, ...(required.length ? { required } : {}) };
}

/** JSON Schema 2020-12 of every entity's neutral model (model.schema.json): one $defs entry per entity. */
export function buildModelSchema(nodes: KbNode[], title: string): Record<string, unknown> {
  const ents = nodes.filter((n) => n.fm.type === "Entity" && n.fm.status !== "deprecated").sort((a, b) => a.fm.id.localeCompare(b.fm.id));
  const names = new Map(ents.map((e) => [e.fm.id, schemaName(e.fm.title)]));
  const refTo = (id: string) => (names.has(id) ? `#/$defs/${names.get(id)}` : undefined);
  const defs: Record<string, Schema> = {};
  for (const e of ents) {
    const m = modelOf(e);
    if (!m.fields.length) continue;
    defs[names.get(e.fm.id)!] = {
      ...objectSchema(m.fields, refTo),
      ...(m.key?.length ? { "x-kbx-key": m.key } : m.implicitKey ? { "x-kbx-key": [m.implicitKey], "x-kbx-key-added-by-store": true } : {}),
      ...(m.lifecycle?.length ? { "x-kbx-lifecycle": m.lifecycle } : {}),
      "x-kbx-id": e.fm.id,
    };
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "model.schema.json",
    title: `${title}: data model`,
    description: "Generated by kbx from the knowledge base: each object's fields in stack-neutral types, with keys, references and lifecycle. No framework types.",
    $defs: defs,
  };
}

export interface OpenApiResult {
  doc: Record<string, unknown>;
  /** Endpoints left out (no concrete method), as "id: reason". */
  skipped: string[];
}

export function buildOpenApi(nodes: KbNode[], manifest: Pick<Manifest, "product" | "view">): OpenApiResult {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const live = nodes.filter((n) => n.fm.status !== "deprecated");
  const product = live.find((n) => n.fm.type === "Product");
  const paths: Record<string, Record<string, unknown>> = {};
  const skipped: string[] = [];
  const tags = new Map<string, string>();
  const entNames = new Map(live.filter((n) => n.fm.type === "Entity" && modelOf(n).fields.length).map((n) => [n.fm.id, schemaName(n.fm.title)]));
  const refTo = (id: string) => (entNames.has(id) ? `#/components/schemas/${entNames.get(id)}` : undefined);
  const bodySchema = (b: ContractBody): Schema | undefined => {
    const r = b.ref ? refTo(b.ref) : undefined;
    const one: Schema | undefined = r ? { $ref: r } : b.fields?.length ? { type: "object", properties: Object.fromEntries(b.fields.map((f) => [f.name, {}])) } : undefined;
    return one && b.list ? { type: "array", items: one } : one;
  };

  for (const e of live.filter((n) => n.fm.type === "Endpoint").sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
    const a = e.fm.attrs;
    const method = String(a.method ?? "").toLowerCase();
    const route = String(a.rawPath ?? a.path ?? "");
    if (!METHODS.has(method) || !route.startsWith("/")) {
      skipped.push(`${e.fm.id}: method ${a.method ?? "unknown"}`);
      continue;
    }
    const p = openApiPath(route);
    const rules = (Array.isArray(a.validation) ? a.validation : []) as Rule[];
    const req = (a.request ?? {}) as Request;
    const rulesFor = (field: string, where: string[]) => rules.filter((r) => r.field === field && where.includes(r.in ?? "body"));

    const parameters: Schema[] = [];
    for (const name of [...p.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))
      parameters.push({ name, in: "path", required: true, schema: fieldSchema(rulesFor(name, ["params", "param", "path"])) });
    const queryNames = [...new Set([...(req.query ?? []), ...rules.filter((r) => r.in === "query").map((r) => r.field)])];
    for (const name of queryNames) {
      const rs = rulesFor(name, ["query"]);
      parameters.push({ name, in: "query", required: rs.some((r) => r.rule === "required"), schema: fieldSchema(rs) });
    }

    const op: Record<string, unknown> = { operationId: e.fm.id, summary: e.fm.title };
    const summary = firstSentence(summaryOf(e));
    if (summary) op.description = summary;
    const mod = (e.fm.edges.part_of ?? []).map((id) => byId.get(id)).find((n) => n?.fm.type === "Module");
    if (mod) {
      op.tags = [mod.fm.title];
      tags.set(mod.fm.title, firstSentence(summaryOf(mod)));
    }
    if (parameters.length) op.parameters = parameters;

    const contract = contractOf(e);
    const bodyNames = [...new Set([...(req.body ?? []), ...rules.filter((r) => !r.in || r.in === "body").map((r) => r.field)])].filter((f) => !f.includes("."));
    const bodyRef = contract.request.body?.ref ? refTo(contract.request.body.ref) : undefined;
    if (bodyRef && !bodyNames.length && method !== "get" && method !== "head") op.requestBody = { required: true, content: { "application/json": { schema: { $ref: bodyRef } } } };
    else if (bodyNames.length && method !== "get" && method !== "head") {
      const properties: Record<string, Schema> = {};
      const required: string[] = [];
      // the object the handler writes gives each field its type; the server's checks add their limits
      const target = contract.request.body?.ref ?? ((e.fm.edges.writes ?? []).length === 1 ? e.fm.edges.writes![0] : undefined);
      const tn = target ? byId.get(target) : undefined;
      const model = tn?.fm.type === "Entity" ? modelOf(tn).fields : [];
      for (const f of bodyNames) {
        const rs = rulesFor(f, ["body"]);
        const mf = model.find((x) => x.name === f);
        const typed = rs.some((r) => ["email", "integer", "int", "number", "numeric", "float", "decimal", "boolean", "uuid", "url", "date", "isoDate", "array", "in", "enum", "oneOf"].includes(r.rule));
        properties[f] = mf && !typed ? { ...neutralSchema(mf, refTo), ...Object.fromEntries(Object.entries(fieldSchema(rs)).filter(([k]) => k !== "type")) } : fieldSchema(rs);
        if (rs.some((r) => r.rule === "required")) required.push(f);
      }
      op.requestBody = { required: required.length > 0, content: { "application/json": { schema: { type: "object", properties, ...(required.length ? { required } : {}) } } } };
    }

    const codes = new Map<string, Schema>();
    for (const r of contract.responses) {
      const body = r.body ? bodySchema(r.body) : undefined;
      codes.set(String(r.status), { description: `${STATUS[r.status] ?? `Status ${r.status}`}${r.seen ? "" : ": from the access check or validation, not written in the handler"}`, ...(body ? { content: { "application/json": { schema: body } } } : {}) });
    }
    for (const r of rules) if (r.status) codes.set(String(r.status), { description: `${STATUS[Number(r.status)] ?? `Status ${r.status}`}: a check failed` });
    op.responses = codes.size
      ? Object.fromEntries([...codes].sort(([x], [y]) => x.localeCompare(y)))
      : { default: { description: "Responses not found in the code" } };

    if (contract.access?.length) op["x-kbx-access"] = contract.access;
    const guards = (e.fm.edges.guarded_by ?? []).map((id) => byId.get(id)?.fm.title ?? id);
    if (guards.length) op["x-kbx-roles"] = guards;
    const data = [...(e.fm.edges.reads ?? []).map((id) => `reads ${byId.get(id)?.fm.title ?? id}`), ...(e.fm.edges.writes ?? []).map((id) => `writes ${byId.get(id)?.fm.title ?? id}`)];
    if (data.length) op["x-kbx-data"] = data;
    op["x-kbx-id"] = e.fm.id;
    (paths[p] ??= {})[method] = op;
  }

  const schemas: Record<string, Schema> = {};
  for (const ent of live.filter((n) => n.fm.type === "Entity").sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
    const m = modelOf(ent);
    if (!m.fields.length) continue;
    schemas[schemaName(ent.fm.title)] = { ...objectSchema(m.fields, refTo), "x-kbx-id": ent.fm.id };
  }

  const doc: Record<string, unknown> = {
    openapi: "3.1.0",
    info: {
      title: product?.fm.title ?? manifest.product,
      version: manifest.view,
      description: "Generated by kbx from the knowledge base: what the code shows, nothing guessed. Request bodies come from the server-side checks; a response body is described when the handler's data access shows which object it sends back. Access names roles, not code. `x-kbx-id` names the KB page of each operation.",
    },
    paths: Object.fromEntries(Object.entries(paths).sort(([x], [y]) => x.localeCompare(y))),
  };
  if (tags.size) doc.tags = [...tags].sort(([x], [y]) => x.localeCompare(y)).map(([name, description]) => (description ? { name, description } : { name }));
  if (Object.keys(schemas).length) doc.components = { schemas };
  return { doc, skipped };
}

export interface OpenApiComparison {
  /** "METHOD /path" in the KB, not in the other file. */
  onlyKb: string[];
  /** "METHOD /path" in the other file, not in the KB. */
  onlyFile: string[];
  /** Differences in operations both have (required body fields). */
  differences: string[];
}

const opKey = (method: string, p: string) => `${method.toUpperCase()} ${p.replace(/\{[^}]+\}/g, "{}").replace(/\/+$/, "") || "/"}`;

/** Parse an OpenAPI / Swagger document (JSON or YAML). */
export function parseOpenApi(text: string): Record<string, unknown> {
  const t = text.trim();
  return (t.startsWith("{") ? JSON.parse(t) : YAML.parse(t)) as Record<string, unknown>;
}

/** Compare the KB's API with an existing OpenAPI / Swagger document (e.g. one the team maintains). */
export function compareOpenApi(kb: Record<string, unknown>, other: Record<string, unknown>): OpenApiComparison {
  const ops = (doc: Record<string, unknown>) => {
    const out = new Map<string, { path: string; op: Record<string, unknown> }>();
    const base = typeof doc.basePath === "string" ? doc.basePath.replace(/\/$/, "") : ""; // Swagger 2
    for (const [p, item] of Object.entries((doc.paths ?? {}) as Record<string, Record<string, unknown>>))
      for (const [m, op] of Object.entries(item ?? {})) if (METHODS.has(m)) out.set(opKey(m, base + p), { path: p, op: op as Record<string, unknown> });
    return out;
  };
  const resolve = (doc: Record<string, unknown>, s: unknown): Record<string, unknown> | undefined => {
    const x = s as Record<string, unknown> | undefined;
    const ref = typeof x?.$ref === "string" ? x.$ref : undefined;
    if (!ref) return x;
    return ref.replace(/^#\//, "").split("/").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], doc) as Record<string, unknown> | undefined;
  };
  const requiredBody = (doc: Record<string, unknown>, op: Record<string, unknown>): string[] | undefined => {
    const rb = resolve(doc, op.requestBody);
    const content = rb?.content as Record<string, { schema?: unknown }> | undefined;
    let schema = content ? resolve(doc, (content["application/json"] ?? Object.values(content)[0])?.schema) : undefined;
    if (!schema) {
      const p = ((op.parameters ?? []) as Record<string, unknown>[]).find((x) => x.in === "body"); // Swagger 2
      schema = p ? resolve(doc, p.schema) : undefined;
    }
    return schema ? ((schema.required ?? []) as string[]) : undefined;
  };
  const a = ops(kb);
  const b = ops(other);
  const differences: string[] = [];
  for (const [k, x] of a) {
    const y = b.get(k);
    if (!y) continue;
    const ra = requiredBody(kb, x.op);
    const rb = requiredBody(other, y.op);
    if (!ra || !rb) continue;
    const notChecked = rb.filter((f) => !ra.includes(f));
    const notDocumented = ra.filter((f) => !rb.includes(f));
    if (notChecked.length) differences.push(`${k}: required in the file, but the server does not check ${notChecked.join(", ")}`);
    if (notDocumented.length) differences.push(`${k}: the server requires ${notDocumented.join(", ")}, the file does not`);
  }
  return { onlyKb: [...a.keys()].filter((k) => !b.has(k)).sort(), onlyFile: [...b.keys()].filter((k) => !a.has(k)).sort(), differences };
}
