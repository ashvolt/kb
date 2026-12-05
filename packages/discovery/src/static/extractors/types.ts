import type { Fact, Loc } from "../facts.js";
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
}

export interface Mount {
  prefix: string;
  /** Identifier passed to app.use(prefix, ident) */
  ident: string;
}

export interface FileExtract {
  facts: Fact[];
  rawEndpoints: RawEndpoint[];
  mounts: Mount[];
  /** local identifier -> import specifier (as written, e.g. "./routes/orders") */
  imports: Map<string, string>;
  warnings: string[];
}

export const emptyExtract = (): FileExtract => ({ facts: [], rawEndpoints: [], mounts: [], imports: new Map(), warnings: [] });
