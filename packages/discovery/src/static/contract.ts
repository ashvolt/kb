import type { Fact } from "./facts.js";

/** What a handler's code shows about its interface. Only what is written in the code; never a guess. */
export interface ApiContract {
  path: string[];
  query: string[];
  body: string[];
  /** A typed body (FastAPI model, Spring @RequestBody class) whose fields live elsewhere. */
  bodyType?: string;
  /** The handler passes the whole body on (`...req.body`): fields not listed in the handler. */
  bodyPassThrough?: boolean;
  /** HTTP status codes the handler returns, as seen in the code. */
  responses: number[];
  /** Access checks seen in the handler or its route, e.g. `requireRole("admin")`. */
  auth: string[];
}

type Endpoint = Extract<Fact, { kind: "endpoint" }>;

const AUTH_CALL =
  /\b(requireRole|requireRoles|hasRole|hasAnyRole|requireAuth|requireUser|isAuthenticated|ensureAuthenticated|authenticate|authorize|verifyToken|getUserFromToken|getServerSession|getSession|currentUser|login_required|permission_required|roles_required|get_current_user|get_current_active_user|PreAuthorize|Secured|RolesAllowed|withAuth|auth)\s*\(([^()]{0,60})\)/g;

const SPRING_STATUS: Record<string, number> = {
  OK: 200, CREATED: 201, ACCEPTED: 202, NO_CONTENT: 204, BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, UNPROCESSABLE_ENTITY: 422, INTERNAL_SERVER_ERROR: 500,
};
const SPRING_BUILDER: Record<string, number> = { ok: 200, created: 201, accepted: 202, noContent: 204, badRequest: 400, notFound: 404, unprocessableEntity: 422, internalServerError: 500 };
const PY_SIMPLE = new Set(["str", "int", "float", "bool", "bytes", "date", "datetime", "UUID", "uuid", "Optional", "list", "List", "dict", "Dict"]);
const PY_SKIP = new Set(["self", "request", "req", "db", "session", "response", "background_tasks"]);

/** Path parameters from the route as written: /orders/:id, /users/{id}, /docs/[id], /items/<int:id>. */
export function pathParams(p: string): string[] {
  const out: string[] = [];
  for (const m of p.matchAll(/:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(?::[^}]*)?\}|\[(?:\.\.\.)?([A-Za-z_]\w*)\]|<(?:\w+:)?([A-Za-z_]\w*)>|\$\{([A-Za-z_]\w*)\}/g))
    out.push((m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])!);
  return uniq(out);
}

/**
 * The handler's code for one endpoint: its own lines, or, when the route names a handler defined
 * elsewhere in the file (Express `router.get("/", listOrders)`, Next.js `getHandler`), that function.
 */
export function handlerText(e: Endpoint, source: string): string {
  const lines = source.split(/\r?\n/);
  const own = lines.slice(e.loc.line - 1, e.loc.endLine).join("\n");
  const m = e.method.toLowerCase();
  const cap = m.charAt(0).toUpperCase() + m.slice(1);
  // Next.js pages router: several methods in one file
  if (e.framework === "nextjs-pages" && e.method !== "ANY") {
    const fn = definition(source, [`${m}Handler`, `handle${cap}`, `${m}`]);
    if (fn) return fn;
    const c = source.match(new RegExp(`case\\s*["'\`]${e.method}["'\`]\\s*:([\\s\\S]*?)(?=case\\s*["'\`][A-Z]+["'\`]\\s*:|default\\s*:|$)`));
    if (c) return c[1]!;
    const b = source.match(new RegExp(`method\\s*===?\\s*["'\`]${e.method}["'\`][^{]*\\{([\\s\\S]*?)\\n\\s{0,4}\\}`));
    if (b) return b[1]!;
    return own;
  }
  // a named handler: route line(s) plus the function's body
  const ident = e.handler && /^[A-Za-z_$][\w$]*$/.test(e.handler) && !/=>|function\b|\bdef\b/.test(own) ? definition(source, [e.handler]) : undefined;
  return ident ? `${own}\n${ident}` : own;
}

