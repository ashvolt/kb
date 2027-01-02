import { HTTP_METHODS, loc, strLit, walk, type Node } from "../ts-util.js";
import type { Column } from "../facts.js";
import { emptyExtract, type FileCtx, type FileExtract } from "./types.js";

const ENTITY_BASES = /(^|\.)(Base|Model|DeclarativeBase|SQLModel|Document)$/;

/** FastAPI, Flask (incl. Blueprints), Django urls; SQLAlchemy / Django / SQLModel models. */
export function extractPython(ctx: FileCtx): FileExtract {
  const out = emptyExtract();
  const { file } = ctx;
  const prefixes = new Map<string, string>(); // router var -> prefix (APIRouter(prefix=), Blueprint(url_prefix=))

  for (const a of ctx.root.descendantsOfType("assignment")) {
    const left = a.childForFieldName("left")?.text;
    const right = a.childForFieldName("right");
    if (!left || right?.type !== "call") continue;
    const ctor = right.childForFieldName("function")?.text ?? "";
    if (!/(APIRouter|Blueprint)$/.test(ctor)) continue;
    const kw = kwargs(right);
    const p = kw.get("prefix") ?? kw.get("url_prefix");
    if (p) prefixes.set(left, p);
  }

  // imports: local name -> dotted module path (".x" relative), for following include_router across files
  for (const st of ctx.root.descendantsOfType(["import_from_statement", "import_statement"])) {
    if (st.type === "import_from_statement") {
      const mod = st.childForFieldName("module_name")?.text;
      if (!mod) continue;
      for (const n of st.childrenForFieldName("name")) {
        const name = n.type === "aliased_import" ? n.childForFieldName("name")?.text : n.text;
        const alias = n.type === "aliased_import" ? n.childForFieldName("alias")?.text : n.text;
        if (name && alias) out.imports.set(alias, `${mod}${mod.endsWith(".") ? "" : "."}${name}`);
      }
    } else {
      for (const n of st.childrenForFieldName("name")) {
        if (n.type !== "aliased_import") continue;
        const name = n.childForFieldName("name")?.text;
        const alias = n.childForFieldName("alias")?.text;
        if (name && alias) out.imports.set(alias, name);
      }
    }
  }

  walk(ctx.root, (n) => {
    if (n.type === "call") mountCall(n);
    if (n.type === "decorated_definition") {
      routeDecorators(n);
      return;
    }
    if (n.type === "class_definition") {
      entityClass(n);
      return false;
    }
    if (n.type === "call" && /(^|\/)urls\.py$/.test(file)) {
      const fn = n.childForFieldName("function")?.text;
      if (fn === "path" || fn === "re_path") {
        const args = n.childForFieldName("arguments")?.namedChildren ?? [];
        const p = strLit(args[0]);
        if (p !== undefined) out.facts.push({ kind: "endpoint", method: "ANY", path: "/" + p.replace(/^\^|\$$/g, ""), handler: args[1]?.text, framework: "django", loc: loc(file, n) });
      }
    }
  });
  return out;

  function routeDecorators(n: Node) {
    const def = n.childForFieldName("definition");
    const handler = def?.childForFieldName("name")?.text;
    for (const d of n.namedChildren.filter((c) => c.type === "decorator")) {
      const call = d.namedChildren[0];
      if (call?.type !== "call") continue;
      const fn = call.childForFieldName("function");
      if (fn?.type !== "attribute") continue;
      const obj = fn.childForFieldName("object")?.text ?? "";
      const attr = fn.childForFieldName("attribute")?.text ?? "";
      const args = call.childForFieldName("arguments")?.namedChildren ?? [];
      const p = strLit(args[0]) ?? kwargs(call).get("path");
      if (p === undefined) continue;
      const prefix = prefixes.get(obj) ?? "";
      let methods: string[] = [];
      let framework = "fastapi";
      if ((HTTP_METHODS as readonly string[]).includes(attr)) methods = [attr.toUpperCase()];
      else if (attr === "route") {
        framework = "flask";
        const m = args.find((a) => a.type === "keyword_argument" && a.childForFieldName("name")?.text === "methods");
        const list = m?.childForFieldName("value");
        methods = list ? list.namedChildren.map((x) => (strLit(x) ?? "").toUpperCase()).filter(Boolean) : ["GET"];
      } else if (attr === "api_route") methods = ["ANY"];
      else continue;
      // raw: the final path depends on include_router / register_blueprint, possibly in other files
      for (const method of methods)
        out.rawEndpoints.push({ method, path: prefix + (p.startsWith("/") || !p ? p : "/" + p), handler, framework, obj, loc: loc(file, n) });
    }
  }

  /** `app.include_router(users.router, prefix="/users")`, `app.register_blueprint(bp, url_prefix="/x")`. */
  function mountCall(call: Node) {
    const fn = call.childForFieldName("function");
    const attr = fn?.type === "attribute" ? fn.childForFieldName("attribute")?.text : undefined;
    if (attr !== "include_router" && attr !== "register_blueprint") return;
    const target = call.childForFieldName("arguments")?.namedChildren.find((a) => a.type !== "keyword_argument");
    if (!target || (target.type !== "identifier" && target.type !== "attribute")) return;
    const kw = kwargs(call);
    // a prefix that is not a literal (settings.api_prefix) cannot be known: mount without it
    const prefix = kw.get("prefix") ?? kw.get("url_prefix") ?? "";
    out.mounts.push({ prefix, ident: target.text.split(".")[0]! });
  }

  function entityClass(cls: Node) {
    const bases = cls.childForFieldName("superclasses")?.namedChildren ?? [];
    const isEntity = bases.some((b) => ENTITY_BASES.test(b.text)) || bases.some((b) => b.type === "keyword_argument" && b.text.replace(/\s/g, "") === "table=True");
    if (!isEntity) return;
    if (bases.some((b) => /BaseModel$/.test(b.text))) return; // pydantic DTO
    const name = cls.childForFieldName("name")?.text;
    if (!name) return;
    const fields: Column[] = [];
    for (const st of cls.childForFieldName("body")?.namedChildren ?? []) {
      const a = st.type === "expression_statement" ? st.namedChildren[0] : undefined;
      if (a?.type !== "assignment") continue;
      const left = a.childForFieldName("left");
      if (left?.type !== "identifier" || left.text.startsWith("__")) continue;
      const t = a.childForFieldName("type")?.text ?? columnType(a.childForFieldName("right"));
      if (t === "Meta") continue;
      fields.push({ name: left.text, type: t, ...columnDetails(a.childForFieldName("right"), a.childForFieldName("type")?.text) });
    }
    const framework = bases.some((b) => /models\.Model/.test(b.text)) ? "django" : bases.some((b) => /SQLModel/.test(b.text)) ? "sqlmodel" : "sqlalchemy";
    out.facts.push({ kind: "entity", name, fields, framework, loc: loc(file, cls) });
  }
}

