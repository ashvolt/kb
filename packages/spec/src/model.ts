/**
 * The stack-neutral data model and API contract: what a rebuild in any stack needs, with no framework words.
 *
 * An Entity carries `attrs.model` (fields with neutral types, required, keys, references, defaults, derived values
 * with a formula) and, separately, `attrs.asBuilt` (the framework and the types as the code spells them). An
 * Endpoint carries `attrs.contract`: parameters, the body, each answer with its status and body, and the access it
 * needs named as roles, not code. `modelOf` and `contractOf` give the view every reader uses: the stored value when
 * there is one (a person may have written or corrected it), else one made from the older attributes, with the
 * lifecycle joined in from `attrs.states`.
 */
import type { KbNode } from "./schema.js";

export type NeutralType =
  | "string"
  | "text"
  | "integer"
  | "number"
  | "decimal"
  | "boolean"
  | "date"
  | "datetime"
  | "time"
  | "uuid"
  | "id"
  | "json"
  | "binary"
  | "enum"
  | "object"
  | "list"
  | "reference"
  /** The code gives no type. */
  | "unknown";

export const NEUTRAL_TYPES: NeutralType[] = ["string", "text", "integer", "number", "decimal", "boolean", "date", "datetime", "time", "uuid", "id", "json", "binary", "enum", "object", "list", "reference", "unknown"];

export interface ModelField {
  name: string;
  type: NeutralType;
  required?: boolean;
  key?: "primary" | "unique";
  /** The entity a reference points to: an Entity id when the KB has it, else the name the code gives. */
  ref?: string;
  values?: string[];
  /** The longest text the store keeps (VARCHAR(200), @Column(length = 200), String(200)). */
  maxLength?: number;
  default?: string;
  /** list: what each entry is; object: its fields. */
  of?: ModelField[];
  /** A value worked out from others, with its formula and where the formula comes from. */
  derived?: { formula: string; source?: string };
}

export interface Lifecycle {
  field: string;
  initial?: string;
  states: string[];
  moves: { from: string[]; to: string }[];
}

export interface EntityModel {
  fields: ModelField[];
  /** The fields that identify one record. */
  key?: string[];
  /** The store adds the key itself (a document id): not a declared field. */
  implicitKey?: string;
  lifecycle?: Lifecycle[];
}

export interface AsBuilt {
  framework?: string;
  /** Each field's type as the code spells it. */
  types?: Record<string, string>;
  table?: string;
}

export interface ContractParam {
  name: string;
  type?: NeutralType;
  required?: boolean;
}

export interface ContractBody {
  ref?: string;
  list?: boolean;
  fields?: ContractParam[];
  /** The whole request body is passed on: its fields are those of `ref` or not listed. */
  passThrough?: boolean;
}

export interface ContractResponse {
  status: number;
  /** What the answer means: done, created, refused, not found... */
  meaning: string;
  body?: ContractBody;
  /** false: not written in the handler (a refusal an access check or validation gives). */
  seen: boolean;
}

export interface ApiContract {
  request: { path: ContractParam[]; query: ContractParam[]; body?: ContractBody };
  responses: ContractResponse[];
  /** Who may call it: role names, or "signed in" when the check names none. */
  access?: string[];
}

// ---------------------------------------------------------------------------- types

const TYPE_WORDS: [RegExp, NeutralType][] = [
  [/^(objectid|schema\.types\.objectid|mongoose\.schema\.types\.objectid|types\.objectid)$/, "id"],
  [/^(uuid|uuidfield|guid)$/, "uuid"],
  [/^(string|str|varchar|char|charfield|citext|nvarchar|character varying|emailfield|slugfield|urlfield|nchar)$/, "string"],
  [/^(text|textfield|clob|longtext|mediumtext)$/, "text"],
  [/^(int|integer|int4|int8|bigint|smallint|tinyint|long|short|byte|biginteger|integerfield|bigintegerfield|smallintegerfield|positiveintegerfield|serial|bigserial|autofield|bigautofield|increments)$/, "integer"],
  [/^(number|float|double|real|float4|float8|floatfield|double precision)$/, "number"],
  [/^(decimal|numeric|bigdecimal|money|decimalfield|decimal128|schema\.types\.decimal128)$/, "decimal"],
  [/^(boolean|bool|booleanfield|bit)$/, "boolean"],
  [/^(date|localdate|datefield)$/, "date"],
  [/^(datetime|timestamp|timestamptz|instant|localdatetime|offsetdatetime|zoneddatetime|datetimefield|date_time)$/, "datetime"],
  [/^(time|localtime|timefield)$/, "time"],
  [/^(json|jsonb|jsonfield|mixed|schema\.types\.mixed|dict|map|object)$/, "json"],
  [/^(buffer|bytes|blob|bytea|binary|binaryfield|byte\[\])$/, "binary"],
  [/^(array|list|set|collection)$/, "list"],
];

