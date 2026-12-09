/**
 * Reading Playwright and Cypress e2e tests as user journeys. A light, string-aware scanner (no
 * type checking): each `test(...)` / `it(...)` becomes one journey whose steps are the pages it
 * opens, the elements it clicks / fills, what it expects to see and the API calls it waits for.
 * Values typed into fields are never read.
 */
import path from "node:path";
import { parseSelector, scrubPath, type RawJourney, type RawStep, type Target } from "./steps.js";

interface Scanned {
  /** Source with comments blanked (strings kept). */
  code: string;
  /** 1 where a character is inside a string literal or comment. */
  quoted: Uint8Array;
}

function scan(text: string): Scanned {
  const quoted = new Uint8Array(text.length);
  const out = text.split("");
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    const n = text[i + 1];
    if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") (out[i] = " "), (quoted[i++] = 1);
    } else if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      for (; i < stop; i++) (quoted[i] = 1), (out[i] = text[i] === "\n" ? "\n" : " ");
    } else if (c === "'" || c === '"' || c === "`") {
      quoted[i++] = 1;
      while (i < text.length && text[i] !== c) {
        if (text[i] === "\\") quoted[i++] = 1;
        if (c !== "`" && text[i] === "\n") break;
        quoted[i++] = 1;
      }
      quoted[i++] = 1;
    } else i++;
  }
  return { code: out.join(""), quoted };
}

/** Index of the bracket closing the one at `open` (strings and comments skipped). */
function closing(s: Scanned, open: number): number {
  const o = s.code[open]!;
  const c = o === "(" ? ")" : o === "{" ? "}" : "]";
  let depth = 0;
  for (let i = open; i < s.code.length; i++) {
    if (s.quoted[i]) continue;
    if (s.code[i] === o) depth++;
    else if (s.code[i] === c && --depth === 0) return i;
  }
  return s.code.length - 1;
}

/** Index of the bracket opening the one at `close`, walking backwards. */
function opening(s: Scanned, close: number): number {
  const c = s.code[close]!;
  const o = c === ")" ? "(" : c === "}" ? "{" : "[";
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (s.quoted[i]) continue;
    if (s.code[i] === c) depth++;
    else if (s.code[i] === o && --depth === 0) return i;
  }
  return 0;
}

/** The call chain a method is called on: for `.click` in `await page.getByRole(..).click()`, `page.getByRole(..)`. */
function receiver(s: Scanned, dot: number): string {
  let i = dot - 1;
  let start = dot;
  for (;;) {
    while (i >= 0 && /\s/.test(s.code[i]!)) i--;
    if (i < 0) break;
    if (s.code[i] === ")" || s.code[i] === "]") {
      i = opening(s, i) - 1;
      while (i >= 0 && /\s/.test(s.code[i]!)) i--;
    }
    const idEnd = i;
    while (i >= 0 && /[\w$]/.test(s.code[i]!)) i--;
    if (i === idEnd) break;
    start = i + 1;
    let j = i;
    while (j >= 0 && /\s/.test(s.code[j]!)) j--;
    if (s.code[j] === "." && s.code[j - 1] === "?") j--;
    if (s.code[j] !== ".") break;
    i = j - 1;
  }
  return s.code.slice(start, dot);
}

const STR = /^\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/;
const RE = /^\s*\/((?:\\.|[^/\\\n])+)\/[a-z]*/;

/** A string or regex literal at the start of `src`, as plain text. */
function literal(src: string): string | undefined {
  let m = src.match(STR);
  if (m) return m[1] === "`" && /\$\{/.test(m[2]!) ? m[2]!.replace(/\$\{[^}]*\}/g, "…") : m[2]!.replace(/\\(.)/g, "$1");
  m = src.match(RE);
  // wildcards (\d+, [^/]+, .*) become "…", which scrubPath turns into ":param"
  if (m)
    return m[1]!
      .replace(/^\^|\$$/g, "")
      .replace(/(\\[dwS]|\[[^\]]*\]|\.)[+*]/g, "…")
      .replace(/\\(.)/g, "$1");
  return undefined;
}

/** Top-level arguments of a call whose "(" is at `open`. */
function args(s: Scanned, open: number): string[] {
  const close = closing(s, open);
  const out: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open + 1; i < close; i++) {
    if (s.quoted[i]) continue;
    const ch = s.code[i]!;
    if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === "," && depth === 0) out.push(s.code.slice(from, i)), (from = i + 1);
  }
  const last = s.code.slice(from, close);
  if (last.trim()) out.push(last);
  return out.map((a) => a.trim());
}

