/**
 * What a recording may say about data, and where.
 *
 * Real values (typed, selected, filled in by the app, sent, returned) go to one local file only,
 * `raw/details.json`. The session file, and so the KB and every prompt, gets masked values
 * (`j***@x.com`, `J*** S***`), names and types. Passwords and payment fields are never kept anywhere.
 */
import type { KbNode } from "@kbx/spec";
import { normLabel } from "../journeys/steps.js";

/** Field names whose value is never kept, not even locally. */
const SENSITIVE = /(^|_)pass(word|wd|phrase|code)?s?(_|$)|password|pwd|secret(_|$)|token(_|$)|api_?key|authorization|credential|cvv|cvc|csc$|card_?(num|no|holder)|^(cc|pan|pin|otp|ssn)$|_(pin|otp|ssn)$|one_?time_?code|security_?code|iban|account_?(num|no)$/;
/** Of those, what a person types: with one of these in it, a raw trace is not kept. Tokens are in every trace's cookies anyway. */
const TYPED_SECRET = /pass(word|wd|phrase|code)|(^|_)pass(_|$)|pwd|cvv|cvc|card_?(num|no)|(^|_)(pan|pin|otp|ssn)$|one_?time_?code|security_?code|iban/;
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toLowerCase();
export const isSensitiveName = (s: string | undefined) => !!s && SENSITIVE.test(snake(s).replace(/^_|_$/g, ""));
export const NEVER_KEPT = "(never kept)";

const HAS_EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;

/** `John Smith` → `J*** S***`, `john@x.com` → `j***@x.com`, `2027-01-15` → `####-##-##`. The length of a word is not told. */
export function maskValue(v: string): string {
  const words = v.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const out = words.slice(0, 6).map((w) => {
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w)) return `${w[0]}***${w.slice(w.lastIndexOf("@"))}`;
    if (/^[\d.,:/+()#%€$£-]+$/.test(w)) return w.replace(/\d/g, "#");
    return `${[...w][0]}***`;
  });
  return out.join(" ") + (words.length > 6 ? " …" : "");
}

const looksLikeData = (s: string) =>
  s.length >= 3 &&
  s.length <= 300 &&
  /\p{L}/u.test(s) &&
  // codes the app itself uses (draft, READY_TO_SEND, order.created), dates and links are not somebody's data
  !/^[a-z][a-z0-9_.:/-]*$/.test(s) &&
  !/^[A-Z][A-Z0-9_]*$/.test(s) &&
  !/^\d{4}-\d\d-\d\dT/.test(s) &&
  !/^(https?:|data:|\/)/.test(s);

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Tells data from the application's own words. Data is what the API returned or the person typed;
 * the application's own words are the labels, titles and messages the code scan found.
 */
export class DataWords {
  private readonly data = new Set<string>();
  private readonly known: Set<string>;
  constructor(known: Iterable<string> = []) {
    this.known = new Set([...known].map(normLabel).filter(Boolean));
  }

  add(s: string) {
    const t = s.replace(/\s+/g, " ").trim();
    if (this.data.size < 50_000 && looksLikeData(t)) this.data.add(t);
  }

  addJson(v: unknown, depth = 0) {
    if (depth > 12) return;
    if (typeof v === "string") this.add(v);
    else if (Array.isArray(v)) for (const x of v) this.addJson(x, depth + 1);
    else if (v && typeof v === "object") for (const x of Object.values(v)) this.addJson(x, depth + 1);
  }

  isKnown(s: string) {
    return this.known.has(normLabel(s));
  }