function kwargs(call: Node): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of call.childForFieldName("arguments")?.namedChildren ?? []) {
    if (a.type !== "keyword_argument") continue;
    const k = a.childForFieldName("name")?.text;
    const v = strLit(a.childForFieldName("value"));
    if (k && v !== undefined) m.set(k, v);
  }
  return m;
}

/**
 * What a column declares besides its type: primary_key, nullable, unique, default, ForeignKey("table.col") for
 * SQLAlchemy and SQLModel; primary_key, null, unique, default, ForeignKey(Model) for Django; Optional[...] not required.
 */
function columnDetails(right: Node | null, annotation: string | undefined): Omit<Column, "name" | "type"> {
  const out: Omit<Column, "name" | "type"> = {};
  if (annotation && /^(Optional\[|.*\|\s*None$)/.test(annotation)) out.required = false;
  if (right?.type !== "call") return out;
  const args = right.childForFieldName("arguments")?.namedChildren ?? [];
  const kw = new Map<string, string>();
  for (const a of args) if (a.type === "keyword_argument") kw.set(a.childForFieldName("name")?.text ?? "", a.childForFieldName("value")?.text ?? "");
  const django = /(^|\.)models\./.test(right.childForFieldName("function")?.text ?? "");
  if (kw.get("primary_key") === "True") [out.key, out.required] = ["primary", true];
  else if (kw.get("unique") === "True") out.key = "unique";
  if (kw.get("nullable") === "False") out.required = true;
  if (kw.get("nullable") === "True") out.required = false;
  if (django && out.required === undefined) out.required = kw.get("null") !== "True" && kw.get("blank") !== "True";
  const def = kw.get("default") ?? kw.get("server_default");
  if (def !== undefined) out.default = def.replace(/^['"]|['"]$/g, "");
  const fk = args.map((a) => (a.type === "keyword_argument" ? undefined : a.text.match(/^ForeignKey\(\s*['"]?([\w.]+)['"]?/)?.[1])).find(Boolean);
  const djangoFk = /(^|\.)(ForeignKey|OneToOneField)$/.test(right.childForFieldName("function")?.text ?? "") ? args.find((a) => a.type !== "keyword_argument")?.text.replace(/['"]/g, "") : undefined;
  if (fk ?? djangoFk) out.references = (fk ?? djangoFk)!;
  return out;
}

/** `Column(Integer, ...)` / `mapped_column(String)` / `models.CharField(...)` -> the column's data type. */
function columnType(right: Node | null): string | undefined {
  if (!right) return undefined;
  const callee = right.type === "call" ? right.childForFieldName("function")?.text : undefined;
  if (callee && /(^|\.)(Column|mapped_column|Field)$/.test(callee)) {
    const first = right.childForFieldName("arguments")?.namedChildren.find((x) => x.type !== "keyword_argument");
    return first?.text.match(/^[\w.]+/)?.[0];
  }
  return (callee ?? right.text).match(/^[\w.]+/)?.[0]?.replace(/^models\./, "");
}
