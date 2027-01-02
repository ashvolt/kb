import path from "node:path";
import { HTTP_METHODS, isCapitalized, loc, strLit, walk, type Node } from "../ts-util.js";
import type { CallRef, Column, FieldRule, Reaction, ServerRule } from "../facts.js";
import { isSql, sqlOps } from "./sql.js";
import { emptyExtract, type ClassInfo, type FileCtx, type FileExtract, type FnInfo, type NgComponent } from "./types.js";
import { expressValidatorRules, schemaRules } from "./validation.js";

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
/** Identifiers that are usually a knex instance: `knex('orders')`, `db('orders').insert(…)`. */
const KNEX_ID = /^(knex|db|trx|database|qb|pg)$/;
const KNEX_WRITE = /\.(insert|update|del|delete|increment|decrement|upsert|merge|truncate|onConflict)\s*\(/;
const KNEX_COLUMN = /^(increments|bigIncrements|string|text|integer|bigInteger|bigint|tinyint|smallint|mediumint|boolean|date|datetime|dateTime|timestamp|time|decimal|float|double|json|jsonb|uuid|enu|enum|binary|specificType)$/;
/** Database client packages -> the database they talk to. */
const DB_CLIENTS: Record<string, string> = {
  pg: "PostgreSQL",
  postgres: "PostgreSQL",
  "pg-promise": "PostgreSQL",
  "@neondatabase/serverless": "PostgreSQL",
  mysql: "MySQL",
  mysql2: "MySQL",
  "mysql2/promise": "MySQL",
  sqlite3: "SQLite",
  "better-sqlite3": "SQLite",
  mssql: "SQL Server",
  tedious: "SQL Server",
  oracledb: "Oracle",
  mongoose: "MongoDB",
  mongodb: "MongoDB",
  redis: "Redis",
  ioredis: "Redis",
  knex: "SQL",
  sequelize: "SQL",
};
const DIALECTS: Record<string, string> = { pg: "PostgreSQL", postgres: "PostgreSQL", postgresql: "PostgreSQL", mysql: "MySQL", mysql2: "MySQL", mariadb: "MariaDB", sqlite: "SQLite", sqlite3: "SQLite", "better-sqlite3": "SQLite", mssql: "SQL Server", oracledb: "Oracle", oracle: "Oracle" };
/** Code that opens a connection (not just a model file that imports the library). */
const CONNECT = /\bnew\s+(?:\w+\.)?(Pool|Client|Sequelize|MongoClient|Redis|Database)\s*\(|\b(createPool|createConnection|createClient|createConnectionPool|connect)\s*\(|\b(knex|postgres|pgp|neon)\s*\(\s*[{\w'"`]/;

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
  const compStack: { name: string; node: Node; renders: Set<string>; ui: { tags: Set<string>; headings: string[]; roles: Set<string> } }[] = [];
  const currentComponent = () => compStack[compStack.length - 1];
  const fnStack: { node: Node; info: FnInfo }[] = [];
  const classStack: { node: Node; info: ClassInfo; consts: Map<string, string>; ng?: NgComponent }[] = [];
  const currentClass = () => classStack[classStack.length - 1];
  const mongooseSchemas = new Map<string, Node>(); // var name -> object node
  let firstSchema: Node | undefined;
  const fileConsts = topLevelConsts(ctx.root);
  // `const qb = getRepository(Order).createQueryBuilder("o")` inside a function: later `qb.getMany()` means that chain
  const builderVars = new Map<string, string>(); // `${fn qual}::${name}` -> initializer text
  const builderVar = (n: Node) => {
    const fnTop = fnStack[fnStack.length - 1];
    const name = n.childForFieldName("name");
    const value = n.childForFieldName("value");
    if (!fnTop || name?.type !== "identifier" || !value) return;
    const text = value.text.replace(/^await\s+/, "").replace(/\s+/g, "");
    if (/\b(createQueryBuilder|getRepository|getCustomRepository)\(/.test(text)) builderVars.set(`${fnTop.info.qual}::${name.text}`, text);
  };
  // stylesheets imported by the file (React: import "./x.css", import s from "./x.module.scss")
  // one line per import (braces may span lines): a pattern that crosses lines takes time growing with the square of the file
  const styleImports = [...ctx.source.matchAll(/^[ \t]*import[ \t]+(?:[\w$*, \t]*(?:\{[^}'"]*\})?[\w$*, \t]*[ \t]from[ \t]+)?['"](\.{1,2}\/[^'"\n]+\.(?:css|scss|sass|less|styl))['"]/gm)].map((m) => path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]!)));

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
          schemaConst(n);
          builderVar(n);
          break;
        case "string":
          sqlLiteral(n);
          return false;
        case "template_string":
          sqlLiteral(n);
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
          maybeComponentStart(n);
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
          ...uiOf(top.ui),
          // Next.js _app/_document/_error wrap every page; they are not pages themselves
          isPage: !FRAMEWORK_SHELL.test(file) && (PAGE_FILE.test(file) || /(Page|Screen|View)$/.test(top.name)),
          loc: loc(file, n),
          framework: "react",
          ...(styleImports.length ? { styles: styleImports } : {}),
        });
      }
      if (fnStack.length && sameNode(fnStack[fnStack.length - 1]!.node, n)) fnStack.pop();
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
    const fields = schemaNode ? mongooseFields(schemaNode) : [];
    out.facts.push({ kind: "entity", name: modelName, fields, framework: "mongoose", loc: loc(file, call) });
  }

  datastore();
  return out;

  // ---------- helpers (closures over out/ctx) ----------

  /** Every named function, method or object-literal method becomes a call-graph node. */
  function maybeFnStart(n: Node, name: string | undefined, value: Node | null | undefined, asMethodOf?: string) {
    if (!name || !value) return;
    let fn: Node | null = value;
    // React.memo(() => …), useCallback(() => …, [])
    if (fn.type === "call_expression") fn = fn.childForFieldName("arguments")?.namedChildren.find((a) => FN_TYPES.has(a.type)) ?? null;
    const isMethod = n.type === "method_definition";
    if (!isMethod && (!fn || !FN_TYPES.has(fn.type))) return;
    const cls = currentClass();
    const inClassBody = cls && (n.type === "method_definition" || n.type === "public_field_definition" || n.type === "field_definition") && sameNode(n.parent?.parent, cls.node);
    let qual: string;
    if (asMethodOf) qual = `${asMethodOf}.${name}`;
    else if (inClassBody) qual = `${cls.info.name}.${name}`;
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
      cls: asMethodOf ?? (inClassBody ? cls.info.name : (fnStack[fnStack.length - 1]?.info.cls ?? undefined)),
      loc: loc(file, n),
      calls: [],
      reactions: [],
      params: paramNames(isMethod ? n : fn!),
      http: [],
      sql: [],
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
      // … or `private client = new LiveImports(request)`
      const injected =
        value?.type === "call_expression" && value.childForFieldName("function")?.text === "inject"
          ? value.childForFieldName("arguments")?.namedChildren[0]?.text
          : value?.type === "new_expression" && value.childForFieldName("constructor")?.type === "identifier"
            ? value.childForFieldName("constructor")!.text
            : undefined;
      if (ftype || injected) info.fields[fname] = (ftype ?? injected)!;
      const s = value ? constString(value, fileConsts, consts) : undefined;
      if (s !== undefined) consts.set(fname, s);
      const fieldDecos = decoratorsOf(m).map((d) => d.name);
      const vtext = value?.text ?? "";
      if (fieldDecos.includes("Input") || /^input(\.required)?\s*[<(]/.test(vtext) || /^model\s*[<(]/.test(vtext)) inputs.push(fname);
      if (fieldDecos.includes("Output") || /^output\s*[<(]/.test(vtext) || /^new EventEmitter\b/.test(vtext)) outputs.push(fname);
    }
    out.classes.push(info);
    // NestJS DTO: class-validator decorators on its fields
    const dto = body ? classValidatorRules(body) : [];
    if (dto.length) out.schemas.set(name, dto);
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
        styles: [
          ...[objectPropNode(comp.obj, "styleUrl"), ...(objectPropNode(comp.obj, "styleUrls")?.namedChildren ?? [])].map((x) => strLit(x)).filter((x): x is string => !!x),
          ...(objectPropNode(comp.obj, "styles") ? ["inline"] : []),
        ],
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
    // class Login extends React.Component { render() { return <form/> } }
    if ((n.type === "class_declaration" || n.type === "class") && /\b(React\.)?(Pure)?Component\b/.test(n.namedChildren.find((c) => c.type === "class_heritage")?.text ?? "")) fnNode = n;
    if (!fnNode) return;
    if (!name) name = defaultExportName(n);
    if (!name || !isCapitalized(name)) return;
    if (!containsJsx(fnNode)) return;
    compStack.push({ name, node: n, renders: new Set(), ui: { tags: new Set(), headings: [], roles: new Set() } });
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
    if (top) noteUi(n, tag, top.ui);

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
    const attrs = jsxAttrs(n);
    // a child component's props are its API, except a click or submit handed to it (<Button onClick={save}>Save</Button>,
    // <Row onClick>): what the person clicks is that component
    const custom = isCapitalized(tag);
    // <Link href="/documents">Documents</Link>, <a href>: navigation with no handler
    if ((tag === "a" || LINK_TAGS.has(tag)) && !attrs.has("onClick")) {
      const href = attrs.get("href") ?? attrs.get("to");
      const link = (target: string | undefined, label: string | undefined) => {
        if (target?.startsWith("/") && label)
          out.facts.push({ kind: "interaction", component, element: { tag, label }, event: "click", start: [], framework: "react", loc: loc(file, n), reactions: [{ kind: "navigate", text: target, branch: "success" }], ...placeOf(n, currentComponent()?.node) });
      };
      const lit = href ? (strLit(href) ?? strLit(href.namedChildren[0])) : undefined;
      const target = lit?.includes("${") ? undefined : lit;
      // <Link to={`/orders/${o.id}`}>{o.id}</Link>: a row that opens its detail; the text is data, so the label
      // says where it leads instead
      const routed = target === undefined && href ? templateRoute(href) : undefined;
      if (target !== undefined) link(target, deepText(n) || undefined);
      else if (routed) link(routed, deepText(n) || `link to ${routed}`);
      // navigation.map((item) => <Link href={item.href}>{item.name}</Link>) over a const array in this file
      else if (href) for (const entry of mappedEntries(n, href)) link(entry.href, entry.label);
      return;
    }
    for (const [k, v] of attrs) {
      const m = k.match(/^on([A-Z]\w*)$/);
      if (!m) continue;
      const event = m[1]!.toLowerCase();
      if (!ACTION_EVENTS.has(event)) continue;
      if (custom && event !== "click" && event !== "submit") continue;
      const expr = v.type === "jsx_expression" ? v.namedChildren[0] : v;
      if (!expr) continue;
      // onSubmit={this.submitForm(email, password)}: a handler factory; the factory is what runs
      const target = expr.type === "call_expression" ? expr.childForFieldName("function") : expr;
      const start = FN_TYPES.has(expr.type)
        ? callRefsIn(expr)
        : target?.type === "identifier"
          ? [{ method: target.text, line: target.startPosition.row + 1 }]
          : target?.type === "member_expression"
            ? [memberRef(target)]
            : [];
      const strAttr = (name: string) => {
        const a = attrs.get(name);
        return a ? (strLit(a) ?? strLit(a.namedChildren[0])) : undefined;
      };
      const label = jsxText(n) || strAttr("aria-label") || strAttr("title") || strAttr("placeholder") || strAttr("name") || strAttr("value") || (tag === "form" ? submitText(n) : "") || undefined;
      // onClick={() => { bad ? toast.error("Please enter a valid email address.") : setOpen(true) }}: what an inline
      // handler shows is this action's, not the whole component's
      const inline = FN_TYPES.has(expr.type)
        ? expr.descendantsOfType("call_expression").flatMap((c) => {
            const fn = c.childForFieldName("function");
            const r = fn ? reactionOf(c, fn) : undefined;
            const o = fn ? opensDialog(n, c, fn) : undefined;
            return [r, o].filter((x): x is Reaction => !!x);
          })
        : [];
      out.facts.push({
        kind: "interaction",
        component,
        element: { tag, ...(label ? { label } : {}) },
        event,
        handler: expr.type === "identifier" || expr.type === "member_expression" ? expr.text : compact(expr.text),
        start: start.filter((r): r is CallRef => !!r),
        framework: "react",
        loc: loc(file, n),
        ...(inline.length ? { reactions: inline } : {}),
        ...placeOf(n, currentComponent()?.node),
      });
    }
    // <label>Email</label><input {...register("email")} />: a field a person fills, with no handler of its own
    // (react-hook-form, uncontrolled inputs). A test finds it by its label.
    if (FIELD_TAGS.has(tag)) {
      const type = attrs.get("type");
      if (type && /^(hidden|submit|button|reset|image)$/.test(strLit(type) ?? "")) return;
      const str = (name: string) => {
        const a = attrs.get(name);
        return a ? (strLit(a) ?? strLit(a.namedChildren[0])) : undefined;
      };
      const label = fieldLabel(n) || str("aria-label") || str("placeholder") || (tag === "select" ? choiceLabel(n) : "") || undefined;
      const spread = n.namedChildren.find((c) => c.type === "jsx_expression" && /^\{\s*\.\.\./.test(c.text));
      const registered = spread?.text.match(/\bregister\(\s*(['"`])([^'"`]+)\1/)?.[2];
      // a template name (`signers.${index}.email`) is not a control a test can name
      const control = (registered && !registered.includes("${") ? registered : undefined) ?? str("name");
      if (!label && !control) return;
      const field = control ?? label ?? registered!;
      const validations = registerRules(spread, field, fieldErrorText(n), str("type"));
      out.facts.push({
        kind: "interaction",
        component,
        element: { tag, ...(label ? { label } : {}), ...(control ? { control } : {}) },
        event: "input",
        start: [],
        framework: "react",
        loc: loc(file, n),
        ...(validations.length ? { validations } : {}),
        ...placeOf(n, currentComponent()?.node),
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
    let fn = n.childForFieldName("function");
    // the TypeScript grammar reads `await this.api.get<T>(url)` as a call whose function is `await this.api.get`
    if (fn?.type === "await_expression") fn = fn.namedChildren[0] ?? fn;
    const args = n.childForFieldName("arguments")?.namedChildren ?? [];
    if (!fn) return;
    recordCall(n, fn);
    sqlConstArg(n, fn, args);
    knexChain(n, fn, args);
    if (sequelizeModel(n, fn, args) || knexCreateTable(fn, args)) return;

    // fetch(url, { method })
    if (fn.type === "identifier" && fn.text === "fetch") {
      const url = urlOf(args[0]);
      if (url && looksLikeApiPath(url)) {
        const m = args[1]?.type === "object" ? objectProp(args[1], "method") : undefined;
        // fetch(url, { ...init }) / fetch(url, init) in a helper: the caller's { method } decides
        const params = fnStack[fnStack.length - 1]?.info.params ?? [];
        const opts = args[1];
        const fromCaller = !m && !!opts && (opts.type === "identifier" ? params.includes(opts.text) : opts.type === "object" && opts.namedChildren.some((c) => c.type === "spread_element" && params.includes(c.namedChildren[0]?.text ?? "")));
        apiCall((m ?? "GET").toUpperCase(), url, n, fromCaller);
      }
      return;
    }
    // an injected HTTP function: `(request: Request, id) => request(`/api/x/${id}`, post())`
    if (fn.type === "identifier" && CLIENT_OBJ.test(fn.text) && fnStack[fnStack.length - 1]?.info.params.includes(fn.text)) {
      const params = fnStack[fnStack.length - 1]!.info.params;
      // all(request, path) => request(path): the path is the caller's, so this function is a helper too
      const url = urlOf(args[0]) ?? (args[0]?.type === "identifier" && params.includes(args[0].text) ? "${" + args[0].text + "}" : undefined);
      if (url && looksLikeApiPath(url)) apiCall((methodOfOptions(args[1]) ?? "GET").toUpperCase(), url, n, !methodOfOptions(args[1]));
      return;
    }
    // registerImportCommit(router, …): routes added to a router passed in belong to that router's mount
    if (fn.type === "identifier" && out.imports.has(fn.text) && args.some((a) => a.type === "identifier" && /router/i.test(a.text))) out.mounts.push({ prefix: "", ident: fn.text });
    // the same, held in a field: `constructor(request: Request) { this.request = request }` … `this.request('/api/x')`
    if (fn.type === "member_expression" && fn.childForFieldName("object")?.type === "this") {
      const field = fn.childForFieldName("property")?.text ?? "";
      if (CLIENT_OBJ.test(field) && currentClass()?.info.fields[field] !== undefined) {
        const url = urlOf(args[0]);
        if (url && looksLikeApiPath(url)) apiCall((methodOfOptions(args[1]) ?? "GET").toUpperCase(), url, n);
        return;
      }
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
      // the router: `ordersRouter`, or a factory that builds it, `orders(env, db)` (not middleware like `express.json()`)
      const target = [...args]
        .reverse()
        .map((a, i) => (i < args.length - 1 ? (a.type === "identifier" ? a : a.type === "call_expression" && a.childForFieldName("function")?.type === "identifier" ? a.childForFieldName("function") : undefined) : undefined))
        .find((a): a is Node => !!a);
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
      const mids = args.slice(1, -1);
      const validation = [...expressValidatorRules(mids.map((m) => m.text).join("\n")), ...mids.flatMap((m) => inlineSchemas(m))];
      const schemaRefs = [...new Set(mids.flatMap((m) => (m.type === "identifier" ? [m.text] : m.descendantsOfType("identifier").map((i) => i.text))))];
      // in the handler: `Body.safeParse(req.body)`, `Query.parse(req.query)`; the argument says where the field is
      const schemaIn: Record<string, string> = {};
      if (last && FN_TYPES.has(last.type))
        for (const c of last.descendantsOfType("call_expression")) {
          const f = c.childForFieldName("function");
          if (f?.type !== "member_expression" || !/^(safeParse|parse|safeParseAsync|parseAsync|validate|validateSync|validateAsync)$/.test(f.childForFieldName("property")?.text ?? "")) continue;
          const schema = f.childForFieldName("object");
          const where = c.childForFieldName("arguments")?.namedChildren[0]?.text.match(/\breq(?:uest)?\.(body|query|params)\b/)?.[1];
          if (schema?.type === "identifier" && where) schemaIn[schema.text] = where;
        }
      schemaRefs.push(...Object.keys(schemaIn).filter((k) => !schemaRefs.includes(k)));
      out.rawEndpoints.push({
        method: prop.toUpperCase(),
        path: url,
        handler: last && !FN_TYPES.has(last.type) ? last.text : undefined,
        framework: "express",
        obj: objName,
        loc: loc(file, n),
        start: last ? (FN_TYPES.has(last.type) ? inlineHandler(last, `${prop.toUpperCase()} ${url}`) : handlerStart(last)) : [],
        ...(validation.length ? { validation } : {}),
        ...(schemaRefs.length ? { schemaRefs } : {}),
        ...(Object.keys(schemaIn).length ? { schemaIn } : {}),
      });
      return;
    }
    if (CLIENT_OBJ.test(objName) && looksLikeApiPath(url)) apiCall(prop.toUpperCase(), url, n);
  }

  /** `{ method: "POST" }`, or a small helper in the file that builds it: `post()` -> `({ method: 'POST', body })`. */
  function methodOfOptions(a: Node | undefined): string | undefined {
    if (!a) return undefined;
    if (a.type === "object") return objectProp(a, "method");
    const name = a.type === "call_expression" ? a.childForFieldName("function")?.text : undefined;
    if (!name || !/^[A-Za-z_$][\w$]*$/.test(name)) return undefined;
    const decl = ctx.root.descendantsOfType(["variable_declarator", "function_declaration"]).find((d) => d.childForFieldName("name")?.text === name);
    return decl?.text.match(/\bmethod\s*:\s*['"`](\w+)['"`]/)?.[1];
  }

  function apiCall(method: string, url: string, n: Node, methodFromCaller = false) {
    // `${path(batch)}/layout` with `const path = (batch) => `/api/v1/imports/${…}``: use the helper's path
    const lead = url.match(/^\$\{([A-Za-z_$][\w$]*)\([^}]*\)\}/);
    if (lead) {
      const decl = ctx.root.descendantsOfType("variable_declarator").find((d) => d.childForFieldName("name")?.text === lead[1]);
      const body = decl?.childForFieldName("value")?.childForFieldName("body");
      const base = body && (body.type === "template_string" || body.type === "string") ? urlOf(body) : undefined;
      if (base?.startsWith("/")) url = base + url.slice(lead[0].length);
    }
    // a helper whose path is its parameter: `${API_ROOT}${url}`, `${environment.api}${path}`, url
    const top = fnStack[fnStack.length - 1]?.info;
    const param = top?.params.find((p) => p && pathFromParam(url, p));
    if (top && param) {
      top.http.push({ method, template: url, param, index: top.params.indexOf(param), ...(methodFromCaller ? { methodFromCaller } : {}) });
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
      const first = n.childForFieldName("arguments")?.namedChildren[0];
      if (first?.type === "identifier" && /^[A-Z]/.test(first.text)) ref.arg0 = first.text;
      // request("/api/x", { method: "POST" }): the method a path-taking helper sends
      const argNodes = n.childForFieldName("arguments")?.namedChildren ?? [];
      for (const a of argNodes) {
        const hm = a.type === "object" ? objectProp(a, "method") : undefined;
        if (hm) ref.httpMethod = hm.toUpperCase();
        // { method, body } / { method: m }: the method is a variable, often the caller's own parameter
        const mv = a.type === "object" ? a.namedChildren.find((c) => (c.type === "shorthand_property_identifier" && c.text === "method") || (c.type === "pair" && c.childForFieldName("key")?.text === "method" && c.childForFieldName("value")?.type === "identifier")) : undefined;
        if (mv) ref.methodIdent = mv.type === "pair" ? mv.childForFieldName("value")!.text : "method";
      }
      // identifiers passed along: write(path) -> request(path) makes `write` a path-taking helper too
      const idents = argNodes.slice(0, 4).map((a) => (a.type === "identifier" ? a.text : null));
      if (idents.some((a) => a !== null)) ref.argIdents = idents;
      const head = ref.recv?.match(/^[A-Za-z_$][\w$]*(?=$|\.)/)?.[0];
      const built = head && builderVars.get(`${fnStack[fnStack.length - 1]!.info.qual}::${head}`);
      if (built) ref.recv = built + ref.recv!.slice(head.length);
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
    if (exp) {
      maybeFnStart(n, exp[1], right);
      schemaValue(exp[1]!, right);
    }
    // constructor() { this.submitForm = (e) => {…} }: a method of the class (React class components)
    const own = lt.match(/^this\.(\w+)$/)?.[1];
    const cls = currentClass();
    if (own && cls && FN_TYPES.has(right.type)) maybeFnStart(n, own, right, cls.info.name);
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

  /** An inline route handler `(req, res) => {…}` becomes a call-graph function of its own, so its SQL and calls are followed. */
  function inlineHandler(h: Node, qual: string): CallRef[] {
    const info: FnInfo = { qual, cls: undefined, loc: loc(file, h), calls: [], reactions: [], params: paramNames(h), http: [], sql: [] };
    out.fns.push(info);
    fnStack.push({ node: h, info });
    return [{ method: qual, line: h.startPosition.row + 1 }];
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
        const { dtoRefs, rules } = nestParams(m);
        out.facts.push({
          kind: "endpoint",
          method,
          path: "/" + [prefix, d.arg ?? ""].filter(Boolean).join("/"),
          handler: `${clsName}.${mName}`,
          framework: "nestjs",
          loc: loc(file, m),
          start: [{ recv: "this", method: mName, line: m.startPosition.row + 1 }],
          startClass: clsName,
          ...(dtoRefs.length ? { dtoRefs } : {}),
          ...(rules.length ? { validation: rules } : {}),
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

  /** A SQL string written in a function: `pool.query("SELECT …")`, `const q = \`INSERT …\``, sql\`…\`. */
  function sqlLiteral(n: Node) {
    if (!fnStack.length) return;
    const text = n.type === "string" ? strLit(n) : n.text.slice(1, -1);
    if (!text || !isSql(text)) return;
    const call = n.parent?.type === "arguments" ? n.parent.parent : n.parent?.type === "call_expression" ? n.parent : undefined;
    addSql(text, call?.childForFieldName("function")?.text, n.startPosition.row + 1);
  }

  /** `pool.query(INSERT_ORDER, values)` with the SQL in a module constant. */
  function sqlConstArg(n: Node, fn: Node, args: Node[]) {
    if (!fnStack.length) return;
    for (const a of args.slice(0, 2)) {
      if (a.type !== "identifier" && a.type !== "member_expression") continue;
      const text = fileConsts.get(a.text);
      if (text && isSql(text)) addSql(text, fn.text, n.startPosition.row + 1);
    }
  }

  function addSql(text: string, callee: string | undefined, line: number) {
    const via = compact(callee ?? "") || undefined;
    for (const op of sqlOps(text)) {
      const verb = op.op === "write" ? (text.match(/\b(INSERT|UPDATE|DELETE|MERGE|UPSERT|REPLACE)\b/i)?.[1]?.toUpperCase() ?? "WRITE") : "SELECT";
      const entry = { ...op, line, via: via ? `${via} (SQL ${verb})` : `SQL ${verb}` };
      for (const f of fnStack) f.info.sql.push(entry);
    }
  }

  /** knex query builder: `knex('orders').insert({…})`, `db('orders').where(…)`, `knex.select('a').from('orders')`. */
  function knexChain(n: Node, fn: Node, args: Node[]) {
    if (!fnStack.length) return;
    const table = strLit(args[0]);
    if (!table || !/^[A-Za-z_][\w.]*(\s+as\s+\w+)?$/i.test(table)) return;
    let root: Node | null = fn;
    if (fn.type === "identifier") {
      if (!KNEX_ID.test(fn.text)) return;
    } else if (fn.type === "member_expression" && /^(from|into|table)$/.test(fn.childForFieldName("property")?.text ?? "")) {
      while (root && (root.type === "member_expression" || root.type === "call_expression")) root = root.type === "member_expression" ? root.childForFieldName("object") : root.childForFieldName("function");
      if (root?.type !== "identifier" || !KNEX_ID.test(root.text)) return;
      if (fn.text.includes(".schema.")) return;
    } else return;
    // the whole chain this call is part of
    let outer: Node = n;
    for (;;) {
      const p: Node | null = outer.parent;
      if (p?.type === "member_expression" && sameNode(p.childForFieldName("object"), outer) && p.parent?.type === "call_expression") outer = p.parent;
      else break;
    }
    const write = outer.text.match(KNEX_WRITE)?.[1];
    const columns = new Set<string>();
    for (const c of [outer, ...outer.descendantsOfType("call_expression")]) {
      const f = c.childForFieldName("function");
      const m = f?.type === "member_expression" ? f.childForFieldName("property")?.text : undefined;
      const a0 = c.childForFieldName("arguments")?.namedChildren[0];
      if (write && m && KNEX_WRITE.test(`.${m}(`) && a0?.type === "object") for (const k of objectKeys(a0)) columns.add(k.name);
      if (!write && m === "select") for (const a of c.childForFieldName("arguments")?.namedChildren ?? []) {
        const s = strLit(a);
        if (s && /^[\w.]+$/.test(s)) columns.add(s.split(".").pop()!);
      }
    }
    const entry = { table: table.split(/\s+/)[0]!.split(".").pop()!, op: (write ? "write" : "read") as "read" | "write", columns: [...columns], line: n.startPosition.row + 1, via: `knex ${write ?? "select"}` };
    for (const f of fnStack) f.info.sql.push(entry);
  }

  /** `sequelize.define('Order', {…}, { tableName })` and `Order.init({…}, { sequelize, tableName })`. */
  function sequelizeModel(n: Node, fn: Node, args: Node[]): boolean {
    if (fn.type !== "member_expression") return false;
    const prop = fn.childForFieldName("property")?.text;
    let name: string | undefined;
    let attrs: Node | undefined;
    let opts: Node | undefined;
    if (prop === "define" && strLit(args[0]) && args[1]?.type === "object") [name, attrs, opts] = [strLit(args[0]), args[1], args[2]];
    else if (prop === "init" && args[0]?.type === "object" && args[1]?.type === "object" && /\bsequelize\b/.test(args[1].text)) [name, attrs, opts] = [fn.childForFieldName("object")?.text, args[0], args[1]];
    if (!name || !attrs) return false;
    const fields: Column[] = [];
    for (const p of attrs.namedChildren) {
      if (p.type !== "pair") continue;
      const k = p.childForFieldName("key")?.text.replace(/['"]/g, "");
      const v = p.childForFieldName("value");
      if (!k || !v) continue;
      const c: Column = { name: k };
      const typeText = v.type === "object" ? (objectPropRaw(v, "type") ?? "") : v.text;
      const t = typeText.match(/(?:DataTypes|Sequelize)\.(\w+(?:\([^)]*\))?)/)?.[1];
      if (t) c.type = t;
      if (v.type === "object") {
        if (/allowNull\s*:\s*false/.test(v.text)) c.required = true;
        if (/primaryKey\s*:\s*true/.test(v.text)) [c.key, c.required] = ["primary", true];
        else if (/unique\s*:\s*(true|['"])/.test(v.text)) c.key = "unique";
        const def = objectPropRaw(v, "defaultValue");
        if (def) c.default = def;
        const ref = v.text.match(/references\s*:\s*\{[^}]*model\s*:\s*['"]?(\w+)['"]?[^}]*?(?:key\s*:\s*['"](\w+)['"])?[^}]*\}/);
        if (ref) c.references = `${ref[1]}${ref[2] ? `.${ref[2]}` : ""}`;
        const vals = v.text.match(/isIn\s*:\s*\[\s*\[([^\]]*)\]/)?.[1];
        if (vals) c.check = `in (${vals.replace(/\s+/g, " ").trim()})`;
      }
      fields.push(c);
    }
    const table = opts?.type === "object" ? objectProp(opts, "tableName") : undefined;
    out.facts.push({ kind: "entity", name, fields, framework: "sequelize", loc: loc(file, n), ...(table ? { table } : {}) });
    return true;
  }

  /** knex migration: `knex.schema.createTable('orders', (t) => { t.string('email').notNullable(); … })`. */
  function knexCreateTable(fn: Node, args: Node[]): boolean {
    if (fn.type !== "member_expression" || !/^createTable(IfNotExists)?$/.test(fn.childForFieldName("property")?.text ?? "")) return false;
    const table = strLit(args[0]);
    const body = args[1];
    if (!table || !body || !FN_TYPES.has(body.type)) return false;
    const fields: Column[] = [];
    for (const stmt of body.text.split(/;|\n(?=\s*\w+\.\w+\()/)) {
      const m = stmt.match(/\b\w+\.(\w+)\(\s*['"`](\w+)['"`]([^)]*)\)([\s\S]*)/);
      if (!m || !KNEX_COLUMN.test(m[1]!)) continue;
      const rest = m[4]!;
      const c: Column = { name: m[2]!, type: m[1]!.replace(/^(big)?[iI]ncrements$/, "increments") + (m[3]!.trim().replace(/^,\s*/, "") ? `(${m[3]!.trim().replace(/^,\s*/, "")})` : "") };
      if (/increments/i.test(m[1]!) || /\.primary\(\s*\)/.test(rest)) [c.key, c.required] = ["primary", true];
      else if (/\.unique\(/.test(rest)) c.key = "unique";
      if (/\.notNullable\(/.test(rest)) c.required = true;
      const def = rest.match(/\.defaultTo\(\s*([^)]*?)\s*\)/)?.[1];
      if (def) c.default = def;
      const ref = rest.match(/\.references\(\s*['"`]([\w.]+)['"`]\s*\)(?:\s*\.inTable\(\s*['"`](\w+)['"`]\s*\))?/);
      if (ref) c.references = ref[2] ? `${ref[2]}.${ref[1]}` : ref[1]!;
      fields.push(c);
    }
    out.facts.push({ kind: "entity", name: table, table, fields, framework: "knex", loc: loc(file, fn.parent ?? fn) });
    return true;
  }

  /** `const orderSchema = Joi.object({…})` / `z.object({…})` / `yup.object({…})`, and arrays of express-validator chains. */
  function schemaConst(n: Node) {
    const v = n.childForFieldName("value");
    if (v && n.childForFieldName("name")?.type === "identifier") schemaValue(n.childForFieldName("name")!.text, v);
  }

  function schemaValue(name: string, v: Node) {
    // cheap shape test first: this runs for every variable in the file
    const root = rootIdent(v.type === "array" ? v.namedChildren[0] : v);
    if (!root || !SCHEMA_ROOTS.test(root)) return;
    let rules = inlineSchemas(v);
    if (!rules.length && (v.type === "array" || v.type === "call_expression")) rules = expressValidatorRules(v.text);
    if (rules.length) out.schemas.set(name, rules);
  }

  /** Joi / Zod / Yup object schemas written in an expression. */
  function inlineSchemas(n: Node): ServerRule[] {
    const rules: ServerRule[] = [];
    const calls = n.type === "call_expression" ? [n, ...n.descendantsOfType("call_expression")] : n.descendantsOfType("call_expression");
    for (const c of calls) {
      const f = c.childForFieldName("function")?.text ?? "";
      const m = f.match(/^(Joi|joi|z|zod|yup|Yup)?\.?(object|strictObject)$/);
      if (!m) continue;
      const lib = m[1] ? (/^j/i.test(m[1]) ? "joi" : /^z/.test(m[1]) ? "zod" : "yup") : libOf(out.imports.get(f));
      const obj = c.childForFieldName("arguments")?.namedChildren[0];
      if (!lib || obj?.type !== "object") continue;
      const pairs: [string, string][] = [];
      for (const p of obj.namedChildren) {
        if (p.type !== "pair") continue;
        const k = p.childForFieldName("key")?.text.replace(/['"]/g, "");
        const val = p.childForFieldName("value")?.text;
        if (k && val) pairs.push([k, val]);
      }
      rules.push(...schemaRules(lib, pairs));
      break; // nested objects are fields of the outer one
    }
    return rules;
  }

  /** The database this file connects to, and the environment variables (names only) it reads for that. */
  function datastore() {
    const src = ctx.source;
    if (!CONNECT.test(src)) return;
    const libs = [...new Set(out.imports.values())].filter((s) => DB_CLIENTS[s]);
    if (!libs.length) return;
    const lib = libs.find((l) => DB_CLIENTS[l] !== "SQL") ?? libs[0]!;
    let name = DB_CLIENTS[lib]!;
    if (name === "SQL") {
      const d = src.match(/\b(?:client|dialect)\s*:\s*['"`]([\w-]+)['"`]/)?.[1] ?? src.match(/['"`](postgres(?:ql)?|mysql|mariadb|sqlite|mssql):\/\//)?.[1];
      name = (d && DIALECTS[d]) ?? "SQL database";
    }
    const env = [...new Set([...src.matchAll(/process\.env(?:\.([A-Z_][A-Z0-9_]*)|\[\s*['"`]([A-Z_][A-Z0-9_]*)['"`]\s*\])/g)].map((m) => m[1] ?? m[2]!))].sort();
    out.facts.push({ kind: "datastore", name, client: lib, env, loc: loc(file, ctx.root) });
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

/** Where a schema or validator chain starts: `Joi.object(…)`, `z.object(…).strict()`, `body('x').isEmail()`. */
const SCHEMA_ROOTS = /^(Joi|joi|z|zod|yup|Yup|object|strictObject|body|check|param|query|header|cookie|checkSchema)$/;

/** The identifier a call / member chain starts from. */
function rootIdent(n: Node | null | undefined): string | undefined {
  let cur = n;
  for (let i = 0; cur && i < 50; i++) {
    if (cur.type === "identifier") return cur.text;
    if (cur.type === "call_expression") cur = cur.childForFieldName("function");
    else if (cur.type === "member_expression") cur = cur.childForFieldName("object");
    else return undefined;
  }
  return undefined;
}

function libOf(spec: string | undefined): "joi" | "zod" | "yup" | undefined {
  return spec === "joi" || spec === "zod" || spec === "yup" ? spec : spec === "@hapi/joi" ? "joi" : undefined;
}

/** web-tree-sitter hands out a new object for every `.parent` / child access: compare positions, not identity. */
function sameNode(a: Node | null | undefined, b: Node | null | undefined): boolean {
  return !!a && !!b && a.startIndex === b.startIndex && a.endIndex === b.endIndex && a.type === b.type;
}

/** class-validator decorator → rule(s). Arguments are read only when the code makes them literal. */
function cvRule(name: string, args: Node[]): { rule: string; value?: string }[] {
  const lit = (a?: Node) => (a ? (a.type === "number" ? a.text : a.type === "regex" ? a.childForFieldName("pattern")?.text : strLit(a)) : undefined);
  const list = (a?: Node) => (a?.type === "array" ? a.namedChildren.map((x) => strLit(x) ?? x.text).join(", ") : a?.text);
  switch (name) {
    case "IsNotEmpty":
    case "IsDefined":
      return [{ rule: "required" }];
    case "IsEmail":
      return [{ rule: "email" }];
    case "IsInt":
      return [{ rule: "integer" }];
    case "IsNumber":
    case "IsNumberString":
    case "IsDecimal":
      return [{ rule: "number" }];
    case "IsBoolean":
    case "IsBooleanString":
      return [{ rule: "boolean" }];
    case "IsUUID":
      return [{ rule: "uuid" }];
    case "IsUrl":
      return [{ rule: "url" }];
    case "IsDate":
    case "IsDateString":
    case "IsISO8601":
      return [{ rule: "date" }];
    case "IsArray":
      return [{ rule: "array" }];
    case "IsPositive":
      return [{ rule: "min", value: "1" }];
    case "Min":
    case "Max":
    case "MinLength":
    case "MaxLength": {
      const v = lit(args[0]);
      return v !== undefined ? [{ rule: name.charAt(0).toLowerCase() + name.slice(1), value: v }] : [];
    }
    case "Length": {
      const a = lit(args[0]);
      const b = lit(args[1]);
      return [...(a !== undefined ? [{ rule: "minLength", value: a }] : []), ...(b !== undefined ? [{ rule: "maxLength", value: b }] : [])];
    }
    case "Matches": {
      const v = lit(args[0]);
      return v !== undefined ? [{ rule: "pattern", value: v }] : [];
    }
    case "IsIn":
      return [{ rule: "in", value: list(args[0]) }];
    case "IsEnum":
      return [{ rule: "in", value: args[0]?.text }];
    default:
      return [];
  }
}

/** Fields of a NestJS DTO with their class-validator rules; a field is required unless @IsOptional(). */
function classValidatorRules(body: Node): ServerRule[] {
  const out: ServerRule[] = [];
  for (const m of body.namedChildren) {
    if (m.type !== "public_field_definition" && m.type !== "field_definition") continue;
    const field = (m.childForFieldName("name") ?? m.childForFieldName("property"))?.text;
    if (!field) continue;
    const decos = m.namedChildren.filter((c) => c.type === "decorator").map((d) => d.namedChildren[0]).filter((c): c is Node => c?.type === "call_expression");
    if (!decos.length) continue;
    const rules: ServerRule[] = [];
    let optional = false;
    let validated = false;
    for (const call of decos) {
      const name = call.childForFieldName("function")?.text ?? "";
      const args = call.childForFieldName("arguments")?.namedChildren ?? [];
      if (name === "IsOptional") optional = true;
      if (/^(Is|Min|Max|Length|Matches|Contains|Array)/.test(name)) validated = true;
      const opts = args.find((a) => a.type === "object" && objectPropNode(a, "message"));
      const message = opts ? objectProp(opts, "message") : undefined;
      for (const r of cvRule(name, args)) rules.push({ field, ...r, ...(message ? { message } : {}), source: "class-validator", status: "400" });
    }
    if (validated && !optional && !rules.some((r) => r.rule === "required")) rules.unshift({ field, rule: "required", source: "class-validator", status: "400" });
    out.push(...rules);
  }
  return out;
}

/** NestJS handler parameters: @Body() dto: CreateOrderDto, @Query() q: ListDto, @Param("id", ParseIntPipe) id. */
function nestParams(m: Node): { dtoRefs: { name: string; in: string; prefix?: string }[]; rules: ServerRule[] } {
  const dtoRefs: { name: string; in: string; prefix?: string }[] = [];
  const rules: ServerRule[] = [];
  for (const p of m.childForFieldName("parameters")?.namedChildren ?? []) {
    const deco = p.namedChildren.find((c) => c.type === "decorator")?.namedChildren[0];
    if (deco?.type !== "call_expression") continue;
    const name = deco.childForFieldName("function")?.text;
    const args = deco.childForFieldName("arguments")?.namedChildren ?? [];
    const type = p.childForFieldName("type")?.text.replace(/^:\s*/, "").replace(/\[\]$/, "").trim();
    const where = name === "Body" ? "body" : name === "Query" ? "query" : name === "Param" ? "params" : undefined;
    if (!where) continue;
    const key = strLit(args[0]);
    // @Body() dto: CreateUserDto, or @Body("user") dto: CreateUserDto for a body shaped { user: {…} }
    if (type && /^[A-Z]\w*$/.test(type) && !/^(String|Number|Boolean)$/.test(type) && where !== "params") dtoRefs.push({ name: type, in: where, ...(key ? { prefix: key } : {}) });
    else if (key) {
      const pipe = args.slice(1).map((a) => a.text).join(" ");
      if (/ParseIntPipe/.test(pipe)) rules.push({ field: key, rule: "integer", in: where, source: "nestjs pipe", status: "400" });
      else if (/ParseUUIDPipe/.test(pipe)) rules.push({ field: key, rule: "uuid", in: where, source: "nestjs pipe", status: "400" });
      else if (/ParseBoolPipe/.test(pipe)) rules.push({ field: key, rule: "boolean", in: where, source: "nestjs pipe", status: "400" });
    }
  }
  return { dtoRefs, rules };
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
/**
 * setOpen(true) where the same component renders <Dialog open={open} title="Ready to send">: the click opens that dialog.
 */
function opensDialog(el: Node, call: Node, fn: Node): Reaction | undefined {
  const setter = fn.type === "identifier" ? fn.text.match(/^set([A-Z]\w*)$/)?.[1] : undefined;
  if (!setter || call.childForFieldName("arguments")?.namedChildren[0]?.text !== "true") return undefined;
  const state = setter.charAt(0).toLowerCase() + setter.slice(1);
  let body: Node | null = el;
  while (body && !FN_TYPES.has(body.type)) body = body.parent;
  // the component's own function: the outermost one around the element
  for (let up: Node | null = body?.parent ?? null; up; up = up.parent) if (FN_TYPES.has(up.type)) body = up;
  if (!body) return undefined;
  for (const tag of [...body.descendantsOfType("jsx_self_closing_element"), ...body.descendantsOfType("jsx_opening_element")]) {
    const name = tag.childForFieldName("name")?.text ?? "";
    if (!isCapitalized(name)) continue;
    const attrs = jsxAttrs(tag);
    const shown = ["open", "isOpen", "show", "opened", "visible"].some((k) => attrs.get(k)?.namedChildren[0]?.text === state);
    if (!shown) continue;
    const title = attrs.get("title");
    return { kind: "open", text: (title ? (strLit(title) ?? strLit(title.namedChildren[0])) : undefined) ?? name, branch: "success" };
  }
  return undefined;
}

/**
 * react-hook-form rules: register("email", { required: "Email is required", pattern: { value: /…/, message: "…" } }).
 * A rule with no message of its own takes the text the form shows under the field when it has an error.
 */
function registerRules(spread: Node | undefined, field: string, errorText: string | undefined, type: string | undefined): FieldRule[] {
  const call = spread?.descendantsOfType("call_expression").find((c) => c.childForFieldName("function")?.text === "register");
  const opts = call?.childForFieldName("arguments")?.namedChildren[1];
  const out: FieldRule[] = [];
  if (opts?.type === "object") {
    for (const p of opts.namedChildren) {
      if (p.type !== "pair") continue;
      const rule = p.childForFieldName("key")?.text.replace(/['"]/g, "");
      const v = p.childForFieldName("value");
      if (!rule || !v || !/^(required|pattern|minLength|maxLength|min|max)$/.test(rule)) continue;
      if (v.text === "false") continue;
      const inner = v.type === "object" ? objectPropNode(v, "value") : v;
      const message = (v.type === "object" ? objectProp(v, "message") : strLit(v)) ?? errorText;
      const value = rule === "required" ? undefined : inner?.type === "regex" ? inner.childForFieldName("pattern")?.text : inner?.text;
      out.push({ field, rule, ...(value !== undefined ? { value } : {}), ...(message ? { message } : {}) });
    }
  }
  // <input type="email"> shows the form's error too when the browser does not stop it first
  if (!out.length && errorText && type === "email") out.push({ field, rule: "email", message: errorText });
  return out;
}

/** The text a form shows next to a field when it has an error: {errors.x ? <p>Invalid Email</p> : ""} near the field. */
function fieldErrorText(open: Node): string | undefined {
  // <input/> is its own element; <select>…</select> is the element around its opening tag
  let el: Node | null = open.type === "jsx_opening_element" && open.parent ? open.parent : open;
  for (let up = 0; up < 3 && el?.parent; up++) {
    el = el.parent;
    for (const x of el.namedChildren) {
      if (x.type !== "jsx_expression") continue;
      const cond = x.namedChildren[0];
      if (!cond || !/\berrors\b|\berror\b/.test(cond.type === "ternary_expression" ? (cond.childForFieldName("condition")?.text ?? "") : cond.type === "binary_expression" ? (cond.childForFieldName("left")?.text ?? "") : "")) continue;
      const shown = cond.type === "ternary_expression" ? cond.childForFieldName("consequence") : cond.childForFieldName("right");
      const text = shown?.descendantsOfType("jsx_text").map((t) => t.text).join(" ").replace(/\s+/g, " ").trim();
      if (text) return text;
    }
  }
  return undefined;
}

function callRefsIn(fn: Node): CallRef[] {
  const refs: CallRef[] = [];
  for (const c of fn.descendantsOfType("call_expression")) {
    let f = c.childForFieldName("function");
    if (f?.type === "await_expression") f = f.namedChildren[0] ?? f;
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

const FIELD_TAGS = new Set(["input", "select", "textarea"]);
/** Router link components (Next.js, react-router). */
const LINK_TAGS = new Set(["Link", "NavLink", "NextLink"]);

/** Plain tags that tell what a part of a screen is (a table, a form, a menu, a dialog...). */
const UI_TAGS = new Set(["table", "form", "nav", "header", "footer", "aside", "section", "main", "dialog", "details", "select", "ul", "ol", "canvas", "iframe", "textarea"]);
const UI_INPUTS = new Set(["file", "search", "checkbox", "radio", "date", "datetime-local", "range"]);
/** Library components whose `title` names the part they draw (<Card title="Recent documents">). */
const TITLED = /(Card|Panel|Section|Dialog|Modal|Drawer|Widget|Tile|Accordion)$/;

type UiNote = { tags: Set<string>; headings: string[]; roles: Set<string> };

/** What an element adds to its component's region: a telling tag, a heading, a role. */
function noteUi(n: Node, tag: string, ui: UiNote) {
  const attrs = jsxAttrs(n);
  const str = (name: string) => {
    const a = attrs.get(name);
    return a ? (strLit(a) ?? strLit(a.namedChildren[0])) : undefined;
  };
  if (UI_TAGS.has(tag)) ui.tags.add(tag);
  if (tag === "input") {
    const type = str("type");
    if (type && UI_INPUTS.has(type)) ui.tags.add(`input:${type}`);
  }
  if (/^h[1-3]$/.test(tag) && ui.headings.length < 4) {
    const t = deepText(n);
    if (t && t.length <= 80) ui.headings.push(t);
  }
  if (isCapitalized(tag) && TITLED.test(tag) && ui.headings.length < 4) {
    const t = str("title") ?? str("label") ?? str("header");
    if (t && t.length <= 80) ui.headings.push(t);
  }
  const role = str("role");
  if (role) ui.roles.add(role);
  const aria = str("aria-label");
  if (aria && (UI_TAGS.has(tag) || role) && ui.headings.length < 4) ui.headings.push(aria);
}

function uiOf(ui: UiNote): { ui?: { tags?: string[]; headings?: string[]; roles?: string[] } } {
  const out: { tags?: string[]; headings?: string[]; roles?: string[] } = {};
  if (ui.tags.size) out.tags = [...ui.tags].sort();
  if (ui.headings.length) out.headings = [...new Set(ui.headings)];
  if (ui.roles.size) out.roles = [...ui.roles].sort();
  return Object.keys(out).length ? { ui: out } : {};
}

/**
 * Where an element sits in its component: the conditions it is shown under (`{isAdmin && <button/>}`,
 * `a ? <x/> : <y/>`), outer first, and whether it is repeated for each item of a list (`.map(...)`).
 */
function placeOf(open: Node, stop: Node | undefined): { condition?: string; inList?: boolean } {
  let el: Node = open.type === "jsx_self_closing_element" ? open : (open.parent ?? open);
  const conds: string[] = [];
  let inList = false;
  const inside = (outer: Node | null | undefined, inner: Node) => !!outer && outer.startIndex <= inner.startIndex && inner.endIndex <= outer.endIndex;
  for (let p = el.parent; p && (!stop || p.id !== stop.id); el = p, p = p.parent) {
    if (p.type === "binary_expression" && p.childForFieldName("operator")?.text === "&&" && inside(p.childForFieldName("right"), el)) {
      const c = p.childForFieldName("left");
      if (c) conds.unshift(compactCond(c.text));
    } else if (p.type === "ternary_expression") {
      const c = p.childForFieldName("condition");
      if (c && inside(p.childForFieldName("consequence"), el)) conds.unshift(compactCond(c.text));
      else if (c && inside(p.childForFieldName("alternative"), el)) conds.unshift(`not (${compactCond(c.text)})`);
    } else if (p.type === "call_expression") {
      const fn = p.childForFieldName("function");
      if (fn?.type === "member_expression" && /^(map|flatMap)$/.test(fn.childForFieldName("property")?.text ?? "")) inList = true;
    }
    if (p.type === "program") break;
  }
  return { ...(conds.length ? { condition: conds.join(" and ") } : {}), ...(inList ? { inList } : {}) };
}

const compactCond = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 77)}...` : t;
};

/** `/orders/${o.id}` (a template string, alone or in {…}) as a route: /orders/:id. Undefined when it is not one. */
function templateRoute(attr: Node): string | undefined {
  const t = attr.type === "template_string" ? attr : attr.namedChildren.find((c) => c.type === "template_string");
  if (!t) return undefined;
  const route = t.text.slice(1, -1).replace(/\$\{([^}]*)\}/g, (_m, e: string) => `:${e.split(/[.\s()[\]]+/).filter(Boolean).pop() ?? "id"}`);
  return route.startsWith("/") && !route.includes("${") ? route : undefined;
}

/** <select> with no label: its fixed choices name it ("Choice: All, Pending, Shipped"). */
function choiceLabel(open: Node): string {
  const el = open.parent?.type === "jsx_element" ? open.parent : undefined;
  if (!el) return "";
  const opts = el.namedChildren
    .filter((c) => c.type === "jsx_element" && c.namedChildren[0]?.childForFieldName("name")?.text === "option")
    .map((c) => c.descendantsOfType("jsx_text").map((x) => x.text).join(" ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return opts.length ? `Choice: ${opts.slice(0, 6).join(", ")}${opts.length > 6 ? ", …" : ""}` : "";
}

/** All static text inside an element, nested ones included (<Link><a>Documents</a></Link>). */
function deepText(open: Node): string {
  const el = open.parent?.type === "jsx_element" ? open.parent : undefined;
  if (!el) return "";
  return el
    .descendantsOfType("jsx_text")
    .map((c) => c.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * `navigation.map((item) => <Link href={item.href}>{item.name}</Link>)`: the entries of a const array of object
 * literals in the same file, as (href, label) pairs. Anything less literal gives nothing.
 */
function mappedEntries(open: Node, href: Node): { href: string; label?: string }[] {
  const member = (x: Node | null | undefined) => (x?.type === "jsx_expression" ? x.namedChildren[0] : x);
  const h = member(href);
  if (h?.type !== "member_expression") return [];
  const item = h.childForFieldName("object")?.text;
  const hrefKey = h.childForFieldName("property")?.text;
  if (!item || !hrefKey) return [];
  // the label: {item.name} among the element's children
  const el = open.parent?.type === "jsx_element" ? open.parent : undefined;
  const labelKey = el
    ?.descendantsOfType("jsx_expression")
    .map((e) => e.namedChildren[0])
    .find((e) => e?.type === "member_expression" && e.childForFieldName("object")?.text === item)
    ?.childForFieldName("property")?.text;
  // the callback taking `item`, passed to ARR.map
  let fn: Node | null = open.parent;
  while (fn && !(FN_TYPES.has(fn.type) && (fn.childForFieldName("parameter")?.text === item || fn.childForFieldName("parameters")?.namedChildren.some((p) => p.text === item)))) fn = fn.parent;
  const call = fn?.parent?.parent;
  const callee = call?.type === "call_expression" ? call.childForFieldName("function") : undefined;
  if (callee?.type !== "member_expression" || callee.childForFieldName("property")?.text !== "map") return [];
  const arr = callee.childForFieldName("object")?.text;
  let root: Node = open;
  while (root.parent) root = root.parent;
  const decl = root.descendantsOfType("variable_declarator").find((d) => d.childForFieldName("name")?.text === arr && d.childForFieldName("value")?.type === "array");
  const out: { href: string; label?: string }[] = [];
  for (const obj of decl?.childForFieldName("value")?.namedChildren ?? []) {
    if (obj.type !== "object") continue;
    const prop = (k: string) => {
      const pair = obj.namedChildren.find((p) => p.type === "pair" && p.childForFieldName("key")?.text.replace(/['"]/g, "") === k);
      return pair ? strLit(pair.childForFieldName("value")) : undefined;
    };
    const target = prop(hrefKey);
    if (target) out.push({ href: target, label: labelKey ? prop(labelKey) : undefined });
  }
  return out;
}

/**
 * The label a person sees for a field: a <label> wrapping it, else the nearest <label> before it among the
 * children of its parent elements (up to three levels: <div><label>Email</label><div><input/></div></div>).
 */
function fieldLabel(open: Node): string {
  const own = open.type === "jsx_self_closing_element" ? open : open.parent?.type === "jsx_element" ? open.parent : open;
  const tagOf = (el: Node) => (el.type === "jsx_element" ? el.namedChildren.find((c) => c.type === "jsx_opening_element") : el)?.childForFieldName("name")?.text;
  const textOf = (el: Node) => {
    const o = el.namedChildren.find((c) => c.type === "jsx_opening_element");
    return o ? jsxText(o) : "";
  };
  let child: Node = own;
  for (let up = 0; up < 3; up++) {
    const parent = child.parent;
    if (!parent || parent.type !== "jsx_element") break;
    if (tagOf(parent) === "label") return textOf(parent);
    const kids = parent.namedChildren.filter((c) => c.type === "jsx_element" || c.type === "jsx_self_closing_element");
    const at = kids.findIndex((c) => c.startIndex === child.startIndex);
    for (let i = at - 1; i >= 0; i--) if (tagOf(kids[i]!) === "label") return textOf(kids[i]!);
    child = parent;
  }
  return "";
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

function objectKeys(obj: Node): { name: string; type?: string; values?: string[] }[] {
  const out: { name: string; type?: string; values?: string[] }[] = [];
  for (const p of obj.namedChildren) {
    if (p.type !== "pair") continue;
    const k = p.childForFieldName("key")?.text.replace(/['"]/g, "");
    const v = p.childForFieldName("value");
    const t = v?.type === "identifier" ? v.text : v?.type === "object" ? (objectPropRaw(v, "type") ?? "object") : v?.type === "array" ? "array" : undefined;
    // the values a field allows (Mongoose `enum: [...]` or `enum: { values: [...] }`): an entity's states
    const values = v?.type === "object" ? enumValues(v) : undefined;
    if (k) out.push({ name: k, type: t, ...(values?.length ? { values } : {}) });
  }
  return out;
}

/**
 * The fields of a Mongoose schema: type, required, unique, default, the model a reference points to (`ref`), the
 * values an enum allows, and lists (`[String]`, `[{ sku: String }]`, `[{ type: ObjectId, ref: "Item" }]`).
 */
function mongooseFields(obj: Node): Column[] {
  const out: Column[] = [];
  for (const p of obj.namedChildren) {
    if (p.type !== "pair") continue;
    const name = p.childForFieldName("key")?.text.replace(/['"]/g, "");
    const v = p.childForFieldName("value");
    if (name && v) out.push({ name, ...mongooseField(v) });
  }
  return out;
}

function mongooseField(v: Node): Omit<Column, "name"> {
  if (v.type === "array") {
    const first = v.namedChildren[0];
    if (!first) return { type: "array", list: true };
    const inner = mongooseField(first);
    // [{ sku: String, qty: Number }]: an embedded object per entry; [{ type: X, ref }]: a list of X
    if (first.type === "object" && !objectPropNode(first, "type")) return { type: "array", list: true, of: mongooseFields(first) };
    return { type: "array", list: true, of: [{ name: "item", ...inner }] };
  }
  if (v.type === "identifier" || v.type === "member_expression") return { type: v.text };
  if (v.type !== "object") return {};
  const t = objectPropNode(v, "type");
  if (!t) return { type: "object", of: mongooseFields(v) };
  const base: Omit<Column, "name"> = t.type === "array" ? mongooseField(t) : { type: t.text };
  const req = objectPropNode(v, "required");
  if (req && (req.text === "true" || (req.type === "array" && req.namedChildren[0]?.text === "true"))) base.required = true;
  if (objectPropNode(v, "unique")?.text === "true") base.key = "unique";
  const def = objectPropNode(v, "default");
  if (def) base.default = strLit(def) ?? def.text;
  const ref = objectProp(v, "ref");
  if (ref) base.references = ref;
  const values = enumValues(v);
  if (values?.length) base.values = values;
  return base;
}

function enumValues(field: Node): string[] | undefined {
  for (const p of field.namedChildren) {
    if (p.type !== "pair" || p.childForFieldName("key")?.text.replace(/['"]/g, "") !== "enum") continue;
    let v = p.childForFieldName("value");
    if (v?.type === "object") v = v.namedChildren.find((x) => x.type === "pair" && x.childForFieldName("key")?.text === "values")?.childForFieldName("value") ?? null;
    if (v?.type !== "array") return undefined;
    const vals = v.namedChildren.map((x) => strLit(x)).filter((s): s is string => !!s);
    return vals.length === v.namedChildren.length ? vals : undefined;
  }
  return undefined;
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
