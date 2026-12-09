import type { ServerRule } from "../facts.js";

interface Link {
  name: string;
  args: string;
}

const EV_FIELD = /\b(body|check|param|query|header|cookie)\(\s*(['"`])([^'"`]+)\2\s*\)/g;
const LOCATION: Record<string, string> = { body: "body", check: "body", param: "params", query: "query", header: "headers", cookie: "cookies" };

/**
 * express-validator chains: `body('email').isEmail().withMessage('Enter a valid email')`,
 * `check('qty').isInt({ min: 1, max: 100 })`, `.optional()`, `.notEmpty()`.
 */
export function expressValidatorRules(text: string): ServerRule[] {
  const out: ServerRule[] = [];
  for (const m of text.matchAll(EV_FIELD)) {
    const field = m[3]!;
    const where = LOCATION[m[1]!]!;
    const chain = parseChain(text, m.index! + m[0].length);
    const rules: ServerRule[] = [];
    let optional = false;
    for (const l of chain) {
      const add = (rule: string, value?: string) => rules.push({ field, rule, ...(value !== undefined ? { value } : {}), in: where, source: "express-validator" });
      switch (l.name) {
        case "optional":
          optional = true;
          break;
        case "withMessage": {
          const msg = firstString(l.args);
          const last = rules[rules.length - 1];
          if (msg && last && !last.message) last.message = msg;
          break;
        }
        case "notEmpty":
        case "exists":
          add("required");
          break;
        case "isEmail":
          add("email");
          break;
        case "isLength": {
          const min = optNum(l.args, "min");
          const max = optNum(l.args, "max");
          if (min !== undefined) add("minLength", min);
          if (max !== undefined) add("maxLength", max);
          break;
        }
        case "isInt":
        case "isFloat":
        case "isDecimal": {
          add(l.name === "isInt" ? "integer" : "number");
          const min = optNum(l.args, "min");
          const max = optNum(l.args, "max");
          if (min !== undefined) add("min", min);
          if (max !== undefined) add("max", max);
          break;
        }
        case "isNumeric":
          add("number");
          break;
        case "isBoolean":
          add("boolean");
          break;
        case "isIn":
          add("oneOf", listOf(l.args));
          break;
        case "matches":
          add("pattern", l.args.trim());
          break;
        case "isUUID":
          add("uuid");
          break;
        case "isISO8601":
        case "isDate":
          add("date");
          break;
        case "isURL":
          add("url");
          break;
        case "isMobilePhone":
          add("phone");
          break;
        case "isStrongPassword":
          add("strongPassword");
          break;
        case "isArray":
          add("array", optNum(l.args, "min") ? `min ${optNum(l.args, "min")}` : undefined);
          break;
        case "custom":
          add("custom");
          break;
      }
    }
    if (!optional && rules.length && !rules.some((r) => r.rule === "required")) rules.unshift({ field, rule: "required", in: where, source: "express-validator" });
    out.push(...rules);
  }
  return out;
}

/**
 * Object schemas: Joi (`Joi.object({ email: Joi.string().email().required() })`), Zod (`z.object({ email:
 * z.string().email() })`, required unless `.optional()`), Yup (`yup.object({ email: yup.string().required('…') })`).
 * `pairs` are the object's keys with their value text.
 */
export function schemaRules(lib: "joi" | "zod" | "yup", pairs: [string, string][]): ServerRule[] {
  const out: ServerRule[] = [];
  for (const [field, value] of pairs) {
    const chain = parseChain(value, 0, true);
    const base = chain[0]?.name ?? "";
    const isString = base === "string";
    const rules: ServerRule[] = [];
    const add = (rule: string, args?: string, val?: string) => {
      const message = lib === "joi" ? undefined : messageOf(args ?? "");
      rules.push({ field, rule, ...(val !== undefined && val !== "" ? { value: val } : {}), ...(message ? { message } : {}), in: "body", source: lib });
    };
    let optional = lib === "yup" || lib === "joi";
    if (base === "enum" || base === "nativeEnum") add("oneOf", undefined, listOf(chain[0]!.args));
    if (base === "number" || base === "integer") add(base === "integer" ? "integer" : "number");
    if (base === "boolean") add("boolean");
    if (base === "date") add("date");
    // zod 4 top-level formats: z.int(), z.email(), z.uuid(), z.url(), z.iso.datetime()
    if (lib === "zod") {
      if (base === "int" || base === "int32") add("integer");
      if (base === "email" || base === "uuid" || base === "url") add(base);
      if (base === "iso" || base === "datetime") add("date");
    }
    for (const l of chain.slice(1)) {
      const n = firstArg(l.args);
      switch (l.name) {
        case "required":
        case "nonempty":
          optional = false;
          add("required", l.args);
          break;
        case "optional":
        case "nullish":
        case "nullable":
        case "default":
        case "allow":
          optional = true;
          break;
        case "email":
          add("email", l.args);
          break;
        case "min":
        case "gte":
          add(isString ? "minLength" : "min", l.args, n);
          break;
        case "max":
        case "lte":
          add(isString ? "maxLength" : "max", l.args, n);
          break;
        case "length":
          add("length", l.args, n);
          break;
        case "int":
        case "integer":
          add("integer", l.args);
          break;
        case "positive":
          add("min", l.args, "1");
          break;
        case "regex":
        case "pattern":
        case "matches":
          add("pattern", l.args, n);
          break;
        case "valid":
        case "oneOf":
          add("oneOf", l.args, listOf(l.args));
          break;
        case "uri":
        case "url":
          add("url", l.args);
          break;
        case "uuid":
        case "guid":
          add("uuid", l.args);
          break;
      }
    }
    if (lib === "zod" && !optional && !rules.some((r) => r.rule === "required")) rules.unshift({ field, rule: "required", in: "body", source: lib });
    out.push(...rules);
  }
  return out;
}

/** `if (!customerEmail) return res.status(400).json({ error: "customerEmail is required" })` and the like, in a handler. */
export function handlerChecks(text: string): ServerRule[] {
  const out: ServerRule[] = [];
  const re =
    /if\s*\(\s*!\s*(?:req\.(body|query|params)\.)?([A-Za-z_$][\w$]*)(?:\?\.([A-Za-z_$][\w$]*))?[^)]*\)\s*\{?\s*(?:return\s+)?res\s*\.\s*status\(\s*(4\d\d)\s*\)(?:\s*\.\s*\w+\([^)]*\))*?\s*\.\s*(?:json|send)\(\s*(?:\{\s*(?:error|message|msg)\s*:\s*)?(['"`])((?:(?!\5).)*)\5/g;
  for (const m of text.matchAll(re)) {
    const field = m[2]!;
    if (/^(user|req|res|order|result|row|rows|token|session|existing|found|item|doc|record)$/i.test(field) && !m[1]) continue; // "not found" checks, not input checks
    out.push({ field, rule: m[3] === "length" ? "notEmpty" : "required", message: m[6]!, status: m[4]!, ...(m[1] ? { in: m[1] } : {}), source: "handler" });
  }
  return out;
}

/** `.a(x).b().c(y, z)` starting at `from`; with `withBase`, the first call (`Joi.string()`, `z.string()`) is the base. */
function parseChain(text: string, from: number, withBase = false): Link[] {
  const out: Link[] = [];
  let i = from;
  if (withBase) {
    const m = text.slice(i).match(/^\s*(?:[A-Za-z_$][\w$]*\.)*([A-Za-z_$][\w$]*)\s*\(/);
    if (!m) return out;
    const open = i + m[0].length - 1;
    const close = matchParen(text, open);
    if (close < 0) return out;
    out.push({ name: m[1]!, args: text.slice(open + 1, close) });
    i = close + 1;
  }
  for (;;) {
    const m = text.slice(i).match(/^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/);
    if (!m) return out;
    const open = i + m[0].length - 1;
    const close = matchParen(text, open);
    if (close < 0) return out;
    out.push({ name: m[1]!, args: text.slice(open + 1, close) });
    i = close + 1;
  }
}

function matchParen(s: string, open: number): number {
  let depth = 0;
  let q: string | undefined;
  for (let i = open; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = undefined;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") q = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

function firstString(args: string): string | undefined {
  return args.match(/^\s*(['"`])((?:(?!\1).)*)\1/)?.[2];
}
function firstArg(args: string): string | undefined {
  const a = args.split(",")[0]?.trim();
  return a ? a.replace(/^(['"`])(.*)\1$/, "$2") : undefined;
}
function optNum(args: string, key: string): string | undefined {
  return args.match(new RegExp(`\\b${key}\\s*:\\s*(-?[\\d.]+)`))?.[1];
}
function listOf(args: string): string {
  return [...args.matchAll(/(['"`])((?:(?!\1).)*)\1/g)].map((m) => m[2]).join(", ");
}
/** Zod / Yup messages: `.min(1, "Too short")`, `.email({ message: "…" })`, `.required("…")`. */
function messageOf(args: string): string | undefined {
  return args.match(/message\s*:\s*(['"`])((?:(?!\1).)*)\1/)?.[2] ?? args.match(/(?:^|,)\s*(['"`])((?:(?!\1).)*)\1\s*$/)?.[2];
}
