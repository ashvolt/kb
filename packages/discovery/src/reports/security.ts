/**
 * The security report: signs of risk in the code and its packages, found on this machine without a
 * model: packages that run scripts when installed, names one letter off a popular package
 * (typosquats), packages from unusual places, obfuscated code, secrets written in the code (shown as
 * file and line, never their value), .env files in git, and endpoints that change data with no access
 * check in their handler. With --online, known vulnerabilities from OSV.dev (public package names and
 * versions only). Results of the company's own scanner can be added (SARIF, npm audit JSON).
 *
 * Not an antivirus and not a penetration test: it points at what a person should look at.
 *
 *   critical  a secret or private key in a file git tracks; an install script that downloads and runs code
 *   high      a typosquat; a package over plain http; obfuscated code that runs a decoded string; an
 *             endpoint that changes data with no access check; a .env file in git; a known vulnerability
 *   medium    install scripts; packages from git or a tarball; a secret in a file git does not track;
 *             long encoded blobs in code
 *   low       other registries; endpoints that read data with no access check
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import fg from "fast-glob";
import { parseAllDocuments } from "yaml";
import type { KbNode } from "@kbx/spec";
import { findingId, rankOf, LEVELS, type Decision, type FindingStatus, type Level } from "./decisions.js";

const run = promisify(execFile);

export type SecurityKind = "secret" | "env-file" | "install-script" | "typosquat" | "source" | "obfuscated" | "no-access-check" | "vulnerability" | "imported";

export interface SecurityFinding {
  id: string;
  kind: SecurityKind;
  level: Level;
  measured: Level;
  title: string;
  /** file:line, package@version or a KB id. Never a secret's value. */
  where: string[];
  why: string;
  fix: string;
  /** imported: the scanner it came from. */
  tool?: string;
  status: FindingStatus;
  note?: string;
  seen: boolean;
}

export interface SecurityReport {
  kbxSecurity: 1;
  generatedAt: string;
  files: number;
  packages: number;
  online: boolean;
  onlineAt?: string;
  imported: string[];
  findings: SecurityFinding[];
  counts: Record<Level, number>;
  notes: string[];
}

export interface ImportedFinding {
  tool: string;
  rule: string;
  level: Level;
  title: string;
  where: string[];
  fix?: string;
}