  /** Text the screen showed, with the data in it masked. `row`: it came from a table row, so unknown text is data. */
  mask(text: string, row = false): string {
    if (this.isKnown(text)) return text;
    if (row) return maskValue(text);
    let out = text;
    // clipped text ("A very long docum") still is the data it was cut from
    if (text.length >= 12) for (const d of this.data) if (d.length > text.length && d.startsWith(text)) return maskValue(text);
    const hits = [...this.data].filter((d) => out.includes(d) && !this.isKnown(d)).sort((a, b) => b.length - a.length);
    for (const d of hits) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(d)}(?![\\p{L}\\p{N}])`, "gu"), () => maskValue(d));
    return out;
  }

  /** The same for one selected option: the app's own choice is kept, a customer's name is not. */
  isData(s: string) {
    const t = s.replace(/\s+/g, " ").trim();
    return !this.isKnown(t) && (this.data.has(t) || this.mask(t) !== t || /\d{4,}/.test(t) || HAS_EMAIL.test(t));
  }
}

/** The labels, titles and messages the code scan found: never mistaken for data. */
export function appLabels(nodes: KbNode[]): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, key: string, depth: number) => {
    if (depth > 6) return;
    if (typeof v === "string") {
      if (/label|title|text|placeholder|message|heading|name|option/i.test(key) && v.length <= 200) out.add(v);
    } else if (Array.isArray(v)) for (const x of v) walk(x, key, depth + 1);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k, depth + 1);
  };
  for (const n of nodes) {
    if (!["Interaction", "Form", "Page", "Component", "Module"].includes(n.fm.type)) continue;
    if (n.fm.type !== "Interaction") out.add(n.fm.title);
    walk(n.fm.attrs, "", 0);
  }
  return [...out];
}

// ---------------------------------------------------------------- request and response bodies

/** Keys that are data themselves (`{"jane@x.com": …, "42": …}`), not field names. */
const DATA_KEY = /@|^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27}$|^[0-9a-f]{16,}$|\s|^(?=.*\d)[A-Za-z0-9_-]{16,}$/i;

/** Field names and types of a JSON body: `["email: string", "items[].id: number"]`. No values. */
export function fieldsOf(body: unknown, max = 60): string[] {
  const types = new Map<string, Set<string>>();
  const add = (p: string, t: string) => (types.get(p) ?? types.set(p, new Set()).get(p)!).add(t);
  const walk = (v: unknown, p: string, depth: number) => {
    if (depth > 6) return add(p || "(value)", "object");
    if (Array.isArray(v)) {
      if (!v.length) add(`${p}[]`, "empty");
      for (const x of v.slice(0, 10)) walk(x, `${p}[]`, depth + 1);
    } else if (v && typeof v === "object") {
      const entries = Object.entries(v);
      if (!entries.length && p) add(p, "object");
      for (const [k, x] of entries) walk(x, `${p}${p ? "." : ""}${DATA_KEY.test(k) || k.length > 60 ? "{key}" : k}`, depth + 1);
    } else add(p || "(value)", v === null ? "null" : typeof v);
  };
  walk(body, "", 0);
  return [...types].slice(0, max).map(([p, t]) => {
    const real = [...t].filter((x) => x !== "null" && x !== "empty");
    return `${p}: ${(real.length ? real : [...t]).join(" | ")}${real.length && t.has("null") ? "?" : ""}`;
  });
}

/** A body as kept on this machine: passwords and payment fields taken out, long lists and texts cut. */
export function localBody(v: unknown, key = "", depth = 0): unknown {
  if (isSensitiveName(key) && v !== null && v !== undefined && typeof v !== "boolean") return NEVER_KEPT;
  if (depth > 12) return "…";
  if (typeof v === "string") return v.length > 2000 ? `${v.slice(0, 2000)}… (${v.length} characters)` : v;
  if (Array.isArray(v)) return v.length > 50 ? [...v.slice(0, 50).map((x) => localBody(x, "", depth + 1)), `… ${v.length - 50} more`] : v.map((x) => localBody(x, "", depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, localBody(x, k, depth + 1)]));
  return v;
}

/** Does it carry a password or a payment field? (An app's own tokens are redacted too, but are no reason to drop the trace.) */
export function hasSensitive(v: unknown, depth = 0): boolean {
  if (depth > 12 || !v || typeof v !== "object") return false;
  if (Array.isArray(v)) return v.some((x) => hasSensitive(x, depth + 1));
  return Object.entries(v).some(([k, x]) => (isSensitiveName(k) && TYPED_SECRET.test(snake(k)) && typeof x === "string" && !!x) || hasSensitive(x, depth + 1));
}

/** JSON, or a form's fields. File uploads keep their field names only. Anything else is not read. */
export function parseBody(text: string | undefined | null, contentType = ""): unknown {
  if (!text || text.length > 2_000_000) return undefined;
  if (/multipart\/form-data/i.test(contentType)) {
    const names = [...text.matchAll(/content-disposition:[^\r\n]*?\bname="([^"]*)"([^\r\n]*)/gi)];
    return names.length ? Object.fromEntries(names.map((m) => [m[1]!, /filename=/i.test(m[2]!) ? "(file)" : "(not kept)"])) : undefined;
  }
  if (/x-www-form-urlencoded/i.test(contentType)) return Object.fromEntries(new URLSearchParams(text));
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}