/** Text of a top-level function or arrow-function constant named one of `names`, up to the next top-level item. */
function definition(source: string, names: string[]): string | undefined {
  for (const name of names) {
    const re = new RegExp(`^(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:function\\s+${name}\\b|(?:const|let|var)\\s+${name}\\s*=|def\\s+${name}\\s*\\()`, "m");
    const m = re.exec(source);
    if (!m) continue;
    const rest = source.slice(m.index);
    const next = rest.slice(1).search(/\n(?:export\s|async\s+function\s|function\s|const\s|let\s|var\s|def\s|class\s|@)/);
    return next < 0 ? rest.slice(0, 8000) : rest.slice(0, next + 1);
  }
  return undefined;
}

/** Read the interface of one endpoint from its handler code. */
export function apiContract(e: Endpoint, source: string): ApiContract {
  const text = handlerText(e, source);
  const c: ApiContract = { path: pathParams(e.path), query: [], body: [], responses: [], auth: [] };
  if (/\.py$/.test(e.loc.file)) python(e, text, c);
  else if (/\.(java|kt)$/.test(e.loc.file)) java(text, c);
  else js(text, c);
  for (const m of text.matchAll(AUTH_CALL)) {
    const name = m[1]!;
    if (name === "auth" && !/auth\s*\(\s*\)/.test(m[0])) continue; // too generic unless called bare
    // a definition (`authorize(credentials: any) {`, `async authorize() {`), not a check
    const after = text.slice(m.index! + m[0].length).match(/^\s*(\S)/)?.[1];
    const before = text.slice(Math.max(0, m.index! - 15), m.index);
    if (after === "{" || after === ":" || /:\s*\w/.test(m[2]!) || /\b(async|function)\s+$/.test(before)) continue;
    // inside a string on its line (a log message)
    const linePrefix = text.slice(text.lastIndexOf("\n", m.index!) + 1, m.index);
    if (["\"", "'", "`"].some((q) => (linePrefix.split(q).length - 1) % 2 === 1)) continue;
    c.auth.push(`${name}(${m[2]!.trim()})`);
  }
  c.query = uniq(c.query.filter((q) => !c.path.includes(q)));
  c.body = uniq(c.body);
  c.responses = uniq(c.responses).sort((a, b) => a - b);
  c.auth = uniq(c.auth);
  return c;
}

