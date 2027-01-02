import { loc, strLit, type Node } from "../ts-util.js";
import type { Column } from "../facts.js";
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
      const fields: Column[] = [];
      for (const f of cls.childForFieldName("body")?.namedChildren ?? []) {
        if (f.type !== "field_declaration") continue;
        if (/\bstatic\b/.test(f.namedChildren.find((c) => c.type === "modifiers")?.text ?? "")) continue;
        const t = f.childForFieldName("type")?.text;
        const details = jpaDetails(f, t);
        for (const d of f.descendantsOfType("variable_declarator")) {
          const fname = d.childForFieldName("name")?.text;
          if (fname) fields.push({ name: fname, type: t, ...details });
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

/**
 * What a JPA field declares besides its type: @Id (key), @Column(nullable = false, unique = true), @NotNull,
 * @ManyToOne / @OneToOne (a reference to the field's class), @OneToMany / @ManyToMany (a list of it), and primitives
 * (int, long, boolean...), which cannot be empty.
 */
function jpaDetails(f: Node, type: string | undefined): Omit<Column, "name" | "type"> {
  const out: Omit<Column, "name" | "type"> = {};
  const mods = f.namedChildren.find((c) => c.type === "modifiers")?.text ?? "";
  if (/@Id\b/.test(mods)) [out.key, out.required] = ["primary", true];
  if (/@Column\s*\([^)]*unique\s*=\s*true/.test(mods) && !out.key) out.key = "unique";
  if (/@Column\s*\([^)]*nullable\s*=\s*false/.test(mods) || /@(NotNull|NotBlank|NotEmpty)\b/.test(mods)) out.required = true;
  else if (type && /^(int|long|short|byte|double|float|boolean|char)$/.test(type)) out.required = true;
  if (/@(ManyToOne|OneToOne)\b/.test(mods) && type) out.references = type;
  if (/@(OneToMany|ManyToMany|ElementCollection)\b/.test(mods) && type) {
    const inner = type.match(/<\s*([\w.]+)\s*>/)?.[1];
    out.list = true;
    if (inner) out.of = [{ name: "item", type: inner, ...(/@ElementCollection/.test(mods) ? {} : { references: inner }) }];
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
