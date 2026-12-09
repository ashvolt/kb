import type { CallRef, Fact, FieldRule, Loc, Reaction, ServerRule } from "../facts.js";
import type { SqlOp } from "./sql.js";
import type { Node } from "../ts-util.js";

export interface FileCtx {
  file: string; // repo-relative, forward slashes
  lang: string;
  root: Node;
  source: string;
  /** Project-level hints detected before parsing. */
  hints: { nextjs: boolean };
}

/** Endpoint whose final path depends on cross-file router mounting (Express-style). */
export interface RawEndpoint {
  method: string;
  path: string;
  handler?: string;
  framework: string;
  /** Router variable the route was registered on, e.g. `router` in router.get(...) */
  obj?: string;
  loc: Loc;
  /** Calls the handler starts with, for the call graph. */
  start?: CallRef[];
  /** Validation middleware on the route: express-validator chains, Joi/Zod/Yup schemas passed to a validator. */
  validation?: ServerRule[];
  /** Names of schema constants the route's middleware uses, resolved after all files are read. */
  schemaRefs?: string[];
  /** Where each schema read in the handler applies (`Query.safeParse(req.query)` -> query); body when absent. */
  schemaIn?: Record<string, string>;
}

export interface Mount {
  prefix: string;
  /** Identifier passed to app.use(prefix, ident) */
  ident: string;
}

/** A named function or method, for the call graph. */
export interface FnInfo {
  /** `Class.method`, `name`, `Outer.inner`, or `obj.method` for object-literal methods. */
  qual: string;
  cls?: string;
  loc: Loc;
  calls: CallRef[];
  reactions: Reaction[];
  params: string[];
  /**
   * HTTP calls whose path is one of this function's parameters (`request(url) { return http.get(base + url) }`):
   * each caller's argument gives the real path.
   */
  http: { method: string; template: string; param: string; index: number; methodFromCaller?: boolean; methodParam?: number }[];
  /** SQL statements and query-builder chains in the function: the tables it reads and writes. */
  sql: (SqlOp & { line: number; via: string })[];
}

export interface ClassInfo {
  name: string;
  /** Field / constructor-parameter name -> declared type as written (e.g. `OrderService`, `Repository<Order>`). */
  fields: Record<string, string>;
  decorators: string[];
}

/** An Angular component class, completed with its template after the scan. */
export interface NgComponent {
  name: string;
  selector?: string;
  templateUrl?: string;
  template?: string;
  /** Line of the inline template in the .ts file. */
  templateLine?: number;
  inputs: string[];
  outputs: string[];
  /** Stylesheets (styleUrl / styleUrls, relative to the file); "inline" for a `styles` property. */
  styles: string[];
  /** Form group field -> rules declared with Validators in the class. */
  forms: Record<string, FieldRule[]>;
  loc: Loc;
}

export interface FileExtract {
  facts: Fact[];
  rawEndpoints: RawEndpoint[];
  mounts: Mount[];
  /** local identifier -> import specifier (as written, e.g. "./routes/orders") */
  imports: Map<string, string>;
  warnings: string[];
  fns: FnInfo[];
  classes: ClassInfo[];
  ngComponents: NgComponent[];
  /** Validation schemas declared in the file (Joi, Zod, Yup), by constant name. */
  schemas: Map<string, ServerRule[]>;
}

export const emptyExtract = (): FileExtract => ({
  facts: [],
  rawEndpoints: [],
  mounts: [],
  imports: new Map(),
  warnings: [],
  fns: [],
  classes: [],
  ngComponents: [],
  schemas: new Map(),
});