export interface SecurityOptions {
  repo: string;
  nodes: KbNode[];
  exclude?: string[];
  decisions?: Record<string, Decision>;
  previous?: SecurityReport;
  /** Files git tracks (repo-relative); default: from git. */
  tracked?: Set<string>;
  online?: boolean;
  /** Without online: the last report that asked OSV; its answers are kept. */
  keepOnline?: SecurityReport;
  fetch?: (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** Results of other scanners, already read (readScannerFile). */
  imported?: ImportedFinding[];
  now?: Date;
}

const SOURCE = "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,py,java,kt,cs,go,rb,php,json,yml,yaml,env,properties,xml,ini,toml,sh,ps1,tf,config}";
const ENVS = ["**/.env", "**/.env.*", "**/*.env"];
const BASE_EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.next/**", "**/.nuxt/**", "**/target/**", "**/.venv/**", "**/venv/**", "**/__pycache__/**", "**/coverage/**", "**/.git/**", "**/package-lock.json", "**/pnpm-lock.yaml", "**/yarn.lock", "**/*.min.js", "**/*.map"];
const MAX_FILES = 10_000;
const MAX_BYTES = 1_000_000;

// ---------------------------------------------------------------- secrets

/** What a secret looks like, by kind. Only the kind and the place are ever reported. */
export const SECRET_PATTERNS: { kind: string; re: RegExp; strong: boolean }[] = [
  { kind: "private key", re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/, strong: true },
  { kind: "AWS access key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, strong: true },
  { kind: "GitHub token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/, strong: true },
  { kind: "GitLab token", re: /\bglpat-[A-Za-z0-9_-]{20}\b/, strong: true },
  { kind: "Slack token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/, strong: true },
  { kind: "Stripe live key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/, strong: true },
  { kind: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/, strong: true },
  { kind: "SendGrid key", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/, strong: true },
  { kind: "npm token", re: /\bnpm_[A-Za-z0-9]{36}\b/, strong: true },
  { kind: "Azure storage key", re: /AccountKey=[A-Za-z0-9+/=]{60,}/, strong: true },
  { kind: "OpenAI or Anthropic key", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/, strong: true },
  { kind: "password in a connection string", re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:([^\s@/'"$<>{}]{6,})@[^\s'"]+/i, strong: false },
  { kind: "password or secret in a setting", re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["']([^"'\s$<>{}]{8,})["']/i, strong: false },
];

/** A value that is a placeholder, a variable or an example, not a real secret. */
const PLACEHOLDER = /^(x+|\*+|changeme|change[_-]?me|password\d*|secret|example|test\w*|dummy|sample|placeholder|your[_-].*|<.*>|\$\{.*\}|%.*%|null|undefined|true|false|none|todo|xxx.*|\.\.\.|process\.env.*|env\(.*\)|demo\w*|localhost)$/i;

function looksReal(v: string | undefined): boolean {
  if (!v) return true;
  if (PLACEHOLDER.test(v) || /^(.)\1+$/.test(v)) return false;
  // a real secret mixes kinds of characters
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(v)).length;
  return kinds >= 2 && v.length >= 8;
}

/** Secrets in a text: their kind and line (1-based). Never the value. */
export function findSecrets(text: string): { kind: string; line: number; strong: boolean }[] {
  const out: { kind: string; line: number; strong: boolean }[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.length > 4000) return;
    for (const p of SECRET_PATTERNS) {
      const m = line.match(p.re);
      if (!m) continue;
      if (!p.strong && !looksReal(m[1])) continue;
      out.push({ kind: p.kind, line: i + 1, strong: p.strong });
      break;
    }
  });
  return out;
}

/**
 * The same text with every secret-shaped value replaced by [masked], line for line, so code can be shown to a
 * model or written to the KB. Strong patterns are masked whole; for settings and connection strings only the value.
 */
export function maskSecrets(text: string): string {
  // a key's body spans lines: each of its lines becomes [masked], so line numbers stay
  const keys = text.replace(/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, (m) => m.replace(/[^\r\n]+/g, "[masked]"));
  return keys
    .split(/(\r?\n)/)
    .map((line) => {
      if (line.length > 4000 || /^\r?\n$/.test(line)) return line;
      for (const p of SECRET_PATTERNS) {
        const g = new RegExp(p.re.source, p.re.flags.includes("g") ? p.re.flags : p.re.flags + "g");
        line = line.replace(g, (m: string, v?: unknown) => (p.strong || typeof v !== "string" ? "[masked]" : m.replace(v, "[masked]")));
      }
      return line;
    })
    .join("");
}

// ---------------------------------------------------------------- obfuscation

/** Signs that code hides what it does: a decoded string run as code, long encoded blobs, packed scripts. */
export function obfuscation(text: string): { what: string; line: number; runs: boolean }[] {
  const out: { what: string; line: number; runs: boolean }[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((l, i) => {
    if (/\b(?:eval|Function|setTimeout|setInterval)\s*\(\s*(?:atob|Buffer\.from|unescape|decodeURIComponent|String\.fromCharCode)\s*\(/.test(l) || /\bnew\s+Function\s*\(\s*(?:atob|Buffer\.from)\s*\(/.test(l) || /\bexec\s*\(\s*(?:base64\.b64decode|bytes\.fromhex|zlib\.decompress)/.test(l))
      out.push({ what: "runs a decoded string as code", line: i + 1, runs: true });
    else if (/(?:\\x[0-9a-f]{2}){40,}/i.test(l) || /(?:\\u[0-9a-f]{4}){30,}/i.test(l)) out.push({ what: "a long hex-escaped string", line: i + 1, runs: false });
    else if (/["'`][A-Za-z0-9+/]{400,}={0,2}["'`]/.test(l) && !/data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(l)) out.push({ what: "a long base64 string", line: i + 1, runs: false });
    else if (/\beval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)/.test(l)) out.push({ what: "a packed script (eval(function(p,a,c,k,e…)))", line: i + 1, runs: true });
  });
  return out.slice(0, 10);
}

/** An install script that fetches or runs something from outside. */
const RISKY_SCRIPT = /\b(curl|wget|Invoke-WebRequest|iwr|powershell|bash\s+-c|sh\s+-c|nc\s|ncat|base64\s+-d|eval|https?:\/\/)/i;

// ---------------------------------------------------------------- typosquats

/** Popular package names, the usual targets of names one letter off. */
export const POPULAR_NPM = "react react-dom react-router react-router-dom redux react-redux next vue vuex vue-router nuxt angular @angular/core svelte express koa fastify hapi lodash underscore axios request node-fetch got superagent moment dayjs date-fns luxon chalk commander yargs minimist debug dotenv cross-env rimraf mkdirp glob fast-glob chokidar uuid nanoid classnames clsx typescript webpack vite rollup esbuild babel-core @babel/core eslint prettier jest mocha chai sinon vitest cypress playwright puppeteer jquery bootstrap tailwindcss postcss autoprefixer sass less styled-components emotion mongoose mongodb mysql mysql2 pg sequelize typeorm prisma knex redis ioredis socket.io ws jsonwebtoken bcrypt bcryptjs passport cors helmet body-parser cookie-parser multer morgan winston pino nodemailer stripe aws-sdk firebase graphql apollo-server zod yup joi ajv rxjs immer zustand mobx formik react-hook-form sharp jimp electron discord.js colors coffee-script event-stream eslint-scope ua-parser-js node-ipc core-js tslib inquirer ora semver qs ms bluebird async through2 readable-stream safe-buffer".split(" ");
export const POPULAR_PYPI = "requests urllib3 numpy pandas scipy matplotlib django flask fastapi pydantic sqlalchemy boto3 botocore pytest setuptools pip wheel six python-dateutil pyyaml jinja2 click cryptography pillow beautifulsoup4 lxml selenium scrapy tensorflow torch scikit-learn keras celery redis psycopg2 pymongo gunicorn uvicorn httpx aiohttp openai colorama tqdm".split(" ");

const norm = (s: string) => s.toLowerCase().replace(/[-_.]/g, "");

/** Edit distance of at most 1 (a letter more, less, changed, or two swapped). */
function nearOne(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const d = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (d.length === 1) return true;
    return d.length === 2 && d[1] === d[0]! + 1 && a[d[0]!] === b[d[1]!] && a[d[1]!] === b[d[0]!];
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true;
  return false;
}

/** The popular package a name imitates, if it looks like one: one letter off, or the same with other separators. */
export function typosquatOf(name: string, popular: string[]): string | undefined {
  if (popular.includes(name)) return undefined;
  const bare = name.replace(/^@[^/]+\//, "");
  for (const p of popular) {
    const pb = p.replace(/^@[^/]+\//, "");
    if (pb.length < 5) continue;
    if (norm(bare) === norm(pb) && bare !== pb && !name.startsWith("@types/")) return p;
    if (!name.startsWith("@") && nearOne(bare, pb) && !popular.includes(bare)) return p;
  }
  return undefined;
}

// ---------------------------------------------------------------- lockfiles

interface LockedPackage {
  name: string;
  version: string;
  resolved?: string;
  install?: boolean;
  /** The lockfile it is in. */
  file: string;
}

/** The packages a lockfile installs: package-lock.json, pnpm-lock.yaml, yarn.lock. */
export async function lockedPackages(repo: string, ignore: string[]): Promise<LockedPackage[]> {
  const out: LockedPackage[] = [];
  for (const f of await fg(["**/package-lock.json", "**/npm-shrinkwrap.json"], { cwd: repo, ignore: ignore.filter((g) => !/lock/.test(g)), deep: 4 })) {
    try {
      const j = JSON.parse(await readFile(path.join(repo, f), "utf8")) as { packages?: Record<string, { version?: string; resolved?: string; hasInstallScript?: boolean; link?: boolean; name?: string }> };
      for (const [k, v] of Object.entries(j.packages ?? {})) {
        if (!k || v.link || !k.includes("node_modules/")) continue;
        const name = v.name ?? k.slice(k.lastIndexOf("node_modules/") + "node_modules/".length);
        out.push({ name, version: v.version ?? "?", ...(v.resolved ? { resolved: v.resolved } : {}), ...(v.hasInstallScript ? { install: true } : {}), file: f });
      }
    } catch {
      /* unreadable: skipped */
    }
  }
  for (const f of await fg("**/pnpm-lock.yaml", { cwd: repo, ignore: ignore.filter((g) => !/lock/.test(g)), deep: 4 })) {
    try {
      // newer pnpm writes two documents (its own tools, then the project)
      const docs = parseAllDocuments(await readFile(path.join(repo, f), "utf8"));
      const pkgs: Record<string, { resolution?: { tarball?: string; repo?: string }; requiresBuild?: boolean }> = {};
      for (const d of Array.isArray(docs) ? docs : [docs]) Object.assign(pkgs, ((d as { toJS(): unknown }).toJS() as { packages?: typeof pkgs } | null)?.packages ?? {});
      for (const [k, v] of Object.entries(pkgs)) {
        // "/name@1.2.3", "name@1.2.3", "/@scope/name@1.2.3(peer)"
        const m = k.replace(/^\//, "").replace(/\(.*$/, "").match(/^(@?[^@]+)@(.+)$/);
        if (!m) continue;
        const resolved = v?.resolution?.tarball ?? v?.resolution?.repo;
        out.push({ name: m[1]!, version: m[2]!, ...(resolved ? { resolved } : {}), ...(v?.requiresBuild ? { install: true } : {}), file: f });
      }
    } catch {
      /* unreadable: skipped */
    }
  }
  for (const f of await fg("**/yarn.lock", { cwd: repo, ignore: ignore.filter((g) => !/lock/.test(g)), deep: 4 })) {
    const text = await readFile(path.join(repo, f), "utf8").catch(() => "");
    for (const block of text.split(/\n(?=\S)/)) {
      const head = block.match(/^"?(@?[^@"\s]+)@/);
      const version = block.match(/^\s+version:?\s+"?([^"\s]+)"?/m)?.[1];
      const resolved = block.match(/^\s+resolved:?\s+"?([^"\s#]+)/m)?.[1];
      if (head && version) out.push({ name: head[1]!, version, ...(resolved ? { resolved } : {}), file: f });
    }
  }
  return out;
}

/** git ls-files: the files git tracks, or undefined outside git. */
async function gitTracked(repo: string): Promise<Set<string> | undefined> {
  try {
    const { stdout } = await run("git", ["-C", repo, "ls-files", "-z"], { timeout: 30_000, maxBuffer: 128 * 1024 * 1024 });
    return new Set(stdout.split("\0").filter(Boolean));
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- other scanners

const SARIF_LEVEL: Record<string, Level> = { error: "high", warning: "medium", note: "low", none: "low" };

/** Findings from a scanner's file: SARIF 2.1 (Snyk, Semgrep, CodeQL, Trivy, …) or `npm audit --json`. */
export function readScannerFile(text: string, file: string): ImportedFinding[] {
  const j = JSON.parse(text) as Record<string, unknown>;
  const out: ImportedFinding[] = [];
  if (Array.isArray(j.runs)) {
    for (const r of j.runs as { tool?: { driver?: { name?: string; rules?: { id: string; shortDescription?: { text?: string }; properties?: { "security-severity"?: string }; help?: { text?: string } }[] } }; results?: { ruleId?: string; level?: string; message?: { text?: string }; locations?: { physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } } }[] }[] }[]) {
      const tool = r.tool?.driver?.name ?? path.basename(file);
      const rules = new Map((r.tool?.driver?.rules ?? []).map((x) => [x.id, x]));
      for (const res of r.results ?? []) {
        const rule = rules.get(res.ruleId ?? "");
        const sev = Number(rule?.properties?.["security-severity"]);
        const level: Level = Number.isFinite(sev) && sev > 0 ? (sev >= 9 ? "critical" : sev >= 7 ? "high" : sev >= 4 ? "medium" : "low") : (SARIF_LEVEL[res.level ?? "warning"] ?? "medium");
        const where = (res.locations ?? []).map((l) => `${l.physicalLocation?.artifactLocation?.uri ?? "?"}${l.physicalLocation?.region?.startLine ? `:${l.physicalLocation.region.startLine}` : ""}`).slice(0, 10);
        out.push({ tool, rule: res.ruleId ?? "?", level, title: (rule?.shortDescription?.text ?? res.message?.text ?? res.ruleId ?? "finding").slice(0, 200), where, ...(rule?.help?.text ? { fix: rule.help.text.slice(0, 300) } : {}) });
      }
    }
    return out;
  }
  if (j.vulnerabilities && typeof j.vulnerabilities === "object") {
    const sev: Record<string, Level> = { critical: "critical", high: "high", moderate: "medium", low: "low", info: "low" };
    for (const [name, v] of Object.entries(j.vulnerabilities as Record<string, { severity?: string; range?: string; fixAvailable?: unknown; via?: unknown[] }>)) {
      const titles = (v.via ?? []).filter((x): x is { title?: string } => typeof x === "object" && !!x).map((x) => x.title).filter(Boolean);
      out.push({ tool: "npm audit", rule: name, level: sev[v.severity ?? "moderate"] ?? "medium", title: `${name} ${v.range ?? ""}: ${titles[0] ?? "a known vulnerability"}`.slice(0, 200), where: [name], ...(v.fixAvailable ? { fix: "npm audit fix, or upgrade as the advisory says" } : {}) });
    }
    return out;
  }
  throw new Error(`${file}: not a SARIF file or npm audit JSON`);
}

// ---------------------------------------------------------------- the report

interface Draft extends Omit<SecurityFinding, "id" | "level" | "status" | "seen" | "note"> {
  key: string;
  online?: true;
}

export async function securityReport(o: SecurityOptions): Promise<SecurityReport> {
  const ignore = [...BASE_EXCLUDE, ...(o.exclude ?? [])];
  const notes: string[] = [];
  const drafts = new Map<string, Draft>();
  const add = (d: Draft) => drafts.set(d.key, d);
  const tracked = o.tracked ?? (await gitTracked(o.repo));
  if (!tracked) notes.push("not a git repository: secrets are ranked as if every file were committed");
  const isTracked = (f: string) => !tracked || tracked.has(f);

  // ---- files: secrets and obfuscation
  const files = (await fg([SOURCE, ...ENVS], { cwd: o.repo, ignore, onlyFiles: true, dot: true })).sort();
  if (files.length > MAX_FILES) notes.push(`${files.length} files: the first ${MAX_FILES} were read`);
  let read = 0;
  for (const f of files.slice(0, MAX_FILES)) {
    const st = await stat(path.join(o.repo, f)).catch(() => undefined);
    if (!st || st.size > MAX_BYTES) continue;
    const text = await readFile(path.join(o.repo, f), "utf8").catch(() => "");
    if (!text || text.includes("\0")) continue;
    read++;
    const env = /(^|\/)\.env(\.|$)|\.env$/.test(f) && !/\.(example|sample|template|dist)$/.test(f);
    if (env && tracked?.has(f))
      add({ key: `env|${f}`, kind: "env-file", measured: "high", title: `${f} is in git`, where: [f], why: "a .env file holds the settings of one machine, often passwords and keys; in git, everyone with the repository has them", fix: `remove it from git (git rm --cached ${f}), add it to .gitignore, change the passwords and keys it held, and commit a ${f}.example without values` });
    // tests and example files hold made-up values, as a rule
    const test = /(^|\/)(test|tests|__tests__|spec|fixtures?|e2e|mocks?)\//.test(f) || /\.(test|spec)\./.test(f) || /\.(example|sample|template|dist)$|example/i.test(f);
    for (const s of findSecrets(text)) {
      const strong = s.strong && !test;
      const level: Level = strong && isTracked(f) ? "critical" : strong ? "medium" : test ? "low" : isTracked(f) ? "medium" : "low";
      add({ key: `secret|${f}|${s.line}|${s.kind}`, kind: "secret", measured: level, title: `${s.kind} written in ${f}:${s.line}`, where: [`${f}:${s.line}`], why: isTracked(f) ? "anyone who can read the repository, or a copy of it, can use it" : "it is on this machine, not in git; it may still be copied or shared", fix: "move it to an environment variable or a secret store, and change it: once written in a file, treat it as known" });
    }
    if (/\.(m?[jt]sx?|cjs|py|sh|ps1)$/.test(f) && !/\.min\.|[-.]bundle\.|vendor/.test(f))
      for (const x of obfuscation(text)) add({ key: `obf|${f}|${x.line}`, kind: "obfuscated", measured: x.runs ? "high" : "medium", title: `${f}:${x.line} ${x.what}`, where: [`${f}:${x.line}`], why: x.runs ? "code that decodes a string and runs it hides what it does; malware works this way" : "encoded data in code can hide a payload; it is often a harmless embedded file", fix: x.runs ? "find out who wrote it and what it decodes to; remove it unless it is understood" : "check what it is; keep real data in its own file" });
  }

  // ---- packages
  const locked = await lockedPackages(o.repo, ignore);
  const declared = new Map<string, string[]>();
  for (const f of await fg("**/package.json", { cwd: o.repo, ignore, deep: 6 })) {
    try {
      const j = JSON.parse(await readFile(path.join(o.repo, f), "utf8")) as Record<string, Record<string, string> | undefined>;
      for (const sec of ["dependencies", "devDependencies", "optionalDependencies"])
        for (const [name, range] of Object.entries(j[sec] ?? {})) {
          (declared.get(name) ?? declared.set(name, []).get(name)!).push(f);
          const squat = typosquatOf(name, POPULAR_NPM);
          if (squat) add({ key: `squat|${name}`, kind: "typosquat", measured: "high", title: `${name} looks like ${squat} with a letter changed (${f})`, where: [`${name}@${range}`, f], why: "attackers publish packages one letter off popular ones; installing one runs their code", fix: `check that ${name} is the package you meant (its page, its authors, its downloads); if you meant ${squat}, replace it` });
          if (/^http:\/\//.test(range)) add({ key: `src|${name}|${range}`, kind: "source", measured: "high", title: `${name} comes over plain http (${f})`, where: [`${name}@${range}`, f], why: "anyone on the network can replace what is downloaded", fix: "use the registry, or https with a fixed checksum" });
          else if (/^(git\+|git:|github:|gitlab:|bitbucket:|https?:\/\/.+\.(tgz|tar\.gz)|[\w-]+\/[\w.-]+(#.*)?$)/.test(range)) add({ key: `src|${name}|${range}`, kind: "source", measured: /#[0-9a-f]{40}$/.test(range) ? "low" : "medium", title: `${name} comes from ${range.split("#")[0]} (${f})`, where: [`${name}@${range}`, f], why: "a package from a repository or a tarball skips the registry's checks; a branch name can change under you", fix: "use the registry version, or pin the exact commit" });
        }
    } catch {
      /* not JSON */
    }
  }
  for (const f of await fg("**/requirements*.txt", { cwd: o.repo, ignore, deep: 4 })) {
    const text = await readFile(path.join(o.repo, f), "utf8").catch(() => "");
    for (const line of text.split(/\r?\n/)) {
      const l = line.trim();
      if (!l || l.startsWith("#")) continue;
      const name = l.match(/^([A-Za-z0-9._-]+)/)?.[1];
      if (name && !/^(-|git\+|http)/.test(l)) {
        const squat = typosquatOf(name.toLowerCase(), POPULAR_PYPI);
        if (squat) add({ key: `squat|py|${name}`, kind: "typosquat", measured: "high", title: `${name} looks like ${squat} with a letter changed (${f})`, where: [name, f], why: "attackers publish packages one letter off popular ones; installing one runs their code", fix: `check that ${name} is the package you meant; if you meant ${squat}, replace it` });
      }
      if (/^(git\+|https?:\/\/|-e\s+git)/.test(l)) add({ key: `src|py|${l}`, kind: "source", measured: /^http:/.test(l) ? "high" : "medium", title: `a package from ${l.replace(/#.*$/, "").slice(0, 80)} (${f})`, where: [f], why: "a package from a repository or a URL skips the index's checks", fix: "use the package index version, or pin the exact commit and a hash" });
    }
  }
  const npmrc = existsSync(path.join(o.repo, ".npmrc")) ? await readFile(path.join(o.repo, ".npmrc"), "utf8").catch(() => "") : "";
  const ownRegistries = [...npmrc.matchAll(/registry\s*=\s*(https?:\/\/[^\s]+)/g)].map((m) => new URL(m[1]!).host);
  const hosts = new Map<string, string[]>();
  for (const p of locked) {
    if (!p.resolved || !/^https?:/.test(p.resolved)) continue;
    const host = new URL(p.resolved).host;
    if (host === "registry.npmjs.org" || host === "registry.yarnpkg.com" || ownRegistries.includes(host)) continue;
    (hosts.get(host) ?? hosts.set(host, []).get(host)!).push(`${p.name}@${p.version}`);
    if (p.resolved.startsWith("http:")) add({ key: `src|lock|${p.name}`, kind: "source", measured: "high", title: `${p.name}@${p.version} is downloaded over plain http (${p.file})`, where: [`${p.name}@${p.version}`, p.file], why: "anyone on the network can replace what is downloaded", fix: "download it over https" });
  }
  for (const [host, ps] of hosts) add({ key: `host|${host}`, kind: "source", measured: "low", title: `${ps.length} package(s) come from ${host}`, where: ps.slice(0, 10), why: "packages from a registry other than npm's: fine when it is your company's, worth knowing when it is not", fix: `if ${host} is your company's registry, add it to .npmrc (registry=…) and this goes away; if not, find out why` });

  // install scripts: from the lockfile, or from the installed package itself (newer pnpm lockfiles no longer say)
  const installedJson = (p: LockedPackage) => {
    const root = path.join(o.repo, path.dirname(p.file), "node_modules");
    const pnpm = path.join(root, ".pnpm", `${p.name.replace("/", "+")}@${p.version.replace(/\(.*$/, "")}`, "node_modules", p.name, "package.json");
    return [pnpm, path.join(root, p.name, "package.json")].find((x) => existsSync(x));
  };
  const seenInstall = new Set<string>();
  for (const p of locked) {
    if (seenInstall.has(p.name)) continue;
    const pj = installedJson(p);
    let scripts = "";
    if (!p.install && pj) {
      try {
        const s = (JSON.parse(await readFile(pj, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
        if (["preinstall", "install", "postinstall"].some((k) => s[k])) p.install = true;
      } catch {
        /* unreadable */
      }
    }
    if (!p.install) continue;
    seenInstall.add(p.name);
    if (pj) {
      try {
        const s = (JSON.parse(await readFile(pj, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
        scripts = ["preinstall", "install", "postinstall"].map((k) => s[k]).filter(Boolean).join(" && ");
      } catch {
        /* unreadable */
      }
    }
    const risky = RISKY_SCRIPT.test(scripts);
    add({ key: `install|${p.name}`, kind: "install-script", measured: risky ? "critical" : "medium", title: `${p.name}@${p.version} runs a script when installed${risky ? " that downloads or runs something from outside" : ""}`, where: [`${p.name}@${p.version}`, ...(scripts ? [`script: ${scripts.slice(0, 160)}`] : [])], why: risky ? "an install script that fetches or runs code from outside is how supply-chain malware starts" : "it runs code on every machine that installs the app (often to build a native part: usually fine, worth knowing)", fix: risky ? "read the script and the package's recent releases before installing again; pin a known-good version" : "keep the list short; npm install --ignore-scripts shows what breaks without them" });
  }
  if (!locked.length && declared.size) notes.push("no lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock): install scripts and download sources were not checked");

  // ---- endpoints that change data with no access check in their handler
  const eps = o.nodes.filter((n) => n.fm.type === "Endpoint" && n.fm.status !== "deprecated");
  const checked = eps.filter((n) => Array.isArray(n.fm.attrs.auth) && (n.fm.attrs.auth as unknown[]).length);
  if (eps.length && checked.length) {
    for (const n of eps) {
      if (checked.includes(n)) continue;
      const method = String(n.fm.attrs.method ?? "").toUpperCase();
      const p = String(n.fm.attrs.path ?? "");
      if (/(^|\/)auth(\/|$)|login|signin|signup|register|logout|forgot|reset|verify|confirm|health|status|ping|metrics|webhook|callback|oauth|\.well-known|public|csrf|session$/i.test(p)) continue;
      const changes = ["POST", "PUT", "PATCH", "DELETE", "ANY", "ALL"].includes(method);
      add({ key: `access|${n.fm.id}`, kind: "no-access-check", measured: changes ? "high" : "low", title: `${n.fm.title}: no access check found in its handler`, where: [n.fm.id, ...(n.fm.evidence.code ?? []).slice(0, 2)], why: `${checked.length} of ${eps.length} endpoints check who calls them in their own code; this one does not${changes ? ", and it changes data" : ""}. A check in a middleware or router is not seen by the scan`, fix: "check who is calling before doing anything (the same check the other endpoints use), or confirm a middleware does and accept this finding" });
    }
  } else if (eps.length) notes.push("access checks: the scan found none in any endpoint's handler (they may be in a middleware or router), so endpoints were not judged one by one");

  // ---- online: known vulnerabilities (OSV.dev), public packages and versions only
  let onlineAt: string | undefined;
  if (o.online) {
    const pub = locked.filter((p) => p.version !== "?" && (!p.name.startsWith("@") || p.resolved?.startsWith("https://registry.npmjs.org/")));
    const unique = [...new Map(pub.map((p) => [`${p.name}@${p.version}`, p])).values()].slice(0, 3000);
    if (!locked.length) notes.push("online: no lockfile, so there are no exact versions to ask about");
    const f = o.fetch ?? ((u: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => fetch(u, { ...init, signal: AbortSignal.timeout(20_000) }));
    let failed = 0;
    for (let i = 0; i < unique.length; i += 500) {
      const batch = unique.slice(i, i + 500);
      try {
        const r = await f("https://api.osv.dev/v1/querybatch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ queries: batch.map((p) => ({ package: { name: p.name, ecosystem: "npm" }, version: p.version })) }) });
        if (!r.ok) {
          failed += batch.length;
          continue;
        }
        const j = (await r.json()) as { results?: { vulns?: { id: string }[] }[] };
        (j.results ?? []).forEach((res, k) => {
          const ids = (res.vulns ?? []).map((v) => v.id);
          if (!ids.length) return;
          const p = batch[k]!;
          add({ key: `vuln|${p.name}@${p.version}`, online: true, kind: "vulnerability", measured: "high", title: `${p.name}@${p.version} has ${ids.length} known vulnerabilit${ids.length === 1 ? "y" : "ies"}`, where: [`${p.name}@${p.version}`, ...ids.slice(0, 8)], why: "published advisories (OSV.dev) list this version as vulnerable", fix: `upgrade ${p.name} to a version the advisories mark as fixed (https://osv.dev/list?q=${encodeURIComponent(p.name)})` });
        });
      } catch {
        failed += batch.length;
      }
    }
    if (failed) notes.push(`online: ${failed} package version(s) could not be asked about`);
    onlineAt = (o.now ?? new Date()).toISOString().slice(0, 10);
  } else if (o.keepOnline) {
    onlineAt = o.keepOnline.onlineAt;
    notes.push(`known vulnerabilities as OSV.dev said on ${onlineAt ?? "an earlier run"}: kbx security --online asks again`);
  } else notes.push("known vulnerabilities were not checked: kbx security --online asks OSV.dev (public package names and versions only), or import your scanner's results with --import");

  // ---- other scanners
  for (const x of o.imported ?? []) add({ key: `imp|${x.tool}|${x.rule}|${x.where.join(",")}`, kind: "imported", tool: x.tool, measured: x.level, title: `${x.tool}: ${x.title}`, where: x.where, why: `reported by ${x.tool} (${x.rule})`, fix: x.fix ?? `see ${x.tool}'s advice for ${x.rule}` });

  // ---- decisions
  const decisions = o.decisions ?? {};
  const findings: SecurityFinding[] = [...drafts.values()].map(({ key, online, ...d }) => {
    const id = findingId("SEC", key);
    const dec = decisions[id];
    return { id, ...d, level: dec?.level ?? d.measured, status: dec?.status ?? "open", ...(dec?.note ? { note: dec.note } : {}), seen: true, ...(online ? { online } : {}) } as SecurityFinding;
  });
  const have = new Set(findings.map((f) => f.id));
  for (const f of o.keepOnline?.findings ?? [])
    if (f.seen && f.kind === "vulnerability" && !have.has(f.id)) findings.push({ ...f, level: decisions[f.id]?.level ?? f.measured, status: decisions[f.id]?.status ?? "open" }), have.add(f.id);
  for (const f of o.previous?.findings ?? []) if (!have.has(f.id) && decisions[f.id]) findings.push({ ...f, level: decisions[f.id]!.level ?? f.measured, status: decisions[f.id]!.status ?? f.status, seen: false });
  findings.sort((a, b) => Number(b.seen) - Number(a.seen) || rankOf(a.level) - rankOf(b.level) || a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
  const counts = { critical: 0, high: 0, medium: 0, low: 0 } as Record<Level, number>;
  for (const f of findings) if (f.seen && f.status !== "fixed" && f.status !== "ignored") counts[f.level]++;
  return { kbxSecurity: 1, generatedAt: (o.now ?? new Date()).toISOString(), files: read, packages: new Set([...declared.keys(), ...locked.map((p) => p.name)]).size, online: !!o.online || !!o.keepOnline, ...(onlineAt ? { onlineAt } : {}), imported: [...new Set((o.imported ?? []).map((x) => x.tool))], findings, counts, notes };
}

// ---------------------------------------------------------------- pages

const KIND_TITLE: Record<SecurityKind, string> = { secret: "Secret in a file", "env-file": ".env file in git", "install-script": "Install script", typosquat: "Name like a popular package", source: "Unusual download source", obfuscated: "Obfuscated code", "no-access-check": "No access check", vulnerability: "Known vulnerability", imported: "From another scanner" };

export function securityMarkdown(r: SecurityReport): string {
  const L: string[] = [];
  L.push("# Security report", "");
  L.push("> **On this machine only.** This report stays in `.kbx/reports` and is not committed: it lists where problems are. Secrets are shown as their kind, file and line, never their value. It is not an antivirus and not a penetration test; it points at what a person should look at.", "");
  L.push(`Read ${r.files} files and ${r.packages} packages, without a model${r.online ? `; known vulnerabilities from OSV.dev (${r.onlineAt ?? "earlier"})` : " and without the network"}${r.imported.length ? `; with results from ${r.imported.join(", ")}` : ""}. Levels: **critical**, a secret in a file git tracks, or an install script that downloads and runs code; **high**, a name one letter off a popular package, a download over plain http, code that runs a decoded string, an endpoint that changes data without an access check, a .env file in git, a known vulnerability; **medium**, install scripts, packages from git or a tarball, a secret in a file git does not track, long encoded strings; **low**, other registries, endpoints that read data without an access check.`, "");
  L.push(`| Critical | High | Medium | Low |`, `|---|---|---|---|`, `| ${r.counts.critical} | ${r.counts.high} | ${r.counts.medium} | ${r.counts.low} |`, "");
  for (const n of r.notes) L.push(`- ${n}`);
  if (r.notes.length) L.push("");
  const open = r.findings.filter((f) => f.seen);
  for (const level of LEVELS) {
    const fs = open.filter((f) => f.level === level);
    if (!fs.length) continue;
    L.push(`## ${level[0]!.toUpperCase()}${level.slice(1)} (${fs.length})`, "");
    for (const f of fs) {
      L.push(`### ${f.id}: ${f.title}`, "");
      L.push(`- **Kind:** ${KIND_TITLE[f.kind]} · **status:** ${f.status}${f.note ? `: ${f.note}` : ""}${f.level !== f.measured ? ` (level set by a person; measured: ${f.measured})` : ""}`);
      L.push(`- **Why it matters:** ${f.why}`);
      L.push(`- **Suggested fix:** ${f.fix}`);
      if (f.where.length) L.push(`- **Where:** ${f.where.map((w) => `\`${w.replace(/`/g, "'")}\``).join(", ")}`);
      L.push("");
    }
  }
  const gone = r.findings.filter((f) => !f.seen);
  if (gone.length) {
    L.push("## Not found any more", "");
    for (const f of gone) L.push(`- ${f.id}: ${f.title} (${f.status})`);
    L.push("");
  }
  L.push("To change a finding: `kbx security set <id> --status accepted|fixed|ignored|open --level … --note \"why\"` (kept in `kb/_reports/decisions.json`, by id only).", "");
  return L.join("\n");
}

/** What may go into the KB and the documents: how many findings of each level and kind, nothing more. */
export function securitySummary(r: SecurityReport): { kbxSecuritySummary: 1; generatedAt: string; counts: Record<Level, number>; byKind: Record<string, number>; online: boolean; imported: string[] } {
  const byKind: Record<string, number> = {};
  for (const f of r.findings) if (f.seen && f.status !== "fixed" && f.status !== "ignored") byKind[f.kind] = (byKind[f.kind] ?? 0) + 1;
  return { kbxSecuritySummary: 1, generatedAt: r.generatedAt, counts: r.counts, byKind, online: r.online, imported: r.imported };
}
