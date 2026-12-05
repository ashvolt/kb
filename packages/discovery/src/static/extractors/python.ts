import { HTTP_METHODS, loc, strLit, walk, type Node } from "../ts-util.js";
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

  walk(ctx.root, (n) => {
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
      for (const method of methods)
        out.facts.push({ kind: "endpoint", method, path: prefix + (p.startsWith("/") || !p ? p : "/" + p), handler, framework, loc: loc(file, n) });
    }
  }

  function entityClass(cls: Node) {
    const bases = cls.childForFieldName("superclasses")?.namedChildren ?? [];
    const isEntity = bases.some((b) => ENTITY_BASES.test(b.text)) || bases.some((b) => b.type === "keyword_argument" && b.text.replace(/\s/g, "") === "table=True");
    if (!isEntity) return;
    if (bases.some((b) => /BaseModel$/.test(b.text))) return; // pydantic DTO
    const name = cls.childForFieldName("name")?.text;
    if (!name) return;
    const fields: { name: string; type?: string }[] = [];
    for (const st of cls.childForFieldName("body")?.namedChildren ?? []) {
      const a = st.type === "expression_statement" ? st.namedChildren[0] : undefined;
      if (a?.type !== "assignment") continue;
      const left = a.childForFieldName("left");
      if (left?.type !== "identifier" || left.text.startsWith("__")) continue;
      const t = a.childForFieldName("type")?.text ?? columnType(a.childForFieldName("right"));
      if (t === "Meta") continue;
      fields.push({ name: left.text, type: t });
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
