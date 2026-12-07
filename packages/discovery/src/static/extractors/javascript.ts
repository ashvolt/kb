import path from "node:path";
import { HTTP_METHODS, isCapitalized, loc, strLit, walk, type Node } from "../ts-util.js";
import { emptyExtract, type FileCtx, type FileExtract } from "./types.js";

const SERVER_OBJ = /(^app$|^server$|^fastify$|router$|Router$|^r$|^api$)/i;
const CLIENT_OBJ = /(axios|http|client|api|request|fetcher|\$http|ky|got|superagent)/i;
const PAGE_FILE = /(^|\/)(pages?|views?|screens?|routes?)\/|Page\.(t|j)sx?$|Screen\.(t|j)sx?$|View\.(t|j)sx?$/;
const FRAMEWORK_SHELL = /(^|\/)_(app|document|error)\.(t|j)sx?$/;
const METHOD_NAME = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const NEST_METHODS: Record<string, string> = { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", All: "ALL", Head: "HEAD", Options: "OPTIONS" };
const FN_TYPES = new Set(["arrow_function", "function", "function_expression", "function_declaration", "generator_function"]);

/**
 * JavaScript / TypeScript / JSX / TSX.
 * Covers: Express/Fastify/Koa-router style routes, NestJS controllers, Next.js (app + pages router),
 * React components & react-router routes, fetch/axios/HttpClient calls, TypeORM/Mongoose entities.
 */
export function extractJs(ctx: FileCtx): FileExtract {
  const out = emptyExtract();
  const { file } = ctx;
  const compStack: { name: string; node: Node; renders: Set<string> }[] = [];
  const currentComponent = () => compStack[compStack.length - 1];
  const mongooseSchemas = new Map<string, Node>(); // var name -> object node
  let firstSchema: Node | undefined;

  nextjsFileRoutes(ctx, out);

  walk(
    ctx.root,
    (n) => {
      switch (n.type) {
        case "import_statement":
          collectImport(n, out);
          return false;
        case "variable_declarator":
          collectRequire(n, out);
          maybeComponentStart(n);
          maybeMongooseSchema(n);
          break;
        case "function_declaration":
          maybeComponentStart(n);
          break;
        case "class_declaration":
          nestController(n);
          typeormEntity(n);
          break;
        case "call_expression":
          callExpr(n);
          break;
        case "jsx_opening_element":
        case "jsx_self_closing_element":
          jsxElement(n);
          break;
        case "object":
          routeObject(n);
          break;
      }
    },
    (n) => {
      const top = currentComponent();
      if (top && top.node === n) {
        compStack.pop();
        out.facts.push({
          kind: "component",
          name: top.name,
          renders: [...top.renders].sort(),
          // Next.js _app/_document/_error wrap every page; they are not pages themselves
          isPage: !FRAMEWORK_SHELL.test(file) && (PAGE_FILE.test(file) || /(Page|Screen|View)$/.test(top.name)),
          loc: loc(file, n),
        });
      }
    },
  );

  // Mongoose models: model('Order', OrderSchema)
  for (const call of ctx.root.descendantsOfType("call_expression")) {
    const fn = call.childForFieldName("function");
    const name = fn?.type === "member_expression" ? fn.childForFieldName("property")?.text : fn?.text;
    if (name !== "model") continue;
    const args = call.childForFieldName("arguments")?.namedChildren ?? [];
    const modelName = strLit(args[0]);
    if (!modelName) continue;
    const schemaNode = (args[1] && mongooseSchemas.get(args[1].text)) ?? firstSchema;
    const fields = schemaNode ? objectKeys(schemaNode) : [];
    out.facts.push({ kind: "entity", name: modelName, fields, framework: "mongoose", loc: loc(file, call) });
  }

  return out;

  // ---------- helpers (closures over out/ctx) ----------

  function maybeComponentStart(n: Node) {
    let name: string | undefined;
    let fnNode: Node | null = null;
    if (n.type === "function_declaration") {
      name = n.childForFieldName("name")?.text;
      fnNode = n;
    } else {
      name = n.childForFieldName("name")?.text;
      let v = n.childForFieldName("value");
      // React.memo(() => ...), forwardRef((p, ref) => ...)
      if (v?.type === "call_expression") v = v.childForFieldName("arguments")?.namedChildren.find((a) => FN_TYPES.has(a.type)) ?? null;
      if (v && FN_TYPES.has(v.type)) fnNode = v;
    }
    if (!fnNode) return;
    if (!name) name = defaultExportName(n);
    if (!name || !isCapitalized(name)) return;
    if (!containsJsx(fnNode)) return;
    compStack.push({ name, node: n, renders: new Set() });
  }

  function defaultExportName(n: Node) {
    if (n.parent?.type === "export_statement" && n.parent.text.startsWith("export default")) {
      const base = path.basename(file).replace(/\.[^.]+$/, "");
      return base === "index" || base === "page" ? path.basename(path.dirname(file)) : base;
    }
    return undefined;
  }

  function jsxElement(n: Node) {
    const tag = n.childForFieldName("name")?.text;
    if (!tag) return;
    const top = currentComponent();
    if (top && isCapitalized(tag) && tag !== "Fragment" && tag !== "React.Fragment") top.renders.add(tag);

    // react-router: <Route path="/orders" element={<OrdersPage/>} /> or component={OrdersPage}
    if (tag === "Route") {
      const attrs = jsxAttrs(n);
      const p = attrs.get("path");
      const p2 = p ? (strLit(p) ?? strLit(p.namedChildren[0])) : undefined;
      if (p2 !== undefined) {
        out.facts.push({ kind: "ui-route", path: p2, component: jsxTarget(attrs), framework: "react-router", loc: loc(file, n) });
      }
    }
  }

  function routeObject(n: Node) {
    // react-router data routers: { path: "/orders", element: <OrdersPage/> }  /  vue-router: { path, component }
    let p: string | undefined;
    let target: string | undefined;
    for (const pair of n.namedChildren) {
      if (pair.type !== "pair") continue;
      const key = pair.childForFieldName("key")?.text.replace(/['"]/g, "");
      const val = pair.childForFieldName("value");
      if (key === "path") p = strLit(val);
      if ((key === "element" || key === "component" || key === "Component") && val) {
        target = val.type === "identifier" ? val.text : jsxName(val);
      }
    }
    if (p !== undefined && target) out.facts.push({ kind: "ui-route", path: p, component: target, framework: "router-config", loc: loc(file, n) });
  }

  function callExpr(n: Node) {
    const fn = n.childForFieldName("function");
    const args = n.childForFieldName("arguments")?.namedChildren ?? [];
    if (!fn) return;

    // fetch(url, { method })
    if (fn.type === "identifier" && fn.text === "fetch") {
      const url = strLit(args[0]);
      if (url && looksLikeApiPath(url)) {
        const m = args[1]?.type === "object" ? objectProp(args[1], "method") : undefined;
        out.facts.push({ kind: "api-call", method: (m ?? "GET").toUpperCase(), path: url, inComponent: currentComponent()?.name, loc: loc(file, n) });
      }
      return;
    }
    if (fn.type !== "member_expression") return;
    const objNode = fn.childForFieldName("object");
    const prop = fn.childForFieldName("property")?.text ?? "";
    const objName = objNode?.type === "member_expression" ? (objNode.childForFieldName("property")?.text ?? "") : (objNode?.text ?? "");

    // app.use('/api/orders', ordersRouter)
    if (prop === "use" && SERVER_OBJ.test(objName)) {
      const prefix = strLit(args[0]);
      const target = args.find((a, i) => i > 0 && a.type === "identifier");
      if (prefix?.startsWith("/") && target) out.mounts.push({ prefix, ident: target.text });
      return;
    }

    if (!(HTTP_METHODS as readonly string[]).includes(prop)) return;
    const url = strLit(args[0]);
    if (url === undefined) return;
    const hasHandler = args.slice(1).some((a) => FN_TYPES.has(a.type) || a.type === "identifier" || a.type === "member_expression");
    const handlerIsFn = args.slice(1).some((a) => FN_TYPES.has(a.type));

    if (SERVER_OBJ.test(objName) && url.startsWith("/") && hasHandler && (handlerIsFn || !CLIENT_OBJ.test(objName) || /router/i.test(objName))) {
      const last = args[args.length - 1];
      out.rawEndpoints.push({
        method: prop.toUpperCase(),
        path: url,
        handler: last && !FN_TYPES.has(last.type) ? last.text : undefined,
        framework: "express",
        obj: objName,
        loc: loc(file, n),
      });
      return;
    }
    if (CLIENT_OBJ.test(objName) && looksLikeApiPath(url)) {
      out.facts.push({ kind: "api-call", method: prop.toUpperCase(), path: url, inComponent: currentComponent()?.name, loc: loc(file, n) });
    }
  }

  function nestController(cls: Node) {
    const decos = decoratorsOf(cls);
    const ctrl = decos.find((d) => d.name === "Controller");
    if (!ctrl) return;
    const prefix = ctrl.arg ?? "";
    const body = cls.childForFieldName("body");
    for (const m of body?.namedChildren ?? []) {
      if (m.type !== "method_definition") continue;
      for (const d of decoratorsOf(m)) {
        const method = NEST_METHODS[d.name];
        if (!method) continue;
        out.facts.push({
          kind: "endpoint",
          method,
          path: "/" + [prefix, d.arg ?? ""].filter(Boolean).join("/"),
          handler: `${cls.childForFieldName("name")?.text}.${m.childForFieldName("name")?.text}`,
          framework: "nestjs",
          loc: loc(file, m),
        });
      }
    }
  }

  function typeormEntity(cls: Node) {
    if (!decoratorsOf(cls).some((d) => d.name === "Entity")) return;
    const name = cls.childForFieldName("name")?.text;
    if (!name) return;
    const fields: { name: string; type?: string }[] = [];
    for (const m of cls.childForFieldName("body")?.namedChildren ?? []) {
      if (m.type !== "public_field_definition" && m.type !== "field_definition") continue;
      const fname = m.childForFieldName("name")?.text ?? m.childForFieldName("property")?.text;
      const ftype = m.childForFieldName("type")?.text.replace(/^:\s*/, "");
      if (fname) fields.push({ name: fname, type: ftype });
    }
    out.facts.push({ kind: "entity", name, fields, framework: "typeorm", loc: loc(file, cls) });
  }

  function maybeMongooseSchema(n: Node) {
    const v = n.childForFieldName("value");
    if (v?.type !== "new_expression") return;
    const ctor = v.childForFieldName("constructor")?.text ?? "";
    if (!/(^|\.)Schema$/.test(ctor)) return;
    const obj = v.childForFieldName("arguments")?.namedChildren[0];
    if (obj?.type !== "object") return;
    const name = n.childForFieldName("name")?.text;
    if (name) mongooseSchemas.set(name, obj);
    firstSchema ??= obj;
  }
}

// ---------- pure helpers ----------

function collectImport(n: Node, out: FileExtract) {
  const src = strLit(n.childForFieldName("source"));
  if (!src) return;
  for (const c of n.descendantsOfType(["import_clause", "import_specifier", "namespace_import"])) {
    if (c.type === "import_clause") {
      const def = c.namedChildren.find((x) => x.type === "identifier");
      if (def) out.imports.set(def.text, src);
    } else if (c.type === "import_specifier") {
      const local = c.childForFieldName("alias") ?? c.childForFieldName("name");
      if (local) out.imports.set(local.text, src);
    } else {
      const id = c.namedChildren.find((x) => x.type === "identifier");
      if (id) out.imports.set(id.text, src);
    }
  }
}

function collectRequire(n: Node, out: FileExtract) {
  const v = n.childForFieldName("value");
  if (v?.type !== "call_expression" || v.childForFieldName("function")?.text !== "require") return;
  const src = strLit(v.childForFieldName("arguments")?.namedChildren[0]);
  const name = n.childForFieldName("name");
  if (src && name?.type === "identifier") out.imports.set(name.text, src);
}

function containsJsx(n: Node) {
  return n.descendantsOfType(["jsx_element", "jsx_self_closing_element", "jsx_fragment"]).length > 0;
}

function jsxAttrs(n: Node): Map<string, Node> {
  const m = new Map<string, Node>();
  for (const a of n.namedChildren) {
    if (a.type !== "jsx_attribute") continue;
    const [k, v] = a.namedChildren;
    if (k && v) m.set(k.text, v);
  }
  return m;
}

function jsxName(n: Node): string | undefined {
  const el = n.type === "jsx_expression" ? n.namedChildren[0] : n;
  if (!el) return undefined;
  if (el.type === "identifier") return el.text;
  const open = el.type === "jsx_element" ? el.namedChildren.find((c) => c.type === "jsx_opening_element") : el;
  return open?.childForFieldName("name")?.text;
}

function jsxTarget(attrs: Map<string, Node>) {
  const v = attrs.get("element") ?? attrs.get("component") ?? attrs.get("Component");
  return v ? jsxName(v) : undefined;
}

interface Deco {
  name: string;
  arg?: string;
}

/** Decorators attached to a class/method, handling grammar placement differences. */
function decoratorsOf(n: Node): Deco[] {
  const nodes: Node[] = n.namedChildren.filter((c) => c.type === "decorator");
  let prev = n.previousNamedSibling;
  while (prev?.type === "decorator") {
    nodes.push(prev);
    prev = prev.previousNamedSibling;
  }
  if (n.parent?.type === "export_statement") nodes.push(...n.parent.namedChildren.filter((c) => c.type === "decorator"));
  return nodes.map((d) => {
    const inner = d.namedChildren[0];
    if (inner?.type === "call_expression") {
      const a0 = inner.childForFieldName("arguments")?.namedChildren[0];
      return { name: inner.childForFieldName("function")?.text ?? "", arg: strLit(a0) ?? (a0?.type === "object" ? objectProp(a0, "path") : undefined) };
    }
    return { name: inner?.text ?? "" };
  });
}

function objectProp(obj: Node, key: string): string | undefined {
  for (const p of obj.namedChildren) {
    if (p.type === "pair" && p.childForFieldName("key")?.text.replace(/['"]/g, "") === key) return strLit(p.childForFieldName("value"));
  }
  return undefined;
}

function objectKeys(obj: Node): { name: string; type?: string }[] {
  const out: { name: string; type?: string }[] = [];
  for (const p of obj.namedChildren) {
    if (p.type !== "pair") continue;
    const k = p.childForFieldName("key")?.text.replace(/['"]/g, "");
    const v = p.childForFieldName("value");
    let t = v?.type === "identifier" ? v.text : v?.type === "object" ? (objectPropRaw(v, "type") ?? "object") : v?.type === "array" ? "array" : undefined;
    if (k) out.push({ name: k, type: t });
  }
  return out;
}

function objectPropRaw(obj: Node, key: string) {
  for (const p of obj.namedChildren) if (p.type === "pair" && p.childForFieldName("key")?.text === key) return p.childForFieldName("value")?.text;
  return undefined;
}

function looksLikeApiPath(u: string) {
  return u.startsWith("/") || /^https?:\/\//.test(u) || u.startsWith("${");
}

/** Next.js file-system routing. Only active when the project depends on `next`. */
function nextjsFileRoutes(ctx: FileCtx, out: FileExtract) {
  if (!ctx.hints.nextjs) return;
  const f = ctx.file;
  const segs = (s: string) =>
    "/" +
    s
      .split("/")
      .filter((x) => x && !/^\(.*\)$/.test(x) && !x.startsWith("@"))
      .join("/");
  let m = f.match(/(?:^|\/)app\/(.*?)\/?page\.(?:t|j)sx?$/);
  if (m) {
    out.facts.push({ kind: "ui-route", path: segs(m[1] ?? ""), framework: "nextjs-app", component: pageComponentName(ctx), loc: loc(f, ctx.root) });
    return;
  }
  m = f.match(/(?:^|\/)app\/(.*?)\/?route\.(?:t|j)s$/);
  if (m) {
    const p = segs(m[1] ?? "");
    for (const fn of ctx.root.descendantsOfType(["function_declaration", "variable_declarator"])) {
      const name = fn.childForFieldName("name")?.text ?? "";
      if (fn.parent?.type !== "export_statement" && fn.parent?.parent?.type !== "export_statement") continue;
      if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name))
        out.facts.push({ kind: "endpoint", method: name, path: p, handler: name, framework: "nextjs-app", loc: loc(f, fn) });
    }
    return;
  }
  m = f.match(/(?:^|\/)pages\/(.+)\.(?:t|j)sx?$/);
  if (m && !/(^|\/)_(app|document|error)$/.test(m[1]!)) {
    const route = segs(m[1]!.replace(/(^|\/)index$/, ""));
    if (route.startsWith("/api")) {
      const methods = pagesApiMethods(ctx);
      for (const method of methods.length ? methods : ["ANY"]) out.facts.push({ kind: "endpoint", method, path: route, framework: "nextjs-pages", loc: loc(f, ctx.root) });
    } else out.facts.push({ kind: "ui-route", path: route, component: pageComponentName(ctx), framework: "nextjs-pages", loc: loc(f, ctx.root) });
  }
}

/**
 * Methods a Next.js pages-router API handler answers. One handler serves every method, so the method is
 * chosen in code: an object of handlers keyed by method in the default export
 * (`export default handler({ GET: …, POST: … })`), `req.method === "POST"`, or `case "POST":` in a switch
 * on the method. Empty when none is found (the endpoint is then "ANY").
 */
function pagesApiMethods(ctx: FileCtx): string[] {
  const found = new Set<string>();
  const exp = ctx.root.namedChildren.find((c) => c.type === "export_statement" && c.text.startsWith("export default"));
  for (const obj of exp?.descendantsOfType("object") ?? [])
    for (const p of obj.namedChildren) {
      const key = p.type === "pair" ? p.childForFieldName("key")?.text.replace(/^["']|["']$/g, "") : p.type === "shorthand_property_identifier" ? p.text : undefined;
      if (key && METHOD_NAME.test(key)) found.add(key);
    }
  const src = ctx.source;
  for (const m of src.matchAll(/\bmethod\s*[!=]==?\s*["'`]([A-Z]+)["'`]|["'`]([A-Z]+)["'`]\s*[!=]==?\s*[\w.]*\bmethod\b/g)) {
    const v = m[1] ?? m[2]!;
    // `!== "POST"` guards ("only POST is allowed") name the method as much as `=== "POST"` does
    if (METHOD_NAME.test(v)) found.add(v);
  }
  if (/switch\s*\(\s*[\w.]*\bmethod\b/.test(src)) for (const m of src.matchAll(/case\s+["'`]([A-Z]+)["'`]\s*:/g)) if (METHOD_NAME.test(m[1]!)) found.add(m[1]!);
  return [...found].sort();
}

function pageComponentName(ctx: FileCtx) {
  const exp = ctx.root.namedChildren.find((c) => c.type === "export_statement" && c.text.startsWith("export default"));
  const decl = exp?.namedChildren.find((c) => c.type === "function_declaration" || c.type === "identifier");
  const name = decl?.type === "identifier" ? decl.text : decl?.childForFieldName("name")?.text;
  return name ?? path.basename(path.dirname(ctx.file));
}