const LOCATOR = /\b(getByRole|getByText|getByLabel|getByPlaceholder|getByTestId|getByTitle|getByAltText|locator|contains|get|findByRole|findByText|findByLabelText|findByTestId|filter)\s*\(/g;

/** The element a receiver chain points at (its most specific locator). */
function targetOf(chain: string, vars: Map<string, string>, depth = 0): Target | undefined {
  const s = scan(chain);
  let t: Target | undefined;
  for (const m of chain.matchAll(LOCATOR)) {
    if (s.quoted[m.index!]) continue;
    const a = args(s, m.index! + m[0].length - 1);
    const first = a[0] ? literal(a[0]) : undefined;
    const opt = (k: string) => {
      const o = a.find((x) => x.startsWith("{"));
      const mm = o?.match(new RegExp(`\\b${k}\\s*:\\s*(.*)`, "s"));
      return mm ? literal(mm[1]!) : undefined;
    };
    switch (m[1]) {
      case "getByRole":
      case "findByRole":
        t = { role: first, label: opt("name") };
        break;
      case "getByTestId":
      case "findByTestId":
        t = { testId: first };
        break;
      case "locator":
      case "get": {
        if (first === undefined) break;
        const p = parseSelector(first);
        const has = opt("hasText");
        t = has ? { ...p, label: has } : p;
        break;
      }
      case "contains": {
        const second = a[1] ? literal(a[1]) : undefined;
        t = second !== undefined ? { ...parseSelector(first ?? ""), label: second } : { label: first };
        break;
      }
      case "filter": {
        const has = opt("hasText");
        if (has && t) t = { ...t, label: has };
        break;
      }
      default:
        if (first !== undefined) t = { label: first };
    }
  }
  if (!t && depth < 3) {
    const id = chain.trim().match(/^([\w$]+)/)?.[1];
    const def = id ? vars.get(id) : undefined;
    if (def) return targetOf(def, vars, depth + 1);
  }
  return t;
}

const ACTIONS: Record<string, "click" | "fill" | "check" | "select"> = {
  click: "click",
  dblclick: "click",
  tap: "click",
  fill: "fill",
  type: "fill",
  pressSequentially: "fill",
  clear: "fill",
  setInputFiles: "fill",
  check: "check",
  uncheck: "check",
  setChecked: "check",
  selectOption: "select",
  select: "select",
};

const METHODS = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i;

/** Steps written in a block of test code, in source order. */
function stepsIn(s: Scanned, from: number, to: number, vars: Map<string, string>): RawStep[] {
  const found: { at: number; step: RawStep }[] = [];
  const waits = new Set<number>();
  const body = s.code.slice(from, to);
  const each = (re: RegExp, fn: (m: RegExpMatchArray, at: number) => RawStep | undefined) => {
    for (const m of body.matchAll(re)) {
      const at = from + m.index!;
      if (s.quoted[at]) continue;
      const step = fn(m, at);
      if (step) found.push({ at, step });
    }
  };
  // page.goto("/x") / cy.visit("/x")
  each(/\b(?:page|cy)\s*\.\s*(?:goto|visit)\s*\(/g, (m, at) => {
    const a = args(s, at + m[0].length - 1);
    const url = a[0] ? literal(a[0]) : undefined;
    return url !== undefined ? { kind: "open", path: scrubPath(url) } : undefined;
  });
  // <locator>.click() / .fill(...) / page.click("#sel")
  each(/\.\s*(click|dblclick|tap|fill|type|pressSequentially|clear|setInputFiles|check|uncheck|setChecked|selectOption|select)\s*\(/g, (m, at) => {
    const kind = ACTIONS[m[1]!]!;
    const chain = receiver(s, at);
    let target: Target | undefined;
    if (/^\s*(page|cy|frame)\s*$/.test(chain)) {
      const a = args(s, at + m[0].length - 1);
      const sel = a[0] ? literal(a[0]) : undefined;
      if (sel !== undefined) target = parseSelector(sel);
    } else target = targetOf(chain, vars);
    return target ? { kind, target } : undefined;
  });
  // expect(page).toHaveURL("/x"), expect(locator).toBeVisible(), expect(x).toHaveText("…")
  each(/\bexpect(?:\s*\.\s*soft)?\s*\(/g, (m, at) => {
    const open = at + m[0].length - 1;
    const subject = s.code.slice(open + 1, closing(s, open)).trim();
    const rest = s.code.slice(closing(s, open) + 1, closing(s, open) + 200);
    const mm = rest.match(/^\s*(?:\.\s*not\s*)?\.\s*(\w+)\s*\(/);
    if (!mm || /^\s*\.\s*not\b/.test(rest)) return undefined;
    const matcherOpen = closing(s, open) + 1 + mm[0].length - 1;
    const a = args(s, matcherOpen);
    const value = a[0] ? literal(a[0]) : undefined;
    if (/^(page|cy)$/.test(subject)) return mm[1] === "toHaveURL" && value !== undefined ? { kind: "see", path: scrubPath(value.replace(/^…/, "").replace(/([^/])…$/, "$1")) } : undefined;
    if (!/^(toBeVisible|toHaveText|toContainText|toBeAttached|toHaveValue|toBeEnabled|toBeChecked|toHaveCount)$/.test(mm[1]!)) return undefined;
    const t = targetOf(subject, vars);
    const text = mm[1] === "toHaveText" || mm[1] === "toContainText" ? (value ?? t?.label) : t?.label;
    return text !== undefined ? { kind: "see", text } : undefined;
  });
  // cy.url().should("include", "/x") / cy.contains("Saved").should("be.visible")
  each(/\.\s*should\s*\(/g, (m, at) => {
    const chain = receiver(s, at);
    const a = args(s, at + m[0].length - 1);
    const what = a[0] ? literal(a[0]) : undefined;
    const value = a[1] ? literal(a[1]) : undefined;
    if (/\bcy\s*\.\s*(url|location)\s*\(/.test(chain)) return value !== undefined && /include|eq|contain|match/.test(what ?? "") ? { kind: "see", path: scrubPath(value) } : undefined;
    if (!/visible|exist|contain|have\.text/.test(what ?? "")) return undefined;
    const t = targetOf(chain, vars);
    const text = /contain|have\.text/.test(what ?? "") ? (value ?? t?.label) : t?.label;
    return text !== undefined ? { kind: "see", text } : undefined;
  });
  // cy.intercept("POST", "/api/x") / page.waitForResponse(...) / request.post("/api/x")
  each(/\bcy\s*\.\s*intercept\s*\(/g, (m, at) => {
    waits.add(at);
    const a = args(s, at + m[0].length - 1).map(literal);
    const method = a.length > 1 && a[0] && METHODS.test(a[0]) ? a[0].toUpperCase() : "";
    const url = a.length > 1 && method ? a[1] : a[0];
    return url ? { kind: "call", method, path: scrubPath(url.replace(/\*+/g, "")) } : undefined;
  });
  each(/\b(?:page|frame)\s*\.\s*waitFor(?:Response|Request)\s*\(/g, (m, at) => {
    waits.add(at);
    const open = at + m[0].length - 1;
    const inner = s.code.slice(open + 1, closing(s, open));
    const url = [...inner.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((x) => x[2]!).find((x) => x.includes("/"));
    if (!url) return undefined;
    const method = inner.match(/method\(\)\s*===?\s*['"](\w+)['"]/)?.[1]?.toUpperCase() ?? "";
    return { kind: "call", method, path: scrubPath(url.replace(/\*+/g, "")) };
  });
  each(/\brequest\s*\.\s*(get|post|put|patch|delete)\s*\(/g, (m, at) => {
    const a = args(s, at + m[0].length - 1);
    const url = a[0] ? literal(a[0]) : undefined;
    return url ? { kind: "call", method: m[1]!.toUpperCase(), path: scrubPath(url) } : undefined;
  });
  // a response waited for / intercepted is set up before the action that causes it: list it after that action
  const out: RawStep[] = [];
  let pending: RawStep[] = [];
  for (const f of found.sort((a, b) => a.at - b.at)) {
    if (f.step.kind === "call" && waits.has(f.at)) pending.push(f.step);
    else {
      out.push(f.step);
      if (f.step.kind === "click" || f.step.kind === "select" || f.step.kind === "check") out.push(...pending), (pending = []);
    }
  }
  return [...out, ...pending];
}

interface Scope {
  title?: string;
  from: number;
  to: number;
  role?: string;
  before: RawStep[];
}

const BLOCK = /(?<![\w$.])(test|it|describe|context)((?:\s*\.\s*(?:describe|only|skip|serial|parallel|fixme|fail|slow))*)\s*\(\s*(['"`])((?:\\.|(?!\3)[^\\])*)\3/g;

/** Journeys in one Playwright / Cypress spec file. */
export function parseE2e(text: string, file: string): RawJourney[] {
  const s = scan(text);
  const source = /\bcy\s*\./.test(s.code) ? "cypress" : "playwright";
  const vars = new Map<string, string>();
  for (const m of s.code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:await\s+)?([^;\n]+)/g)) vars.set(m[1]!, m[2]!);

  /** Body of the function passed last to the call opened at `open` (test("x", async ({ page }) => { … })). */
  const fnBody = (open: number): [number, number] | undefined => {
    const close = closing(s, open);
    let depth = 0;
    let last = open;
    for (let i = open + 1; i < close; i++) {
      if (s.quoted[i]) continue;
      const ch = s.code[i]!;
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
      else if (ch === "," && depth === 0) last = i;
    }
    const fn = s.code.slice(last + 1, close);
    const arrow = fn.search(/=>/);
    let i = last + 1 + (arrow >= 0 ? arrow + 2 : 0);
    if (arrow < 0) {
      const params = s.code.indexOf("(", last + 1);
      if (params < 0 || params > close) return undefined;
      i = closing(s, params) + 1;
    }
    while (i < close && /\s/.test(s.code[i]!)) i++;
    if (s.code[i] === "{") return [i, closing(s, i)];
    return arrow >= 0 ? [i, close] : undefined;
  };
  const roleIn = (from: number, to: number): string | undefined => {
    const slice = s.code.slice(from, to);
    const st = slice.match(/storageState\s*:\s*(['"`])([^'"`]+)\1/);
    if (st) return path.basename(st[2]!).replace(/\.(json|state)$/i, "").replace(/[-_.]?(auth|state|storage)$/i, "") || undefined;
    return slice.match(/\b(?:cy\s*\.\s*)?(?:login|loginAs|signIn|signInAs|logInAs)\s*\(\s*['"](\w+)['"]/)?.[1];
  };

  const scopes: Scope[] = [{ from: 0, to: s.code.length, before: [] }];
  const tests: { title: string; at: number; from: number; to: number }[] = [];
  for (const m of s.code.matchAll(BLOCK)) {
    if (s.quoted[m.index!]) continue;
    if (/\bskip|fixme\b/.test(m[2]!)) continue;
    const body = fnBody(m.index! + m[0].indexOf("("));
    if (!body) continue;
    const isDescribe = m[1] === "describe" || m[1] === "context" || /describe/.test(m[2]!);
    if (isDescribe) scopes.push({ title: m[4]!, from: body[0], to: body[1], before: [] });
    else tests.push({ title: m[4]!, at: m.index!, from: body[0], to: body[1] });
  }
  const within = (at: number) => scopes.filter((sc) => sc.from <= at && at <= sc.to).sort((a, b) => a.from - b.from);
  // test.use({ storageState }) / beforeEach(...) apply to the innermost enclosing scope
  for (const m of s.code.matchAll(/(?<![\w$])(?:test\s*\.\s*)?(use|beforeEach)\s*\(/g)) {
    if (s.quoted[m.index!]) continue;
    const open = m.index! + m[0].length - 1;
    const close = closing(s, open);
    const scope = within(m.index!).pop()!;
    if (m[1] === "use") scope.role = roleIn(open, close) ?? scope.role;
    else scope.before.push(...stepsIn(s, open, close, vars));
  }

  return tests.map((t) => {
    const chain = within(t.at);
    const own = roleIn(t.from, t.to);
    const role = own ?? [...chain].reverse().find((c) => c.role)?.role;
    return {
      title: [...chain.map((c) => c.title).filter(Boolean), t.title].join(" › "),
      file,
      line: text.slice(0, t.at).split("\n").length,
      role,
      source,
      test: true,
      steps: [...chain.flatMap((c) => c.before), ...stepsIn(s, t.from, t.to, vars)],
    } satisfies RawJourney;
  });
}
