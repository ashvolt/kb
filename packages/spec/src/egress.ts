/**
 * What leaves this machine, checked first and written down.
 *
 * Everything kbx sends or hands over (a model call, a Confluence page, a Jira issue, a work pack for a
 * builder, a Word or PDF file, an OpenAPI file) goes through `guardOutgoing` first:
 *
 * - a secret (private key, JWT, bearer token, cloud or Git token, a password in a connection string) or a
 *   value recorded from the running app (the canary) stops it, always, naming the line and what kind of
 *   thing it is, never the value;
 * - on real data (`data: "real"`) e-mail addresses, phone numbers, IBANs, card numbers and GUIDs are
 *   masked, keeping their shape (`x***@x***`, `+## ### ###`, `########-####-…`); on test data they are
 *   only counted;
 * - text a person allowed (`privacy.allow`) and example addresses (example.com, .test, localhost) pass.
 *
 * Each hand-over appends one line to `<workDir>/egress/<day>.jsonl`: when, to whom, what for, its size
 * and SHA-256, what was masked and what stopped it. The log holds no values.
 *
 * The canary holds no values either: recordings add salted hashes of the values they saw
 * (`<workDir>/canary.json`), and outgoing text is checked by hashing its words and quoted strings.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export type EgressKind = "secret" | "canary" | "email" | "phone" | "iban" | "card" | "guid";
/** Kinds that stop a hand-over whatever the data mode. */
export const BLOCKING: ReadonlySet<EgressKind> = new Set(["secret", "canary"]);

export interface EgressHit {
  kind: EgressKind;
  /** For a secret: which one (JWT, private key …). */
  what?: string;
  /** 1-based line in the text. */
  line: number;
  /** What it looks like, masked. */
  shown: string;
}

export interface EgressSetup {
  /** The work folder (`.kbx`): the log and the canary live there. */
  workAbs: string;
  /** Real customer data: personal patterns are masked, not only counted. */
  real: boolean;
  /** Text that may leave as it is (a support address in the code, a public GUID). */
  allow?: string[];
}

export interface EgressMeta {
  /** Where it goes: a service ("kiro", "anthropic"), a host ("acme.atlassian.net"), "builder" (a work pack) or "file". */
  to: string;
  /** What for: the model task, "confluence page", "work pack", "export pdf" … */
  task: string;
  /** The file it was written to, when it is one. */
  file?: string;
  /** KB nodes it is about, when known. */
  nodeIds?: string[];
}

export interface EgressEntry extends EgressMeta {
  at: string;
  bytes: number;
  sha256: string;
  real: boolean;
  /** Counts of what was masked, by kind. */
  masked?: Partial<Record<EgressKind, number>>;
  /** Counts of what was seen and let through (test data), by kind. */
  seen?: Partial<Record<EgressKind, number>>;
  /** It did not leave: what stopped it (kind and line only). */
  blocked?: { kind: EgressKind; what?: string; line: number }[];
}

export class EgressBlocked extends Error {
  constructor(
    readonly hits: EgressHit[],
    meta: EgressMeta,
  ) {
    const list = hits
      .slice(0, 8)
      .map((h) => `line ${h.line}: ${h.kind === "canary" ? `a value recorded from the app (${h.shown})` : h.what ?? h.kind}`)
      .join("; ");
    super(
      `kbx did not send ${meta.task} to ${meta.to}: it holds ${hits.length === 1 ? "something" : `${hits.length} things`} that must not leave this machine (${list}${hits.length > 8 ? "; …" : ""}). ` +
        `Take ${hits.length === 1 ? "it" : "them"} out of the KB page or code it came from; if it is the app's own text and safe to share, add it to privacy.allow in kbx.config.json. kbx privacy log shows the log.`,
    );
    this.name = "EgressBlocked";
  }
}

// ---------------------------------------------------------------- setup

let current: EgressSetup | undefined;
let canaryCache: { file: string; mtime: number; salt: string; set: Set<string> } | undefined;

/** Set once per run (the CLI does it when it loads the config). Without it nothing is logged and only secrets are checked. */
export function setEgress(s: EgressSetup | undefined) {
  current = s;
  canaryCache = undefined;
}
export const egressSetup = () => current;

export const canaryFileOf = (workAbs: string) => path.join(workAbs, "canary.json");
export const egressDirOf = (workAbs: string) => path.join(workAbs, "egress");

interface CanaryFile {
  kbxCanary: 1;
  salt: string;
  hashes: string[];
}

