import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_LLM_CONFIG, LlmConfigSchema, resolveLlmConfig, type LlmConfig } from "@kbx/llm";
import { setEgress } from "@kbx/spec";

/** Tool configuration (how to run kbx on this repo). The KB's own manifest is kb/kb.yaml. */
export const CONFIG_FILE = "kbx.config.json";

export const ConfigSchema = z.object({
  /** Repository to analyse, relative to this file. */
  repo: z.string().default("."),
  /** KB root, relative to this file. Commit it. */
  kbDir: z.string().default("kb"),
  /** Caches and raw artefacts. Do not commit. */
  workDir: z.string().default(".kbx"),
  discovery: z
    .object({
      /** Built-in short names ("static"), npm packages, or ./local/paths.js; run in order. */
      plugins: z.array(z.string()).default(["static"]),
      /** Per-plugin options, keyed by short name or producer id. */
      options: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
    })
    .default({ plugins: ["static"], options: {} }),
  llm: LlmConfigSchema.default(DEFAULT_LLM_CONFIG),
  /**
   * "real": the app holds real customer data (a copy of production). Raw capture is off, recordings block
   * changes, saved logins stay outside the repo for 8 hours, and personal data is masked in all that leaves.
   * Left out: "real" when the app is not on this machine or logs in with Microsoft, else "test".
   */
  data: z.enum(["real", "test"]).optional(),
  /** What may leave this machine as it is, and how long raw recordings are kept. */
  privacy: z
    .object({
      /** Text that is the app's own and safe to share (a support address, a public id): never masked or stopped. */
      allow: z.array(z.string()).default([]),
      /** Days screenshots and raw files of recordings are kept on real data (kbx privacy purge). Default 7. */
      keepRawDays: z.number().positive().optional(),
    })
    .strict()
    .optional(),
  /** Spec-first workflow: where pull requests go. Tokens come from environment variables, never from this file. */
  flow: z
    .object({
      host: z
        .object({
          kind: z.enum(["auto", "github", "gitlab", "azure", "bitbucket", "git"]).default("auto"),
          apiUrl: z.string().optional(),
          tokenEnv: z.string().optional(),
          remote: z.string().default("origin"),
        })
        .default({ kind: "auto", remote: "origin" }),
      /** Push branches and open pull requests (false: local commits only). */
      push: z.boolean().default(true),
    })
    .default({ host: { kind: "auto", remote: "origin" }, push: true }),
  /** Targets of the speed report (kbx sla); anything left out keeps its default. */
  sla: z
    .object({
      /** An API call answers within this many ms (default 1000). An NFR linked to the endpoint wins. */
      apiMs: z.number().positive().optional(),
      /** A screen is ready this many ms after a step (default 2000). */
      screenMs: z.number().positive().optional(),
      /** "Close to the target" (low) from this share of it (default 0.8). */
      closeRatio: z.number().min(0).max(1).optional(),
      /** Layout shift from which the screen moves noticeably (default 0.1). */
      shift: z.number().positive().optional(),
      /** Long tasks in one step from which the page's script counts as a cause, in ms (default 300). */
      longTaskMs: z.number().positive().optional(),
    })
    .strict()
    .optional(),
  /** Building work items from context packs. */
  agent: z
    .object({
      /** "builtin" (the `code` LLM route), a preset ("claude-code", "aider"), or a name in `builders`. */
      builder: z.string().default("builtin"),
      /** Custom command-line builders, or overrides of the presets. */
      builders: z
        .record(
          z.string(),
          z.object({
            command: z.string(),
            args: z.array(z.string()).default([]),
            stdin: z.boolean().default(false),
            /** Does this tool keep code on this machine? Cloud builders need --allow-cloud while llm.localOnly is true. */
            local: z.boolean().default(false),
            timeoutMs: z.number().optional(),
          }),
        )
        .default({}),
      /** Commands that must pass after each attempt (e.g. "npm test"). */
      checks: z.array(z.string()).default([]),
      /** Commands the built-in builder may run itself (default: the checks). */
      commands: z.array(z.string()).optional(),
      maxAttempts: z.number().int().min(1).default(3),
      maxTurns: z.number().int().min(1).default(30),
      /** After each attempt, rediscover with these plugins and verify the spec nodes ([] to skip). */
      verifyWith: z.array(z.string()).default(["static"]),
    })
    .default({ builder: "builtin", builders: {}, checks: [], maxAttempts: 3, maxTurns: 30, verifyWith: ["static"] }),
  /** Issue trackers that mirror the KB's work items. Sending items there is opt-in: nothing is exported until a tracker is configured. */
  export: z
    .object({
      /** Named trackers, e.g. { "jira": { "kind": "jira", "url": "https://acme.atlassian.net", "project": "SHOP" } }. */
      trackers: z
        .record(
          z.string(),
          z.object({ kind: z.enum(["jira", "azure", "linear", "github"]), tokenEnv: z.string().optional() }).loose(),
        )
        .default({}),
      /** Web URL of the KB folder, for links back to the pages (default: derived from the git remote). */
      kbUrl: z.string().optional(),
      /** How much of each page to send: full page, its summary, or the title only. */
      body: z.enum(["full", "summary", "title"]).default("full"),
      /** Publish the KB's pages and composed documents to Confluence (`kbx export confluence`). Opt-in. */
      confluence: z
        .object({
          baseUrl: z.string(),
          space: z.string(),
          parentId: z.string().optional(),
          rootTitle: z.string().optional(),
          docs: z.boolean().optional(),
          work: z.boolean().optional(),
          types: z.array(z.string()).optional(),
          /** Diagrams: a picture with its Mermaid code folded under it (default), the picture, the code, or a Mermaid app's macro. */
          diagrams: z.enum(["picture+code", "picture", "code", "macro"]).optional(),
          /** With diagrams: "macro": the macro name of the Mermaid app installed in your Confluence. */
          mermaidMacro: z.string().regex(/^[A-Za-z0-9_.:-]+$/).optional(),
          tokenEnv: z.string().optional(),
          userEnv: z.string().optional(),
        })
        .optional(),
    })
    .default({ trackers: {}, body: "full" }),
});
export type KbxConfig = z.infer<typeof ConfigSchema>;