function js(text: string, c: ApiContract) {
  for (const m of text.matchAll(/\breq(?:uest)?\.query\.([A-Za-z_]\w*)/g)) c.query.push(m[1]!);
  for (const m of text.matchAll(/searchParams\.get\(\s*["'`]([\w-]+)["'`]/g)) c.query.push(m[1]!);
  for (const m of text.matchAll(/\{([^{}]{1,300})\}\s*=\s*req(?:uest)?\.query\b/g)) c.query.push(...destructured(m[1]!));
  for (const m of text.matchAll(/\breq(?:uest)?\.body\??\.([A-Za-z_]\w*)/g)) c.body.push(m[1]!);
  for (const m of text.matchAll(/\{([^{}]{1,300})\}\s*=\s*(?:req(?:uest)?\.body\b|await\s+req(?:uest)?\.json\(\))/g)) c.body.push(...destructured(m[1]!));
  // const body = req.body; body.x
  // const { body } = req; body.x
  const alias =
    text.match(/(?:const|let|var)\s+(\w+)\s*=\s*(?:req(?:uest)?\.body\b|await\s+req(?:uest)?\.json\(\))\s*;?/)?.[1] ??
    (/\{[^{}]*\bbody\b[^{}]*\}\s*=\s*req(?:uest)?\s*;/.test(text) ? "body" : undefined);
  if (alias) for (const m of text.matchAll(new RegExp(`\\b${alias}\\??\\.([A-Za-z_]\\w*)`, "g"))) c.body.push(m[1]!);
  // the body handed on whole: { ...req.body } or fn(id, req.body)
  if (/\.\.\.\s*req(?:uest)?\.body\b|[(,]\s*req(?:uest)?\.body\s*[,)]/.test(text)) c.bodyPassThrough = true;
  for (const m of text.matchAll(/\.(?:status|sendStatus)\(\s*(\d{3})\s*\)/g)) c.responses.push(Number(m[1]));
  for (const m of text.matchAll(/\bstatus\s*:\s*(\d{3})\b/g)) c.responses.push(Number(m[1]));
  // a reply with no status set is a 200
  if (/\bres\.(json|send|type|redirect)\(|\bres\.end\(\s*\)|NextResponse\.json\([^)]*\)(?![^;]*status)|Response\.json\(/.test(text.replace(/\.status\(\s*\d{3}\s*\)\s*\.(json|send|end|type)\(/g, ""))) c.responses.push(200);
}

function python(e: Endpoint, text: string, c: ApiContract) {
  const sig = text.match(/def\s+\w+\s*\(([\s\S]*?)\)\s*(?:->[^:]+)?:/);
  if (sig && /fastapi/i.test(e.framework)) {
    for (const raw of splitTop(sig[1]!)) {
      const m = raw.trim().match(/^(\w+)\s*(?::\s*([^=]+?))?\s*(?:=\s*(.+))?$/);
      if (!m) continue;
      const [, name, type = "", def = ""] = m;
      if (PY_SKIP.has(name!)) continue;
      if (/Depends\(/.test(def)) {
        const dep = def.match(/Depends\(\s*(\w+)/)?.[1];
        if (dep && /user|auth|token|permission|role/i.test(dep)) c.auth.push(`Depends(${dep})`);
        continue;
      }
      if (c.path.includes(name!)) continue;
      const base = type.trim().replace(/^Optional\[(.*)\]$/, "$1").split(/[[|\s]/)[0]!;
      if (/Body\(/.test(def) || (base && /^[A-Z]/.test(base) && !PY_SIMPLE.has(base))) {
        if (/Body\(/.test(def)) c.body.push(name!);
        else c.bodyType = base;
      } else c.query.push(name!);
    }
  }
  for (const m of text.matchAll(/request\.(?:args|query_params)\.get\(\s*["'](\w+)["']/g)) c.query.push(m[1]!);
  for (const m of text.matchAll(/request\.(?:json|form|get_json\(\))\s*(?:\.get\(\s*|\[\s*)["'](\w+)["']/g)) c.body.push(m[1]!);
  for (const m of text.matchAll(/\bstatus_code\s*=\s*(\d{3})/g)) c.responses.push(Number(m[1]));
  for (const m of text.matchAll(/\b(?:abort|HTTPException)\(\s*(?:status_code\s*=\s*)?(\d{3})/g)) c.responses.push(Number(m[1]));
  for (const m of text.matchAll(/\breturn\b[^\n]*,\s*(\d{3})\s*$/gm)) c.responses.push(Number(m[1]));
  if (!/\bstatus_code\s*=/.test(text.split("\n").find((l) => /^\s*@/.test(l)) ?? "")) c.responses.push(200);
}

function java(text: string, c: ApiContract) {
  for (const m of text.matchAll(/@RequestParam(?:\s*\(([^)]*)\))?\s+(?:final\s+)?[\w<>[\],.? ]+?\s+(\w+)\s*[,)]/g)) c.query.push(annotationName(m[1]) ?? m[2]!);
  for (const m of text.matchAll(/@RequestBody(?:\s*\([^)]*\))?\s+(?:@\w+\s+)*(?:final\s+)?([\w<>.]+)\s+\w+/g)) c.bodyType = m[1]!;
  for (const m of text.matchAll(/@ResponseStatus\(\s*(?:code\s*=\s*|value\s*=\s*)?HttpStatus\.(\w+)/g)) if (SPRING_STATUS[m[1]!]) c.responses.push(SPRING_STATUS[m[1]!]!);
  for (const m of text.matchAll(/HttpStatus\.(\w+)/g)) if (SPRING_STATUS[m[1]!]) c.responses.push(SPRING_STATUS[m[1]!]!);
  for (const m of text.matchAll(/ResponseEntity\s*\.\s*(\w+)\s*\(/g)) if (SPRING_BUILDER[m[1]!]) c.responses.push(SPRING_BUILDER[m[1]!]!);
  if (!c.responses.length) c.responses.push(200);
}

function annotationName(args?: string): string | undefined {
  if (!args) return undefined;
  return args.match(/(?:name|value)\s*=\s*"(\w+)"/)?.[1] ?? args.match(/^\s*"(\w+)"/)?.[1];
}

/** Names from a JS destructuring pattern: `a, b: c, d = 1, ...rest` → a, b, d. */
function destructured(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith("..."))
    .map((x) => x.split(/[:=]/)[0]!.trim())
    .filter((x) => /^[A-Za-z_$][\w$]*$/.test(x));
}

/** Split a parameter list on top-level commas. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function uniq<T>(a: T[]) {
  return [...new Set(a)];
}