/**
 * A type as the code spells it in a neutral word. Mongoose `Date` is a moment (datetime), as JavaScript's Date
 * always is; a SQL or Java `date` is a day.
 */
export function neutralType(raw: string | undefined, framework?: string): NeutralType {
  if (!raw) return "unknown";
  let t = raw.trim().replace(/^(sa|sqlalchemy|models|db|types|java\.(util|time|math)|prisma)\./i, "").replace(/\(.*$/, "").replace(/\?$/, "").toLowerCase();
  const generic = t.match(/^(list|set|collection|array|optional)<\s*(.+)\s*>$/) ?? t.match(/^(list|set|optional)\[\s*(.+)\s*\]$/);
  if (generic) return generic[1] === "optional" ? neutralType(generic[2], framework) : "list";
  if (t.endsWith("[]")) return t === "byte[]" ? "binary" : "list";
  if (t === "date" && (framework === "mongoose" || framework === "typeorm-js")) return "datetime";
  if (t === "enum" || t === "enumtype") return "enum";
  for (const [re, n] of TYPE_WORDS) if (re.test(t)) return n;
  t = t.split(".").pop()!;
  for (const [re, n] of TYPE_WORDS) if (re.test(t)) return n;
  // a class or type name of the app's own (an embedded type, a DTO): an object
  return /^[A-Z]/.test(raw.trim()) ? "object" : "unknown";
}

// ---------------------------------------------------------------------------- entities

interface Column {
  name: string;
  type?: string;
  required?: boolean;
  key?: "primary" | "unique";
  references?: string;
  default?: string;
  values?: string[];
  list?: boolean;
  of?: Column[];
}

/** The neutral fields of columns as an extractor gives them. `refOf` turns a referenced name into an Entity id. */
/** Frameworks where a field the schema says nothing about may be empty. */
const OPTIONAL_BY_DEFAULT = new Set(["mongoose", "sqlalchemy", "sqlmodel", "jpa", "sequelize", "knex", "sql"]);

export function modelFields(columns: Column[], framework?: string, refOf: (name: string) => string | undefined = () => undefined): ModelField[] {
  const optional = !!framework && OPTIONAL_BY_DEFAULT.has(framework);
  return columns.map((c) => {
    let type: NeutralType = c.list || c.type === "array" ? "list" : neutralType(c.type, framework);
    if (c.values?.length) type = "enum";
    if (c.references && type !== "list") type = "reference";
    if (!c.list && c.type !== "array" && c.of?.length && type !== "list") type = "object";
    const target = c.references?.split(".")[0];
    const f: ModelField = { name: c.name, type };
    if (c.required !== undefined) f.required = c.required;
    else if (optional) f.required = false;
    if (c.key) f.key = c.key;
    if (target) f.ref = refOf(target) ?? target;
    if (c.values?.length) f.values = [...c.values];
    const len = (type === "string" || type === "text") && c.type?.match(/^(?:n?varchar|character varying|n?char|string)\s*\(\s*(\d+)/i)?.[1];
    if (len) f.maxLength = Number(len);
    if (c.default !== undefined) f.default = c.default;
    if (c.of?.length) f.of = modelFields(c.of, framework, refOf);
    return f;
  });
}

/** What the code spells, kept for the developer book's As built appendix. */
export function asBuiltOf(columns: Column[], framework?: string, table?: string): AsBuilt {
  const types = Object.fromEntries(columns.filter((c) => c.type).map((c) => [c.name, c.type!]));
  return { ...(framework ? { framework } : {}), ...(Object.keys(types).length ? { types } : {}), ...(table ? { table } : {}) };
}

/** Document stores add their own key. */
const IMPLICIT_KEY: Record<string, string> = { mongoose: "_id" };

export function entityModel(columns: Column[], framework?: string, refOf?: (name: string) => string | undefined): EntityModel {
  const fields = modelFields(columns, framework, refOf);
  const key = fields.filter((f) => f.key === "primary").map((f) => f.name);
  const implicit = !key.length && framework ? IMPLICIT_KEY[framework] : undefined;
  return { fields, ...(key.length ? { key } : {}), ...(implicit ? { implicitKey: implicit } : {}) };
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * The model of an Entity as every reader sees it: `attrs.model` when the KB holds one, else made from `attrs.fields`;
 * its lifecycle from `attrs.states` (the moves the code makes), with the first state from the model's lifecycle
 * (a person wrote it), else the field's default.
 */
export function modelOf(n: KbNode): EntityModel {
  const a = n.fm.attrs;
  const stored = a.model as EntityModel | undefined;
  const model: EntityModel = stored?.fields ? { ...stored, fields: stored.fields } : entityModel(arr<Column>(a.fields), typeof a.framework === "string" ? a.framework : undefined);
  const written = new Map(arr<Lifecycle>(model.lifecycle).map((l) => [l.field, l]));
  const lifecycle: Lifecycle[] = [];
  for (const s of arr<{ field?: string; values?: string[]; initial?: string; transitions?: { from?: string | string[]; to?: string }[] }>(a.states)) {
    const field = s.field ?? "status";
    const w = written.get(field);
    written.delete(field);
    const def = model.fields.find((f) => f.name === field)?.default;
    const moves = arr<{ from?: string | string[]; to?: string }>(s.transitions)
      .filter((t) => t.to)
      .map((t) => ({ from: t.from === undefined ? [] : ([] as string[]).concat(t.from), to: t.to! }));
    lifecycle.push({ field, ...((w?.initial ?? s.initial ?? def) ? { initial: w?.initial ?? s.initial ?? def } : {}), states: [...(w?.states?.length ? w.states : (s.values ?? []))], moves: w?.moves?.length ? w.moves : moves });
  }
  lifecycle.push(...written.values());
  return { ...model, ...(lifecycle.length ? { lifecycle } : {}) };
}

// ---------------------------------------------------------------------------- contracts

const MEANING: Record<number, string> = {
  200: "done",
  201: "created",
  202: "accepted, done later",
  204: "done, nothing to send back",
  301: "moved",
  302: "sent elsewhere",
  304: "not changed",
  400: "refused: the request is not valid",
  401: "refused: not signed in",
  403: "refused: not allowed",
  404: "not found",
  409: "refused: conflicts with the current state",
  422: "refused: the data is not valid",
  429: "refused: too many requests",
  500: "failed",
};
export const statusMeaning = (s: number) => MEANING[s] ?? (s < 300 ? "done" : s < 400 ? "sent elsewhere" : s < 500 ? "refused" : "failed");

/** Role names out of an access check as the code writes it: `requireRole("admin")` → admin; none → signed in. */
export function accessRoles(checks: string[]): string[] {
  const out = new Set<string>();
  for (const c of checks) {
    const names = [...c.matchAll(/['"`]([A-Za-z][\w:.-]*)['"`]/g)].map((m) => m[1]!.replace(/^ROLE_/, ""));
    if (names.length) for (const x of names) out.add(x);
    else if (/role|admin|permission|scope/i.test(c)) out.add(c.replace(/\(.*$/, "").replace(/^(require|has|is)/i, "").toLowerCase() || "signed in");
    else out.add("signed in");
  }
  return [...out].sort();
}

/**
 * The contract of an Endpoint: `attrs.contract` when the KB holds one, else made from what the code scan wrote
 * (`request`, `responses`, `auth`, `validation`). A refusal that an access check or validation gives but the handler
 * does not write is listed as not seen.
 */
export function contractOf(n: KbNode): ApiContract {
  const a = n.fm.attrs;
  if (a.contract && typeof a.contract === "object" && (a.contract as ApiContract).responses) return a.contract as ApiContract;
  const req = (a.request ?? {}) as { path?: string[]; query?: string[]; body?: string[]; bodyType?: string; bodyPassThrough?: boolean };
  const rules = arr<{ field?: string; rule?: string; in?: string; status?: string }>(a.validation);
  const required = new Set(rules.filter((r) => r.rule === "required").map((r) => r.field));
  const body: ContractBody | undefined = req.body?.length || req.bodyType || req.bodyPassThrough
    ? { ...(req.body?.length ? { fields: req.body.map((f) => ({ name: f, ...(required.has(f) ? { required: true } : {}) })) } : {}), ...(req.bodyType ? { ref: req.bodyType } : {}), ...(req.bodyPassThrough ? { passThrough: true } : {}) }
    : undefined;
  const statuses = arr<number | { status?: number }>(a.responses).map((r) => Number(typeof r === "object" ? r.status : r)).filter((s) => s > 0);
  const responses: ContractResponse[] = statuses.map((s) => ({ status: s, meaning: statusMeaning(s), seen: true }));
  const auth = arr<string>(a.auth);
  const add = (status: number) => {
    if (!responses.some((r) => r.status === status)) responses.push({ status, meaning: statusMeaning(status), seen: false });
  };
  if (auth.length) {
    if (auth.some((x) => /role|permission|admin|scope|authorize|secured/i.test(x))) add(403);
    add(401);
  }
  if (rules.length) add(Number(rules.find((r) => r.status)?.status ?? 400));
  responses.sort((x, y) => x.status - y.status);
  return {
    request: { path: (req.path ?? []).map((p) => ({ name: p, type: "string", required: true })), query: (req.query ?? []).map((q) => ({ name: q })), ...(body ? { body } : {}) },
    responses,
    ...(auth.length ? { access: accessRoles(auth) } : {}),
  };
}