export interface ResolvedConfig extends KbxConfig {
  root: string;
  repoAbs: string;
  kbAbs: string;
  workAbs: string;
  /** The LLM settings this run uses: the chosen profile laid over the base (see resolveLlmConfig). */
  llm: LlmConfig & { activeProfile?: string };
  /** Real customer data or test data, and why kbx thinks so. */
  dataMode: { real: boolean; why: string };
}

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0|[\w-]+\.localhost)$/i;
const MICROSOFT_LOGIN = /login\.microsoftonline\.(com|us)|login\.microsoft\.com|login\.windows\.net|b2clogin\.com|ciamlogin\.com/i;

/** Real data or not: the "data" setting, else where the app runs and how people log in. */
export function dataModeOf(cfg: Pick<KbxConfig, "data" | "discovery">, text = ""): { real: boolean; why: string } {
  if (cfg.data) return { real: cfg.data === "real", why: `"data": "${cfg.data}" in ${CONFIG_FILE}` };
  const opts = cfg.discovery.options as Record<string, Record<string, unknown> | undefined>;
  for (const k of ["record", "runtime", "discovery.runtime"]) {
    const u = opts[k]?.baseUrl;
    if (typeof u !== "string") continue;
    try {
      const h = new URL(u).hostname;
      if (!LOCAL_HOST.test(h)) return { real: true, why: `the app runs at ${h}, not on this machine (set "data": "test" if it only holds test data)` };
    } catch {
      // a base URL that is not one is reported where it is used
    }
  }
  if (MICROSOFT_LOGIN.test(text)) return { real: true, why: `people log in with Microsoft (set "data": "test" if the app only holds test data)` };
  return { real: false, why: "the app runs on this machine" };
}

