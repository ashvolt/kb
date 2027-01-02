/**
 * Facts are the raw, evidence-backed observations produced by discovery
 * (static scanner now, Playwright crawler later). The builder turns facts into KB nodes.
 * Facts are disposable and regenerated on every scan; KB nodes are durable.
 */
import type { ApiContract } from "./contract.js";

export interface Loc {
  file: string; // repo-relative, forward slashes
  line: number; // 1-based
  endLine: number;
}

export const locRef = (l: Loc) => `${l.file}#L${l.line}-L${l.endLine}`;

/** A call as written in the code: `recv.method(...)` or `method(...)`. The call graph resolves it to a function. */
export interface CallRef {
  recv?: string;
  method: string;
  line: number;
  /** String arguments the code makes knowable (literals, templates, constants); null where it does not. */
  args?: (string | null)[];
  /** The first argument when it is a bare class-like name (`manager.save(Order, x)`). */
  arg0?: string;
  /** HTTP method given in an options object argument (`{ method: "POST" }`), for path-taking helpers. */
  httpMethod?: string;
  /** Variable given as `method` in an options object argument (`{ method, body }`). */
  methodIdent?: string;
  /** Identifier arguments by position, to follow a path through helpers that wrap helpers. */
  argIdents?: (string | null)[];
}

/** What the UI does after an action: go to a route, show a message, or send an event to the parent component. */
export interface Reaction {
  kind: "navigate" | "message" | "emit" | "open";
  /** Route for navigate; message text (or the expression that holds it) for message; output name for emit; the dialog's title (or component) for open. */
  text: string;
  /** Where the code does it: in the success path, or in an error handler (catchError, error callback, catch). */
  branch: "success" | "error";
}

/** One validation rule on one input, as the UI code declares it. */
export interface FieldRule {
  field: string;
  rule: string;
  value?: string;
  /** Message the template shows when the rule fails, if any. */
  message?: string;
}

/** One data operation reached from an API handler. */
export interface DataAccess {
  /** Entity (model) name, or table name for SQL. */
  entity: string;
  op: "read" | "write";
  /** The call that does it, e.g. `Order.find`, `SQL INSERT`, `knex insert`. */
  call: string;
  ref: string;
  /** Columns the statement names, when it names them. */
  columns?: string[];
}

/** One field of an entity / column of a table, with what the schema declares about it. */
export interface Column {
  name: string;
  type?: string;
  required?: boolean;
  key?: "primary" | "unique";
  /** `table.column` this column points to. */
  references?: string;
  default?: string;
  check?: string;
  /** The values an enum-typed field allows (an entity's states), in the order the schema declares them. */
  values?: string[];
  /** A list field (`items: [...]`): what each entry is, a type or the fields of an embedded object. */
  list?: boolean;
  of?: Column[];
}

/** One validation rule the server applies to a request field. */
export interface ServerRule extends FieldRule {
  /** Where the request field is: body, query, params. */
  in?: string;
  /** HTTP status sent when it fails, when the code shows it. */
  status?: string;
  source: string;
}

/** The UI element an interaction happens on. */
export interface UiElement {
  tag: string;
  label?: string;
  control?: string;
}

/** Filled in by the call graph after every file is scanned. */
export interface Reach {
  /** Functions reached, in call order, as `Class.method` / `name` (the handler first). */
  chain: string[];
  /** Where each function in `chain` is. */
  chainLocs?: Loc[];
  /** API calls made along the way. */
  calls: { method: string; path: string; ref: string; helper?: boolean }[];
  reactions: Reaction[];
  data: DataAccess[];
}

