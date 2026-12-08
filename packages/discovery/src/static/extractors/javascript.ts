import path from "node:path";
import { HTTP_METHODS, isCapitalized, loc, strLit, walk, type Node } from "../ts-util.js";
import type { CallRef, FieldRule, Reaction } from "../facts.js";
import { emptyExtract, type ClassInfo, type FileCtx, type FileExtract, type FnInfo, type NgComponent } from "./types.js";

const SERVER_OBJ = /(^app$|^server$|^fastify$|router$|Router$|^r$|^api$)/i;
const CLIENT_OBJ = /(axios|http|client|api|request|fetcher|\$http|ky|got|superagent)/i;
const PAGE_FILE = /(^|\/)(pages?|views?|screens?|routes?)\/|Page\.(t|j)sx?$|Screen\.(t|j)sx?$|View\.(t|j)sx?$/;
const FRAMEWORK_SHELL = /(^|\/)_(app|document|error)\.(t|j)sx?$/;
const METHOD_NAME = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
const NEST_METHODS: Record<string, string> = { Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", All: "ALL", Head: "HEAD", Options: "OPTIONS" };
const FN_TYPES = new Set(["arrow_function", "function", "function_expression", "function_declaration", "generator_function"]);
/** UI events that are user actions (not every keystroke). */
const ACTION_EVENTS = new Set(["click", "submit", "dblclick", "doubleclick"]);
const MESSAGE_OBJ = /(snack|toast|notif|message|alert|flash)/i;
const MESSAGE_METHODS = new Set(["open", "success", "error", "info", "warning", "warn", "show", "add", "danger", "notify"]);

/**
 * JavaScript / TypeScript / JSX / TSX.
 * Covers: Express/Fastify/Koa-router style routes, NestJS controllers, Next.js (app + pages router),
 * React components & react-router routes, Angular component classes, routes and reactive forms,
 * fetch/axios/HttpClient calls, TypeORM/Mongoose entities. Also records every named function with the
 * calls it makes, for the call graph (callgraph.ts).
 */
export function extractJs(ctx: FileCtx): FileExtract {
  const out = emptyExtract();
  const { file } = ctx;
  const compStack: { name: string; node: Node; renders: Set<string> }[] = [];
  const currentComponent = () => compStack[compStack.length - 1];
  const fnStack: { node: Node; info: FnInfo }[] = [];
  const classStack: { node: Node; info: ClassInfo; consts: Map<string, string>; ng?: NgComponent }[] = [];
  const currentClass = () => classStack[classStack.length - 1];
  const mongooseSchemas = new Map<string, Node>(); // var name -> object node
  let firstSchema: Node | undefined;
  const fileConsts = topLevelConsts(ctx.root);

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
          maybeFnStart(n, n.childForFieldName("name")?.text, n.childForFieldName("value"));
          break;
        case "function_declaration":
          maybeComponentStart(n);
          maybeFnStart(n, n.childForFieldName("name")?.text, n);
          break;
        case "method_definition":
          maybeFnStart(n, n.childForFieldName("name")?.text, n);
          break;
        case "pair":
          maybeFnStart(n, n.childForFieldName("key")?.text.replace(/['"]/g, ""), n.childForFieldName("value"));
          break;
        case "public_field_definition":
        case "field_definition":
          maybeFnStart(n, (n.childForFieldName("name") ?? n.childForFieldName("property"))?.text, n.childForFieldName("value"));
          break;
        case "assignment_expression":
          assignment(n);
          break;
        case "class_declaration":
        case "class":
          classStart(n);
          nestController(n);
          typeormEntity(n);
          break;
        case "call_expression":
          callExpr(n);
          break;
        case "new_expression":
          if (/(^|\.)FormGroup$/.test(n.childForFieldName("constructor")?.text ?? "")) formGroup(n, n.childForFieldName("arguments")?.namedChildren[0]);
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
          framework: "react",
        });
      }
      if (fnStack.length && fnStack[fnStack.length - 1]!.node === n) fnStack.pop();
      if (classStack.length && currentClass()!.node === n) {
        const c = classStack.pop()!;
        if (c.ng) out.ngComponents.push(c.ng);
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

  /** Every named function, method or object-literal method becomes a call-graph node. */
  function maybeFnStart(n: Node, name: string | undefined, value: Node | null | undefined) {
    if (!name || !value) return;
    let fn: Node | null = value;
    // React.memo(() => …), useCallback(() => …, [])
    if (fn.type === "call_expression") fn = fn.childForFieldName("arguments")?.namedChildren.find((a) => FN_TYPES.has(a.type)) ?? null;
    const isMethod = n.type === "method_definition";
    if (!isMethod && (!fn || !FN_TYPES.has(fn.type))) return;
    const cls = currentClass();
    const inClassBody = cls && (n.type === "method_definition" || n.type === "public_field_definition" || n.type === "field_definition") && sameNode(n.parent?.parent, cls.node);
    let qual: string;
    if (inClassBody) qual = `${cls.info.name}.${name}`;
    else if (n.type === "pair" || (isMethod && n.parent?.type === "object")) {
      // object-literal method: `const api = { list() {…} }` -> api.list; `module.exports = { create }` -> create
      const holder = n.parent?.parent;
      const owner = holder?.type === "variable_declarator" ? holder.childForFieldName("name")?.text : undefined;
      qual = owner ? `${owner}.${name}` : name;
    } else {
      const parent = fnStack[fnStack.length - 1];
      qual = parent ? `${parent.info.qual}.${name}` : name;
    }
    const info: FnInfo = {
      qual,
      cls: inClassBody ? cls.info.name : (fnStack[fnStack.length - 1]?.info.cls ?? undefined),
      loc: loc(file, n),
      calls: [],
      reactions: [],
      params: paramNames(isMethod ? n : fn!),
      http: [],
    };
    out.fns.push(info);
    fnStack.push({ node: n, info });
  }

  function classStart(n: Node) {
    const name = n.childForFieldName("name")?.text;
    if (!name) return;
    const decos = decoratorsOf(n);
    const info: ClassInfo = { name, fields: {}, decorators: decos.map((d) => d.name) };
    const consts = new Map<string, string>();
    const body = n.childForFieldName("body");
    const inputs: string[] = [];
    const outputs: string[] = [];
    for (const m of body?.namedChildren ?? []) {
      if (m.type === "method_definition" && m.childForFieldName("name")?.text === "constructor") {
        // constructor(private orders: OrderService, @InjectRepository(Order) private repo: Repository<Order>)
        for (const p of m.childForFieldName("parameters")?.namedChildren ?? []) {
          const pn = p.childForFieldName("pattern")?.text;
          const pt = p.childForFieldName("type")?.text.replace(/^:\s*/, "");
          if (pn && pt) info.fields[pn] = pt;
        }
      }
      if (m.type !== "public_field_definition" && m.type !== "field_definition") continue;
      const fname = (m.childForFieldName("name") ?? m.childForFieldName("property"))?.text;
      if (!fname) continue;
      const ftype = m.childForFieldName("type")?.text.replace(/^:\s*/, "");
      const value = m.childForFieldName("value");
      // private orders = inject(OrderService)
      const injected = value?.type === "call_expression" && value.childForFieldName("function")?.text === "inject" ? value.childForFieldName("arguments")?.namedChildren[0]?.text : undefined;
      if (ftype || injected) info.fields[fname] = (ftype ?? injected)!;
      const s = value ? constString(value, fileConsts, consts) : undefined;
      if (s !== undefined) consts.set(fname, s);
      const fieldDecos = decoratorsOf(m).map((d) => d.name);
      const vtext = value?.text ?? "";
      if (fieldDecos.includes("Input") || /^input(\.required)?\s*[<(]/.test(vtext) || /^model\s*[<(]/.test(vtext)) inputs.push(fname);
      if (fieldDecos.includes("Output") || /^output\s*[<(]/.test(vtext) || /^new EventEmitter\b/.test(vtext)) outputs.push(fname);
    }
    out.classes.push(info);
    const entry: (typeof classStack)[number] = { node: n, info, consts };
    const comp = decos.find((d) => d.name === "Component");
    if (comp?.obj) {
      const tpl = objectPropNode(comp.obj, "template");
      entry.ng = {
        name,
        selector: objectProp(comp.obj, "selector"),
        templateUrl: objectProp(comp.obj, "templateUrl"),
        template: tpl ? strLit(tpl) : undefined,
        templateLine: tpl ? tpl.startPosition.row + 1 : undefined,
        inputs,
        outputs,
        forms: {},
        loc: loc(file, n),
      };
    }
    classStack.push(entry);
  }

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
    if (top) reactEvents(n, tag, top.name);
  }

  /** <button onClick={save}>Save</button>, <form onSubmit={…}>: user actions on plain elements. */
  function reactEvents(n: Node, tag: string, component: string) {
    if (isCapitalized(tag)) return; // props on child components are the child's API, not a user action here
    const attrs = jsxAttrs(n);
    for (const [k, v] of attrs) {
      const m = k.match(/^on([A-Z]\w*)$/);
      if (!m) continue;
      const event = m[1]!.toLowerCase();
      if (!ACTION_EVENTS.has(event)) continue;
      const expr = v.type === "jsx_expression" ? v.namedChildren[0] : v;
      if (!expr) continue;
      const start = FN_TYPES.has(expr.type) ? callRefsIn(expr) : expr.type === "identifier" ? [{ method: expr.text, line: expr.startPosition.row + 1 }] : expr.type === "member_expression" ? [memberRef(expr)] : [];
      const strAttr = (name: string) => {
        const a = attrs.get(name);
        return a ? (strLit(a) ?? strLit(a.namedChildren[0])) : undefined;
      };
      const label = jsxText(n) || strAttr("aria-label") || strAttr("title") || strAttr("placeholder") || strAttr("name") || strAttr("value") || (tag === "form" ? submitText(n) : "") || undefined;
      out.facts.push({
        kind: "interaction",
        component,
        element: { tag, ...(label ? { label } : {}) },
        event,
        handler: expr.type === "identifier" || expr.type === "member_expression" ? expr.text : compact(expr.text),
        start: start.filter((r): r is CallRef => !!r),
        framework: "react",
        loc: loc(file, n),
      });
    }
  }

  function routeObject(n: Node) {
    // react-router data routers: { path: "/orders", element: <OrdersPage/> }  /  vue-router / Angular: { path, component }
    let p: string | undefined;
    let target: string | undefined;
    let angularish = false;
    for (const pair of n.namedChildren) {
      if (pair.type !== "pair") continue;
      const key = pair.childForFieldName("key")?.text.replace(/['"]/g, "");
      const val = pair.childForFieldName("value");
      if (key === "path") p = strLit(val);
      if ((key === "element" || key === "component" || key === "Component") && val) {
        target = val.type === "identifier" ? val.text : jsxName(val);
      }
      // Angular lazy route: loadComponent: () => import('./x').then(m => m.XComponent)
      if (key === "loadComponent" && val) {
        target = val.text.match(/\.then\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.(\w+)/)?.[2] ?? target;
        angularish = true;
      }
    }
    if (p === undefined || !target || p === "**") return;
    const full = joinPaths(routePrefix(n), p);
    out.facts.push({ kind: "ui-route", path: full.startsWith("/") || angularish || !p.startsWith("/") ? full : p, component: target, framework: "router-config", loc: loc(file, n) });
  }

  function callExpr(n: Node) {
    const fn = n.childForFieldName("function");
    const args = n.childForFieldName("arguments")?.namedChildren ?? [];
    if (!fn) return;
    recordCall(n, fn);

    // fetch(url, { method })
    if (fn.type === "identifier" && fn.text === "fetch") {
      const url = urlOf(args[0]);
      if (url && looksLikeApiPath(url)) {
        const m = args[1]?.type === "object" ? objectProp(args[1], "method") : undefined;
        apiCall((m ?? "GET").toUpperCase(), url, n);
      }
      return;
    }
    if (fn.type !== "member_expression") return;
    const objNode = fn.childForFieldName("object");
    const prop = fn.childForFieldName("property")?.text ?? "";
    const objName = objNode?.type === "member_expression" ? (objNode.childForFieldName("property")?.text ?? "") : (objNode?.text ?? "");

    // window.open("/api/orders/export/csv"): a download link
    if (prop === "open" && objName === "window") {
      const url = urlOf(args[0]);
      if (url && url.startsWith("/api")) apiCall("GET", url, n);
      return;
    }

    // fb.group({...}) / this.fb.nonNullable.group({...})
    if (prop === "group" && args[0]?.type === "object") {
      formGroup(n, args[0]);
      return;
    }

    // app.use('/api/orders', ordersRouter)
    if (prop === "use" && SERVER_OBJ.test(objName)) {
      const prefix = strLit(args[0]);
      const target = args.find((a, i) => i > 0 && a.type === "identifier");
      if (prefix?.startsWith("/") && target) out.mounts.push({ prefix, ident: target.text });
      return;
    }

    // superagent: request.del(url)
    if (prop === "del" && CLIENT_OBJ.test(objName)) {
      const url = urlOf(args[0]);
      if (url && looksLikeApiPath(url)) apiCall("DELETE", url, n);
      return;
    }
    if (!(HTTP_METHODS as readonly string[]).includes(prop)) return;
    const url = urlOf(args[0]);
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
        start: last ? handlerStart(last) : [],
      });
      return;
    }
    if (CLIENT_OBJ.test(objName) && looksLikeApiPath(url)) apiCall(prop.toUpperCase(), url, n);
  }

  function apiCall(method: string, url: string, n: Node) {
    // a helper whose path is its parameter: `${API_ROOT}${url}`, `${environment.api}${path}`, url
    const top = fnStack[fnStack.length - 1]?.info;
    const param = top?.params.find((p) => p && pathFromParam(url, p));
    if (top && param) {
      top.http.push({ method, template: url, param, index: top.params.indexOf(param) });
      return;
    }
    out.facts.push({
      kind: "api-call",
      method,
      // `${environment.apiUrl}/orders`, `${this.base}/orders`: the unresolved base is the server's address, not part of the route
      path: url.replace(/^\$\{[^}]*\}(?=\/)/, ""),
      inComponent: currentComponent()?.name,
      inFunctions: fnStack.map((f) => f.info.qual),
      loc: loc(file, n),
    });
  }

  /** The call as written, recorded on every enclosing function (calls in a nested callback count for its parents). */
  function recordCall(n: Node, fn: Node) {
    if (!fnStack.length) return;
    const ref: CallRef | undefined = fn.type === "identifier" ? { method: fn.text, line: n.startPosition.row + 1 } : fn.type === "member_expression" ? memberRef(fn) : undefined;
    if (ref) {
      const args = (n.childForFieldName("arguments")?.namedChildren ?? []).slice(0, 4).map((a) => (a.type === "string" || a.type === "template_string" || a.type === "binary_expression" || a.type === "identifier" ? (urlOf(a) ?? null) : null));
      if (args.some((a) => a !== null)) ref.args = args;
    }
    const reaction = reactionOf(n, fn);
    for (const f of fnStack) {
      if (ref) f.info.calls.push(ref);
      if (reaction) f.info.reactions.push(reaction);
    }
  }

  /** `this.error = "Could not save"`: a message shown through a bound field. Also CommonJS `exports.create = (req, res) => …`. */
  function assignment(n: Node) {
    const left = n.childForFieldName("left");
    const right = n.childForFieldName("right");
    if (!left || !right) return;
    const lt = left.text;
    const exp = lt.match(/^(?:module\.)?exports\.(\w+)$/);
    if (exp) maybeFnStart(n, exp[1], right);
    const m = lt.match(/^this\.(\w*(?:error|message|msg|notice|alert)\w*)$/i);
    if (m && fnStack.length) {
      const text = strLit(right);
      if (!text) return;
      const r: Reaction = { kind: "message", text, branch: /error/i.test(m[1]!) || inErrorBranch(n) ? "error" : "success" };
      for (const f of fnStack) f.info.reactions.push(r);
    }
  }

  /** Navigation and messages the UI shows: router.navigate, navigate('/x'), snackBar.open, toastr.success, alert. */
  function reactionOf(n: Node, fn: Node): Reaction | undefined {
    const args = n.childForFieldName("arguments")?.namedChildren ?? [];
    const branch = inErrorBranch(n) ? "error" : "success";
    const method = fn.type === "member_expression" ? (fn.childForFieldName("property")?.text ?? "") : fn.text;
    const recv = fn.type === "member_expression" ? (fn.childForFieldName("object")?.text ?? "") : "";
    if ((method === "navigate" || method === "navigateByUrl" || ((method === "push" || method === "replace") && /router|history/i.test(recv))) && args[0]) {
      const target = args[0].type === "array" ? args[0].namedChildren.map((a) => urlOf(a) ?? ":param").join("/").replace(/\/+/g, "/") : urlOf(args[0]);
      if (target && (target.startsWith("/") || /^[\w-]+/.test(target))) return { kind: "navigate", text: target, branch };
      return undefined;
    }
    // this.saved.emit(order): an @Output event to the parent component
    if (method === "emit" && /^this\.\w+$/.test(recv)) return { kind: "emit", text: recv.slice(5), branch };
    const messageCall = (MESSAGE_OBJ.test(recv) && MESSAGE_METHODS.has(method)) || (!recv && (method === "alert" || method === "toast"));
    if (messageCall && args[0]) {
      let text = strLit(args[0]);
      if (args[0].type === "object") text = objectProp(args[0], "detail") ?? objectProp(args[0], "summary") ?? objectProp(args[0], "message");
      text ??= args[0].text.length <= 60 ? args[0].text : undefined;
      if (!text) return undefined;
      const tone = /error|danger/i.test(method) ? "error" : branch;
      return { kind: "message", text, branch: tone };
    }
    return undefined;
  }

  /** `name: ['', [Validators.required, Validators.minLength(3)]]` -> rules, kept on the component class. */
  function formGroup(n: Node, obj: Node | undefined) {
    const cls = currentClass();
    if (!cls?.ng || obj?.type !== "object") return;
    const target = formTarget(n);
    if (!target) return;
    const rules: FieldRule[] = [];
    for (const p of obj.namedChildren) {
      if (p.type !== "pair") continue;
      const field = p.childForFieldName("key")?.text.replace(/['"]/g, "");
      const value = p.childForFieldName("value")?.text ?? "";
      if (!field) continue;
      for (const m of value.matchAll(/Validators\.(\w+)(?:\(([^)]*)\))?/g)) {
        const arg = m[2]?.trim();
        rules.push({ field, rule: m[1]!, ...(arg ? { value: arg.replace(/^['"`]|['"`]$/g, "") } : {}) });
      }
    }
    cls.ng.forms[target] = rules;
  }

  function handlerStart(h: Node): CallRef[] {
    if (FN_TYPES.has(h.type)) return callRefsIn(h);
    if (h.type === "identifier") return [{ method: h.text, line: h.startPosition.row + 1 }];
    if (h.type === "member_expression") return [memberRef(h)];
    // asyncHandler(ctrl.create), catchAsync(async (req, res) => …)
    if (h.type === "call_expression") {
      const inner = h.childForFieldName("arguments")?.namedChildren[0];
      return inner ? handlerStart(inner) : [];
    }
    return [];
  }

  /** A URL from a literal, a template, `base + "/x"`, a module constant, or a string field of this class. */
  function urlOf(n: Node | null | undefined): string | undefined {
    if (!n) return undefined;
    return constString(n, fileConsts, currentClass()?.consts) ?? strLit(n);
  }

  function nestController(cls: Node) {
    const decos = decoratorsOf(cls);
    const ctrl = decos.find((d) => d.name === "Controller");
    if (!ctrl) return;
    const prefix = ctrl.arg ?? "";
    const body = cls.childForFieldName("body");
    const clsName = cls.childForFieldName("name")?.text;
    for (const m of body?.namedChildren ?? []) {
      if (m.type !== "method_definition") continue;
      for (const d of decoratorsOf(m)) {
        const method = NEST_METHODS[d.name];
        if (!method) continue;
        const mName = m.childForFieldName("name")?.text ?? "";
        out.facts.push({
          kind: "endpoint",
          method,
          path: "/" + [prefix, d.arg ?? ""].filter(Boolean).join("/"),
          handler: `${clsName}.${mName}`,
          framework: "nestjs",
          loc: loc(file, m),
          start: [{ recv: "this", method: mName, line: m.startPosition.row + 1 }],
          startClass: clsName,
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

/** web-tree-sitter hands out a new object for every `.parent` / child access: compare positions, not identity. */
function sameNode(a: Node | null | undefined, b: Node | null | undefined): boolean {
  return !!a && !!b && a.startIndex === b.startIndex && a.endIndex === b.endIndex && a.type === b.type;
}

function memberRef(fn: Node): CallRef {
  return { recv: fn.childForFieldName("object")?.text.replace(/\s+/g, "") ?? "", method: fn.childForFieldName("property")?.text ?? "", line: fn.startPosition.row + 1 };
}

/**
 * Does the URL take its path from parameter `p`? Yes for `${url}`, `${API_ROOT}${url}`, `https://host/api${url}`;
 * no for `/articles/${slug}`, where the parameter is one segment of a known path.
 */
function pathFromParam(url: string, p: string): boolean {
  const at = url.indexOf("${" + p + "}");
  if (at < 0) return false;
  const before = url.slice(0, at);
  return before === "" || before.endsWith("}") || (!before.endsWith("/") && /^(https?:\/\/[^/]+)?(\/[\w.-]+)*$/.test(before));
}

/** Parameter names of a function or method, in order (destructured parameters count as one, unnamed). */
function paramNames(fn: Node): string[] {
  const single = fn.childForFieldName("parameter");
  if (single) return [single.text];
  const ps = fn.childForFieldName("parameters");
  return (ps?.namedChildren ?? []).map((p) => {
    const pat = p.childForFieldName("pattern") ?? p.childForFieldName("left") ?? p;
    return pat.type === "identifier" ? pat.text : "";
  });
}

/** Calls written directly in a function body (an inline handler), in source order. */
function callRefsIn(fn: Node): CallRef[] {
  const refs: CallRef[] = [];
  for (const c of fn.descendantsOfType("call_expression")) {
    const f = c.childForFieldName("function");
    if (f?.type === "identifier") refs.push({ method: f.text, line: c.startPosition.row + 1 });
    else if (f?.type === "member_expression") refs.push(memberRef(f));
  }
  return refs;
}

/** Inside catchError(...), .catch(...), a catch clause, an `error:` callback, or the second argument of subscribe/then. */
function inErrorBranch(n: Node): boolean {
  let cur: Node | null = n;
  while (cur) {
    const parent: Node | null = cur.parent;
    if (!parent) return false;
    if (parent.type === "catch_clause") return true;
    if (parent.type === "pair" && /^['"]?error['"]?$/.test(parent.childForFieldName("key")?.text ?? "") && sameNode(cur, parent.childForFieldName("value"))) return true;
    if (parent.type === "arguments" && FN_TYPES.has(cur.type)) {
      const call = parent.parent;
      const callee = call?.childForFieldName("function");
      const name = callee?.type === "member_expression" ? callee.childForFieldName("property")?.text : callee?.text;
      if (name === "catchError" || name === "catch") return true;
      if ((name === "subscribe" || name === "then") && sameNode(parent.namedChildren[1], cur)) return true;
    }
    if (FN_TYPES.has(cur.type) && (cur.type === "function_declaration" || parent.type === "class_body")) return false;
    if (parent.type === "method_definition") return false;
    cur = parent;
  }
  return false;
}

/** Where a form group is stored: `this.orderForm = …`, `orderForm = this.fb.group(…)`, `const form = …`. */
function formTarget(n: Node): string | undefined {
  let cur: Node | null = n.parent;
  while (cur && cur.type !== "class_body" && cur.type !== "program") {
    if (cur.type === "assignment_expression") return cur.childForFieldName("left")?.text.replace(/^this\./, "");
    if (cur.type === "public_field_definition" || cur.type === "field_definition") return (cur.childForFieldName("name") ?? cur.childForFieldName("property"))?.text;
    if (cur.type === "variable_declarator") return cur.childForFieldName("name")?.text;
    cur = cur.parent;
  }
  return undefined;
}

/** Module-level `const X = "…"` strings, resolved through each other. */
function topLevelConsts(root: Node): Map<string, string> {
  const consts = new Map<string, string>();
  for (const st of root.namedChildren) {
    const decl = st.type === "export_statement" ? st.namedChildren.find((c) => c.type === "lexical_declaration" || c.type === "variable_declaration") : st;
    if (decl?.type !== "lexical_declaration" && decl?.type !== "variable_declaration") continue;
    for (const d of decl.namedChildren) {
      if (d.type !== "variable_declarator") continue;
      const name = d.childForFieldName("name")?.text;
      const v = d.childForFieldName("value");
      const s = name && v ? constString(v, consts) : undefined;
      if (name && s !== undefined) consts.set(name, s);
    }
  }
  return consts;
}

/** Evaluate a string expression where the code makes it knowable; unknown parts stay as `${expr}`. */
function constString(n: Node, consts: Map<string, string>, fields?: Map<string, string>): string | undefined {
  switch (n.type) {
    case "string":
      return strLit(n);
    case "template_string":
      return n.text.slice(1, -1).replace(/\$\{([^}]*)\}/g, (all, expr: string) => lookup(expr.trim()) ?? all);
    case "binary_expression": {
      if (n.childForFieldName("operator")?.text !== "+" && !n.text.includes("+")) return undefined;
      const l = n.childForFieldName("left");
      const r = n.childForFieldName("right");
      if (!l || !r) return undefined;
      const ls = constString(l, consts, fields) ?? `\${${l.text}}`;
      const rs = constString(r, consts, fields) ?? `\${${r.text}}`;
      return ls.startsWith("${") && rs.startsWith("${") ? undefined : ls + rs;
    }
    case "identifier":
    case "member_expression":
      return lookup(n.text);
    case "parenthesized_expression":
    case "as_expression":
      return n.namedChildren[0] ? constString(n.namedChildren[0], consts, fields) : undefined;
    default:
      return undefined;
  }
  function lookup(expr: string): string | undefined {
    if (consts.has(expr)) return consts.get(expr);
    const f = expr.match(/^this\.(\w+)$/);
    if (f && fields?.has(f[1]!)) return fields.get(f[1]!);
    return undefined;
  }
}

/** Parent route paths of a nested route object: `{ path: 'orders', children: [ { path: ':id', … } ] }`. */
function routePrefix(obj: Node): string {
  const arr = obj.parent;
  const pair = arr?.parent;
  if (arr?.type !== "array" || pair?.type !== "pair" || pair.childForFieldName("key")?.text.replace(/['"]/g, "") !== "children") return "";
  const parent = pair.parent;
  if (parent?.type !== "object") return "";
  let p = "";
  for (const c of parent.namedChildren) if (c.type === "pair" && c.childForFieldName("key")?.text.replace(/['"]/g, "") === "path") p = strLit(c.childForFieldName("value")) ?? "";
  return joinPaths(routePrefix(parent), p);
}

function joinPaths(a: string, b: string): string {
  const s = [a, b].filter((x) => x !== "").join("/").replace(/\/+/g, "/");
  return s.startsWith("/") ? s : "/" + s;
}

function compact(s: string) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 80 ? t.slice(0, 77) + "…" : t;
}

/** Visible text of a JSX element (its literal children). */
function jsxText(open: Node): string {
  const el = open.parent?.type === "jsx_element" ? open.parent : undefined;
  if (!el) return "";
  return el.namedChildren
    .filter((c) => c.type === "jsx_text")
    .map((c) => c.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A form is named by its submit button: <button type="submit">Create order</button>. */
function submitText(formOpen: Node): string {
  const form = formOpen.parent?.type === "jsx_element" ? formOpen.parent : undefined;
  for (const b of form?.descendantsOfType("jsx_opening_element") ?? []) {
    if (b.childForFieldName("name")?.text !== "button") continue;
    const type = b.namedChildren.find((a) => a.type === "jsx_attribute" && a.namedChildren[0]?.text === "type")?.namedChildren[1];
    if (type && strLit(type) !== "submit") continue;
    const t = jsxText(b);
    if (t) return t;
  }
  return "";
}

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
  // const { create, list } = require('./controller')
  if (src && name?.type === "object_pattern") for (const id of name.descendantsOfType("shorthand_property_identifier_pattern")) out.imports.set(id.text, src);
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
  /** The decorator's object argument, e.g. @Component({ selector, templateUrl }). */
  obj?: Node;
}

/** Decorators attached to a class/method/field, handling grammar placement differences. */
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
      return {
        name: inner.childForFieldName("function")?.text ?? "",
        arg: strLit(a0) ?? (a0?.type === "object" ? objectProp(a0, "path") : undefined),
        obj: a0?.type === "object" ? a0 : undefined,
      };
    }
    return { name: inner?.text ?? "" };
  });
}

function objectPropNode(obj: Node, key: string): Node | undefined {
  for (const p of obj.namedChildren) if (p.type === "pair" && p.childForFieldName("key")?.text.replace(/['"]/g, "") === key) return p.childForFieldName("value") ?? undefined;
  return undefined;
}

function objectProp(obj: Node, key: string): string | undefined {
  return strLit(objectPropNode(obj, key));
}

function objectKeys(obj: Node): { name: string; type?: string }[] {
  const out: { name: string; type?: string }[] = [];
  for (const p of obj.namedChildren) {
    if (p.type !== "pair") continue;
    const k = p.childForFieldName("key")?.text.replace(/['"]/g, "");
    const v = p.childForFieldName("value");
    const t = v?.type === "identifier" ? v.text : v?.type === "object" ? (objectPropRaw(v, "type") ?? "object") : v?.type === "array" ? "array" : undefined;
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
        out.facts.push({ kind: "endpoint", method: name, path: p, handler: name, framework: "nextjs-app", loc: loc(f, fn), start: [{ method: name, line: fn.startPosition.row + 1 }] });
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
