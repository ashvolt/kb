import { loc, strLit, type Node } from "../ts-util.js";
import { emptyExtract, type FileCtx, type FileExtract } from "./types.js";

const MAPPINGS: Record<string, string> = {
  GetMapping: "GET",
  PostMapping: "POST",
  PutMapping: "PUT",
  PatchMapping: "PATCH",
  DeleteMapping: "DELETE",
  RequestMapping: "ANY",
};

/** Spring MVC / WebFlux controllers and JPA entities. */
export function extractJava(ctx: FileCtx): FileExtract {
  const out = emptyExtract();
  for (const cls of ctx.root.descendantsOfType("class_declaration")) {
    const anns = annotations(cls);
    const name = cls.childForFieldName("name")?.text ?? "?";

    if (anns.some((a) => a.name === "Entity" || a.name === "Document" || a.name === "Table")) {
      const fields: { name: string; type?: string }[] = [];
      for (const f of cls.childForFieldName("body")?.namedChildren ?? []) {
        if (f.type !== "field_declaration") continue;
        if (/\bstatic\b/.test(f.namedChildren.find((c) => c.type === "modifiers")?.text ?? "")) continue;
        const t = f.childForFieldName("type")?.text;
        for (const d of f.descendantsOfType("variable_declarator")) {
          const fname = d.childForFieldName("name")?.text;
          if (fname) fields.push({ name: fname, type: t });
        }
      }
      out.facts.push({ kind: "entity", name, fields, framework: "jpa", loc: loc(ctx.file, cls) });
    }

    if (!anns.some((a) => a.name === "RestController" || a.name === "Controller")) continue;
    const base = anns.find((a) => a.name === "RequestMapping")?.path ?? "";
    for (const m of cls.childForFieldName("body")?.namedChildren ?? []) {
      if (m.type !== "method_declaration") continue;
      for (const a of annotations(m)) {
        let method = MAPPINGS[a.name];
        if (!method) continue;
        if (a.name === "RequestMapping" && a.method) method = a.method;
        out.facts.push({
          kind: "endpoint",
          method,
          path: "/" + [base, a.path ?? ""].map((s) => s.replace(/^\/|\/$/g, "")).filter(Boolean).join("/"),
          handler: `${name}.${m.childForFieldName("name")?.text}`,
          framework: "spring",
          loc: loc(ctx.file, m),
        });
      }
    }
  }
  return out;
}

function annotations(n: Node): { name: string; path?: string; method?: string }[] {
  const mods = n.namedChildren.find((c) => c.type === "modifiers");
  if (!mods) return [];
  return mods.namedChildren
    .filter((a) => a.type === "annotation" || a.type === "marker_annotation")
    .map((a) => {
      const name = (a.childForFieldName("name")?.text ?? "").split(".").pop()!;
      const args = a.childForFieldName("arguments");
      let p: string | undefined;
      let method: string | undefined;
      for (const arg of args?.namedChildren ?? []) {
        if (arg.type === "string_literal") p ??= strLit(arg);
        if (arg.type === "element_value_pair") {
          const k = arg.childForFieldName("key")?.text;
          const v = arg.childForFieldName("value");
          if ((k === "value" || k === "path") && v) p = strLit(v) ?? strLit(v.namedChildren[0]);
          if (k === "method" && v) method = v.text.split(".").pop()?.replace(/[{}\s]/g, "");
        }
        if (arg.type === "element_value_array_initializer") p ??= strLit(arg.namedChildren[0]);
      }
      return { name, path: p, method };
    });
}