const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const hashOf = (salt: string, v: string) => createHash("sha256").update(salt).update(norm(v)).digest("hex").slice(0, 24);

function readCanary(file: string): CanaryFile | undefined {
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as CanaryFile;
    return j && j.kbxCanary === 1 && typeof j.salt === "string" && Array.isArray(j.hashes) ? j : undefined;
  } catch {
    return undefined;
  }
}

/** Values that must never leave, kept as salted hashes only. Short or code-like values are not added. Returns how many were new. */
export function addCanary(file: string, values: Iterable<string>, max = 200_000): number {
  const cur = readCanary(file) ?? { kbxCanary: 1 as const, salt: randomBytes(16).toString("hex"), hashes: [] };
  const set = new Set(cur.hashes);
  const before = set.size;
  for (const v of values) {
    if (set.size >= max) break;
    if (canaryWorthy(v)) set.add(hashOf(cur.salt, v));
  }
  if (set.size === before && existsSync(file)) return 0;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ kbxCanary: 1, salt: cur.salt, hashes: [...set].sort() }) + "\n", "utf8");
  if (canaryCache?.file === file) canaryCache = undefined;
  return set.size - before;
}

/** A value worth remembering: somebody's data, not a status word, a number or a route. */
export function canaryWorthy(v: string): boolean {
  const t = norm(v);
  if (t.length < 4 || t.length > 300) return false;
  if (!/\p{L}|\d{5,}/u.test(t)) return false;
  // codes the app itself uses (draft, ready_to_send, order.created), booleans, routes and links
  if (/^[a-z][a-z0-9_.:/-]*$/.test(t) && !/@|\d{4,}/.test(t)) return false;
  if (/^(true|false|null|undefined|yes|no)$/.test(t) || /^(https?:|\/)/.test(t)) return false;
  return true;
}