export type Fact =
  | {
      kind: "endpoint";
      method: string;
      path: string;
      handler?: string;
      framework: string;
      loc: Loc;
      contract?: ApiContract;
      start?: CallRef[];
      startClass?: string;
      reach?: Reach;
      validation?: ServerRule[];
      /** Request DTO classes (NestJS @Body()/@Query()) whose validation rules apply; resolved by the scan. */
      dtoRefs?: { name: string; in: string; prefix?: string }[];
    }
  | { kind: "ui-route"; path: string; component?: string; framework: string; loc: Loc }
  | {
      kind: "component";
      name: string;
      renders: string[];
      isPage: boolean;
      loc: Loc;
      framework?: string;
      selector?: string;
      inputs?: string[];
      outputs?: string[];
      /** Template file (Angular templateUrl), repo-relative. */
      template?: string;
      /** Stylesheets, repo-relative ("inline" for styles written in the component). */
      styles?: string[];
      reach?: Reach;
      /** What the component is built from, for its screen region: plain tags that matter (table, form, nav, dialog…), its headings, the accessibility roles and names it gives. */
      ui?: { tags?: string[]; headings?: string[]; roles?: string[] };
    }
  | { kind: "api-call"; method: string; path: string; inComponent?: string; inFunctions?: string[]; loc: Loc }
  | { kind: "entity"; name: string; fields: Column[]; framework: string; loc: Loc; table?: string }
  | {
      kind: "datastore";
      /** PostgreSQL, MySQL, SQLite, SQL Server, Oracle, MongoDB, Redis. */
      name: string;
      /** The client library the code uses (pg, knex, sequelize, mongoose…). */
      client: string;
      /** Names of the environment variables the connection is read from. Never their values. */
      env: string[];
      loc: Loc;
    }
  | {
      kind: "interaction";
      component: string;
      /** File of the component's code when the action is in a separate template (Angular templateUrl). */
      codeFile?: string;
      element: UiElement;
      event: string;
      /** The handler as written in the template / JSX, e.g. `onSubmit()` or `handleSave`. */
      handler?: string;
      start: CallRef[];
      framework: string;
      loc: Loc;
      /** Form group the event submits (Angular [formGroup]), used to attach its validation rules. */
      form?: string;
      validations?: FieldRule[];
      /** Reactions written on the element itself (routerLink). */
      reactions?: Reaction[];
      reach?: Reach;
      /** Shown only when this holds (`{isAdmin && <button>}`, `cond ? <a/> : <b/>`), as written. */
      condition?: string;
      /** Repeated for each item of a list (inside `.map(...)`): a row action. */
      inList?: boolean;
    };

export interface ScanResult {
  version: 1;
  scannedAt: string;
  repo: string;
  /** Stable product name (root package.json / pyproject / pom name), falls back to folder name. */
  projectName: string;
  stats: { files: number; parsed: number; byLanguage: Record<string, number>; ms: number };
  facts: Fact[];
  warnings: string[];
}

/** Normalize an URL path so FE calls and BE routes can be matched. */
export function normalizeRoutePath(p: string): string {
  let s = p.trim();
  s = s.replace(/^https?:\/\/[^/]+/, ""); // drop origin
  s = s.split("?")[0] ?? s;
  s = s.replace(/\$\{[^}]*\}/g, ":param"); // template literal ${id}
  s = s.replace(/\{[^}/]+\}/g, ":param"); // /users/{id} (FastAPI/Spring)
  s = s.replace(/<[^>/]+>/g, ":param"); // /users/<int:id> (Flask/Django)
  s = s.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ":param"); // /users/:id
  s = s.replace(/\[\.{0,3}[^\]]+\]/g, ":param"); // Next.js [id]
  s = s.replace(/\/+/g, "/");
  if (s.length > 1) s = s.replace(/\/$/, "");
  if (!s.startsWith("/")) s = "/" + s;
  return s;
}

export function joinRoute(prefix: string, p: string): string {
  if (!prefix) return p || "/";
  return normalizeSlashes(`${prefix}/${p}`);
}

function normalizeSlashes(s: string) {
  const out = s.replace(/\/+/g, "/");
  return out.length > 1 ? out.replace(/\/$/, "") : out;
}
