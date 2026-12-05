import { createRequire } from "node:module";
import Parser from "web-tree-sitter";
import type { Loc } from "./facts.js";

export type Node = Parser.SyntaxNode;

const require = createRequire(import.meta.url);

export const EXT_LANG: Record<string, string> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".java": "java",
};

let initP: Promise<void> | undefined;
const langs = new Map<string, Promise<Parser.Language>>();

/** Grammars ship as prebuilt WASM: no native compiler, works the same on Windows/macOS/Linux. */
export async function parserFor(lang: string): Promise<Parser> {
  initP ??= Parser.init();
  await initP;
  let lp = langs.get(lang);
  if (!lp) {
    lp = Parser.Language.load(require.resolve(`tree-sitter-wasms/out/tree-sitter-${lang}.wasm`));
    langs.set(lang, lp);
  }
  const p = new Parser();
  p.setLanguage(await lp);
  return p;
}

export function loc(file: string, n: Node): Loc {
  return { file, line: n.startPosition.row + 1, endLine: n.endPosition.row + 1 };
}

/** Pre-order walk. Return false from `enter` to skip children. */
export function walk(n: Node, enter: (n: Node) => boolean | void, exit?: (n: Node) => void) {
  if (enter(n) !== false) for (const c of n.namedChildren) walk(c, enter, exit);
  exit?.(n);
}

/** Text of a string-ish literal without quotes. Template substitutions are kept as ${...}. */
export function strLit(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  switch (n.type) {
    case "string":
    case "string_literal":
    case "template_string": {
      const t = n.text;
      // python prefixes (f, r, b, u) and quotes / backticks / triple quotes
      return t.replace(/^[rbuf]{0,2}("""|'''|"|'|`)/i, "").replace(/("""|'''|"|'|`)$/, "");
    }
    default:
      return undefined;
  }
}

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "all"] as const;

export function isCapitalized(name: string) {
  return /^[A-Z]/.test(name);
}