function canary(): { salt: string; set: Set<string> } | undefined {
  if (!current) return undefined;
  const file = canaryFileOf(current.workAbs);
  let mtime = 0;
  try {
    mtime = statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
  if (canaryCache?.file === file && canaryCache.mtime === mtime) return canaryCache;
  const c = readCanary(file);
  if (!c) return undefined;
  canaryCache = { file, mtime, salt: c.salt, set: new Set(c.hashes) };
  return canaryCache;
}

// ---------------------------------------------------------------- patterns

const SECRETS: { what: string; re: RegExp }[] = [
  { what: "a private key", re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g },
  { what: "a JWT token", re: /\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/g },
  { what: "a bearer token", re: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/g },
  { what: "an AWS access key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { what: "a GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g },
  { what: "a Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g },
  { what: "an API key", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/g },
  { what: "a Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { what: "an Azure storage key", re: /\bAccountKey=[A-Za-z0-9+/]{40,}={0,2}/g },
  { what: "a signed access token", re: /\b(?:SharedAccessSignature|SharedAccessKey)=[A-Za-z0-9%+/=]{20,}/g },
  { what: "a password in a connection string", re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:([^\s@/'"]{3,})@/gi },
  { what: "a password in a connection string", re: /;\s*(?:password|pwd)\s*=\s*([^;'"\s]{3,})/gi },
];
/** What a connection string's password is when it is only a placeholder. */
const PLACEHOLDER = /^(\$\{.*\}|\{\{.*\}\}|<.*>|%.*%|\*+|x+|pass(word)?|secret|changeme|your_?password|\.\.\.)$/i;

const EMAIL = /(?<![\w.+-])[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g;
const SAFE_DOMAIN = /(^|\.)(example\.(com|org|net)|test|invalid|localhost|local|example)$/i;
const PHONE = /(?<![\w+])\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]?\d{2,4}){1,4}(?![\w])/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const CARD = /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g;
const GUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** A GUID counts when what comes just before it says it names a login tenant, app, group or person (Entra); other GUIDs are ids of records. */
const IDENTITY_NEAR = /(tenant|client|app(lication)?[\s_-]?id|authority|microsoftonline|login\.windows|group|object[\s_-]?id|\boid\b|\btid\b|audience|\baud\b)[^\n]{0,40}$/i;

function ibanOk(s: string): boolean {
  const t = s.replace(/ /g, "");
  if (t.length < 15 || t.length > 34) return false;
  const r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}
function luhn(s: string): boolean {
  const d = s.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

/** The shape of a value, not the value: `jane@x.com` → `j***@x***`, digits → `#`. */
export function maskShape(kind: EgressKind, v: string): string {
  switch (kind) {
    case "email":
      return `${v[0]}***@${v.slice(v.indexOf("@") + 1)[0] ?? "x"}***`;
    case "guid":
      return v.replace(/[0-9a-f]/gi, "x");
    case "iban":
      return v.slice(0, 2) + v.slice(2).replace(/[A-Z0-9]/g, "#");
    case "phone":
    case "card":
      return v.replace(/\d/g, "#");
    default:
      return `${[...v][0] ?? ""}***`;
  }
}

// ---------------------------------------------------------------- scan

export interface EgressScan {
  hits: EgressHit[];
  /** The text with personal patterns masked (on real data; otherwise the text as it was). */
  text: string;
}

export interface EgressScanOptions {
  real?: boolean;
  allow?: string[];
  canary?: { salt: string; set: Set<string> };
}

const lineAt = (text: string, i: number) => {
  let n = 1;
  for (let k = text.indexOf("\n"); k !== -1 && k < i; k = text.indexOf("\n", k + 1)) n++;
  return n;
};

/** Words and quoted strings of a text, as the canary compares them. */
function* candidates(text: string): Generator<{ v: string; at: number }> {
  for (const m of text.matchAll(/"([^"\\\n]{4,300})"|'([^'\\\n]{4,300})'|`([^`\\\n]{4,300})`/g)) yield { v: m[1] ?? m[2] ?? m[3]!, at: m.index! };
  // cells of a Markdown table and lines of a list are split at their marks too
  const tokens = [...text.matchAll(/[^\s"'`,;()[\]{}<>|=*]+/g)].map((m) => ({ t: m[0].replace(/^[.:!?#-]+|[.:!?]+$/g, ""), at: m.index! })).filter((x) => x.t);
  const width = text.length > 500_000 ? 3 : 6;
  for (let i = 0; i < tokens.length; i++) {
    let v = "";
    for (let k = 0; k < width && i + k < tokens.length; k++) {
      v = k ? `${v} ${tokens[i + k]!.t}` : tokens[i]!.t;
      if (v.length >= 4) yield { v, at: tokens[i]!.at };
    }
  }
}

/** Finds what must not leave in a text; on real data masks the personal patterns. Secrets and canary hits are never masked: they stop the hand-over. */
export function scanOutgoing(text: string, o: EgressScanOptions = {}): EgressScan {
  const allow = (o.allow ?? []).filter(Boolean);
  const allowed = (s: string) => allow.some((a) => s === a || s.includes(a) || a.includes(s));
  const hits: EgressHit[] = [];
  for (const s of SECRETS)
    for (const m of text.matchAll(s.re)) {
      if (m[1] !== undefined && PLACEHOLDER.test(m[1])) continue;
      if (allowed(m[0])) continue;
      hits.push({ kind: "secret", what: s.what, line: lineAt(text, m.index!), shown: s.what });
    }
  if (o.canary?.set.size) {
    const seen = new Set<number>();
    for (const c of candidates(text)) {
      if (seen.has(c.at) || !canaryWorthy(c.v) || allowed(c.v)) continue;
      if (o.canary.set.has(hashOf(o.canary.salt, c.v))) {
        seen.add(c.at);
        hits.push({ kind: "canary", line: lineAt(text, c.at), shown: `${[...c.v][0]}***` });
      }
    }
  }
  const personal: { kind: EgressKind; re: RegExp; ok?: (v: string, m: RegExpMatchArray, before: string) => boolean }[] = [
    { kind: "email", re: EMAIL, ok: (_v, m) => !SAFE_DOMAIN.test(m[1]!) },
    { kind: "iban", re: IBAN, ok: ibanOk },
    { kind: "card", re: CARD, ok: luhn },
    { kind: "phone", re: PHONE, ok: (v) => v.replace(/\D/g, "").length >= 9 },
    { kind: "guid", re: GUID, ok: (v, _m, before) => !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(v) && IDENTITY_NEAR.test(before) },
  ];
  let out = text;
  for (const p of personal) {
    out = out.replace(p.re, (...args) => {
      const v = args[0] as string;
      const at = args[args.length - 2] as number;
      const m = [v, ...args.slice(1, -2)] as unknown as RegExpMatchArray;
      const src = args[args.length - 1] as string;
      if ((p.ok && !p.ok(v, m, src.slice(Math.max(0, at - 60), at))) || allowed(v)) return v;
      hits.push({ kind: p.kind, line: lineAt(out, at), shown: maskShape(p.kind, v) });
      return o.real ? maskShape(p.kind, v) : v;
    });
  }
  return { hits, text: out };
}

// ---------------------------------------------------------------- files

/** Files never quoted to anyone: secrets, keys and saved logins. */
const SECRET_FILE = /(^|\/)(\.env(\..*)?|\.npmrc|\.netrc|\.pgpass|id_(rsa|ed25519|ecdsa)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|appsettings\.[\w.-]*secrets?[\w.-]*\.json|local\.settings\.json)$|\.(pem|key|p12|pfx|jks|keystore)$|(^|\/)\.kbx\//i;
/** Files that hold data rather than code: on real data never quoted (seed rows, fixtures, dumps, exports). */
const DATA_FILE = /(^|\/)(seeds?|seeders?|fixtures?|__fixtures__|testdata|test-data|mocks?|__mocks__|dumps?|backups?|exports?)(\/|$)|\.(sql|csv|tsv|xlsx?|bak|dump|har|sqlite3?|db)$/i;

/** May this repository file (relative path) be quoted in something that leaves the machine? */
export function mayQuote(rel: string, real = !!current?.real): boolean {
  const f = rel.replace(/\\/g, "/");
  if (SECRET_FILE.test(f)) return false;
  return !(real && DATA_FILE.test(f));
}

// ---------------------------------------------------------------- guard and log

const count = (hits: EgressHit[]) => {
  const out: Partial<Record<EgressKind, number>> = {};
  for (const h of hits) out[h.kind] = (out[h.kind] ?? 0) + 1;
  return Object.keys(out).length ? out : undefined;
};

/**
 * Checks text about to leave this machine and logs it. Returns the text to send (personal patterns
 * masked on real data). Throws EgressBlocked, logging the refusal, when it holds a secret or a canary value.
 */
export function guardOutgoing(text: string, meta: EgressMeta): string {
  return guardMany([text], meta)[0]!;
}

/** The same for several texts that go out together (the chapters of one file): one log line. */
export function guardMany(texts: string[], meta: EgressMeta): string[] {
  const o: EgressScanOptions = { real: current?.real, allow: current?.allow, canary: canary() };
  const results = texts.map((t) => scanOutgoing(t, o));
  const hits = results.flatMap((r) => r.hits);
  const stop = hits.filter((h) => BLOCKING.has(h.kind));
  const out = results.map((r) => r.text);
  const joined = out.join("\n");
  const entry: EgressEntry = {
    at: new Date().toISOString(),
    ...meta,
    bytes: Buffer.byteLength(joined, "utf8"),
    sha256: createHash("sha256").update(joined).digest("hex"),
    real: !!current?.real,
  };
  const personal = hits.filter((h) => !BLOCKING.has(h.kind));
  if (personal.length) entry[current?.real ? "masked" : "seen"] = count(personal);
  if (stop.length) entry.blocked = stop.map((h) => ({ kind: h.kind, ...(h.what ? { what: h.what } : {}), line: h.line }));
  logEgress(entry);
  if (stop.length) throw new EgressBlocked(stop, meta);
  return out;
}

/** The same for bytes that cannot be read as text (a picture, a Word file): logged, not scanned. */
export function logBinaryEgress(data: Uint8Array, meta: EgressMeta) {
  logEgress({ at: new Date().toISOString(), ...meta, bytes: data.byteLength, sha256: createHash("sha256").update(data).digest("hex"), real: !!current?.real });
}

function logEgress(e: EgressEntry) {
  if (!current) return;
  const dir = egressDirOf(current.workAbs);
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, `${e.at.slice(0, 10)}.jsonl`), JSON.stringify(e) + "\n", "utf8");
  } catch {
    // a log that cannot be written does not stop the work; the check above still ran
  }
}

/** The log, one day (YYYY-MM-DD) or every day, oldest first. */
export function readEgress(workAbs: string, day?: string): EgressEntry[] {
  const dir = egressDirOf(workAbs);
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f) && (!day || f.startsWith(day)))
    .sort();
  const out: EgressEntry[] = [];
  for (const f of files)
    for (const line of readFileSync(path.join(dir, f), "utf8").split("\n"))
      if (line.trim())
        try {
          out.push(JSON.parse(line) as EgressEntry);
        } catch {
          // a torn last line (the run was stopped while writing): skipped
        }
  return out;
}