export function findConfigRoot(start = process.cwd()): string | undefined {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, CONFIG_FILE))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Names written twice in one object of a JSON text, by their path ("discovery.options.record").
 * JSON keeps the last one without a word: half a setting block is then lost.
 */
const toldTwice = new Set<string>();
export function duplicateKeys(text: string): string[] {
  const out: string[] = [];
  const stack: { keys: Set<string>; path: string; key?: string; array: boolean }[] = [];
  let i = 0;
  const readString = () => {
    let s = "";
    for (i++; i < text.length && text[i] !== '"'; i++) s += text[i] === "\\" ? text[++i] : text[i];
    i++;
    return s;
  };
  while (i < text.length) {
    const c = text[i];
    const top = stack[stack.length - 1];
    if (c === '"') {
      const s = readString();
      let j = i;
      while (/\s/.test(text[j] ?? "")) j++;
      if (top && !top.array && text[j] === ":") {
        if (top.keys.has(s)) out.push(top.path ? `${top.path}.${s}` : s);
        top.keys.add(s);
        top.key = s;
      }
      continue;
    }
    if (c === "{" || c === "[") {
      const parent = top && !top.array && top.key !== undefined ? (top.path ? `${top.path}.${top.key}` : top.key) : (top?.path ?? "");
      stack.push({ keys: new Set(), path: parent, array: c === "[" });
    } else if (c === "}" || c === "]") stack.pop();
    i++;
  }
  return out;
}

export async function loadConfig(start = process.cwd()): Promise<ResolvedConfig> {
  const root = findConfigRoot(start);
  if (!root) throw new Error(`No ${CONFIG_FILE} found. Run "kbx init" first.`);
  const text = await readFile(path.join(root, CONFIG_FILE), "utf8");
  for (const d of duplicateKeys(text)) if (!toldTwice.has(d)) toldTwice.add(d), console.warn(`! ${CONFIG_FILE}: "${d.split(".").pop()}" is written twice in ${d.includes(".") ? d.slice(0, d.lastIndexOf(".")) : "the file"}; only the last one is used. Put both into one.`);
  const cfg = ConfigSchema.parse(JSON.parse(text));
  const workAbs = path.resolve(root, cfg.workDir);
  const dataMode = dataModeOf(cfg, text);
  // everything that leaves this machine from here on is checked and logged (kbx privacy log)
  setEgress({ workAbs, real: dataMode.real, allow: cfg.privacy?.allow ?? [] });
  // --llm <profile> (copied to KBX_LLM before any command runs) or KBX_LLM picks the profile
  const llm = resolveLlmConfig(cfg.llm, process.env.KBX_LLM?.trim() || undefined);
  // --kiro-model / --kiro-critic-model (copied to KBX_KIRO_MODEL / KBX_KIRO_CRITIC_MODEL): the Kiro model for this run
  const kiroModel = process.env.KBX_KIRO_MODEL?.trim() || undefined;
  const criticModel = process.env.KBX_KIRO_CRITIC_MODEL?.trim() || undefined;
  const critic = llm.routes.critique;
  // command-line models run in their own folder, away from the code
  const providers = Object.fromEntries(
    Object.entries(llm.providers).map(([name, p]) => {
      if (p.kind !== "kiro" && p.kind !== "command") return [name, p];
      const cwd = p.cwd ? path.resolve(root, p.cwd) : path.join(workAbs, p.kind === "kiro" ? "kiro" : "command");
      if (p.kind === "command") return [name, { ...p, cwd }];
      const model = (name === critic && criticModel) || kiroModel || p.model;
      return [name, { ...p, cwd, ...(model ? { model } : {}) }];
    }),
  );
  return { ...cfg, llm: { ...llm, providers }, root, repoAbs: path.resolve(root, cfg.repo), kbAbs: path.resolve(root, cfg.kbDir), workAbs, dataMode };
}

export async function writeConfig(dir: string, cfg: KbxConfig): Promise<string> {
  const file = path.join(dir, CONFIG_FILE);
  await writeFile(file, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  return file;
}
