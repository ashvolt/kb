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

export type Fact =
  | { kind: "endpoint"; method: string; path: string; handler?: string; framework: string; loc: Loc; contract?: ApiContract }
  | { kind: "ui-route"; path: string; component?: string; framework: string; loc: Loc }
  | { kind: "component"; name: string; renders: string[]; isPage: boolean; loc: Loc }
  | { kind: "api-call"; method: string; path: string; inComponent?: string; loc: Loc }
  | { kind: "entity"; name: string; fields: { name: string; type?: string }[]; framework: string; loc: Loc };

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
