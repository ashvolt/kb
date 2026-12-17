/**
 * `kbx record`: record a workflow in the running app and turn it into a UserFlow page.
 *
 *   kbx record "Create project" [--role admin] [--url …] [--start "npm start"]
 *   kbx record --list | --import [session…] | --open <session>
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { autopilot, listSessions, recordSession, sessionSummary, showTrace, startApp, stopApp, waitForUrl, type RecordResult } from "@kbx/discovery";
import { KbStore } from "@kbx/spec";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { KBX_VERSION } from "./runinfo.js";

type RoleConf = { name: string; storageState?: string; login?: { path: string; fill: Record<string, string>; submit: string; waitFor?: string } };

/** discovery.options.record, with what it does not say taken from discovery.options.runtime. */
export interface RecordConfig {
  baseUrl?: string;
  start?: string;
  startTimeoutMs?: number;
  path?: string;
  apiOrigins?: string[];
  roles?: RoleConf[];
  /** Recordings folder, relative to the project root (default <workDir>/recordings). */
  dir?: string;
  trace?: boolean;
  har?: boolean;
  video?: boolean;
  screenshots?: boolean;
  screenshotsInKb?: boolean;
  maskSelectors?: string[];
  correlateMs?: number;
  settleMs?: number;
  slowMs?: number;
  browser?: string;
  keepBaseUrl?: boolean;
  testEnvironment?: boolean;
  /** Autopilot (kbx record --auto). */
  loginPaths?: string[];
  authDir?: string;
  fullPage?: boolean;
  sampleIds?: Record<string, string[]>;
  maxPagesPerModule?: number;
  maxActionsPerPage?: number;
  pageTimeoutMs?: number;
  avoid?: string;
  allowMutations?: boolean;
  [k: string]: unknown;
}

export function recordConfig(cfg: ResolvedConfig): RecordConfig & { dirAbs: string } {
  const opts = cfg.discovery.options as Record<string, Record<string, unknown> | undefined>;
  const rt = (opts.runtime ?? opts["discovery.runtime"] ?? {}) as Record<string, unknown>;
  const rc = (opts.record ?? {}) as RecordConfig;
  const auth = rt.auth as Omit<RoleConf, "name"> | undefined;
  const roles = rc.roles ?? (rt.roles as RoleConf[] | undefined) ?? (auth ? [{ name: "user", ...auth }] : undefined);
  return {
    ...rc,
    baseUrl: rc.baseUrl ?? (rt.baseUrl as string | undefined),
    start: rc.start ?? (rt.start as string | undefined),
    startTimeoutMs: rc.startTimeoutMs ?? (rt.startTimeoutMs as number | undefined),
    browser: rc.browser ?? (rt.browser as string | undefined),
    testEnvironment: rc.testEnvironment ?? (rt.testEnvironment as boolean | undefined),
    allowMutations: rc.allowMutations ?? (rt.allowMutations as boolean | undefined),
    avoid: rc.avoid,
    roles,
    dirAbs: rc.dir ? path.resolve(cfg.root, rc.dir) : path.join(cfg.workAbs, "recordings"),
  };
}

/** The discovery options with the journeys plugin pointed at the recordings folder. */
export function withRecordings(cfg: ResolvedConfig): Record<string, unknown> {
  const opts = { ...cfg.discovery.options } as Record<string, unknown>;
  const rc = recordConfig(cfg);
  const j = (opts.journeys ?? {}) as Record<string, unknown>;
  opts.journeys = { ...j, sessions: (j.sessions as string[] | undefined) ?? [rc.dirAbs], ...(rc.screenshotsInKb === false ? { screenshotsInKb: false } : {}) };
  return opts;
}

/** Raw recording files (anything under a session's raw/) that git tracks. */
export function trackedRawRecordings(cfg: ResolvedConfig): string[] {
  const dir = recordConfig(cfg).dirAbs;
  const r = spawnSync("git", ["ls-files", "--", dir], { cwd: cfg.root, encoding: "utf8" });
  if (r.status !== 0) return [];
  return r.stdout.split("\n").map((l) => l.trim()).filter((l) => /(^|\/)raw\//.test(l));
}

const isLocal = (u: URL) => /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i.test(u.hostname);

type Importer = (cfg: ResolvedConfig, store: KbStore, plugins: string[], options?: Record<string, unknown>) => Promise<unknown>;

export function registerRecordCommands(program: Command, importJourneys: Importer) {
  program
    .command("record")
    .description("record a workflow in the running app (visible browser, Start/Stop panel) and turn it into a UserFlow page with timings, diagrams and screenshots")
    .argument("[title...]", 'name of the workflow, e.g. "Create project" (with --auto: the modules to walk, e.g. MOD-projects)')
    .option("--url <baseUrl>", "where the app runs (default: discovery.options.record.baseUrl or runtime.baseUrl)")
    .option("--path <path>", "page to open first (default /)")
    .option("--role <name>", "log in as this role (discovery.options.record.roles or runtime.roles)")
    .option("--start <cmd>", "start the app with this command first, stop it afterwards")
    .option("--no-import", "write the session only; import it later with kbx record --import")
    .option("--no-raw", "keep no trace, HAR or video")
    .option("--list", "list the recorded sessions")
    .option("--import", "import the recorded sessions (all, or the ones named) into the KB, without a browser")
    .option("--open <session>", "open a session's raw trace in the Playwright trace viewer")
    .option("--auto", "autopilot: walk every module of the KB (or the ones named) by itself; you only log in. One session per module, nothing is changed")
    .option("--headless", "no visible browser (only useful with a script driving it, or --auto with a saved or configured login)")
    .option("--yes", "record an app that is not on this machine (a shared or production system)")
    .action(async (titleParts: string[], o: { url?: string; path?: string; role?: string; start?: string; import: boolean; raw: boolean; list?: boolean; open?: string; headless?: boolean; yes?: boolean; auto?: boolean }) => {
      const cfg = await loadConfig();
      const rc = recordConfig(cfg);
      const store = new KbStore(cfg.kbAbs);
      const imp = process.argv.includes("--import");

      if (o.list) return void (await printSessions(rc.dirAbs, store));
      if (o.open) return void (await openTrace(rc.dirAbs, o.open, cfg.repoAbs));
      if (imp && !titleParts.length) return void (await importSessions(cfg, store, importJourneys));
      if (imp) {
        // named sessions only
        const all = await listSessions(rc.dirAbs);
        const picked = titleParts.map((n) => all.find((s) => s.name === n || s.name.includes(n)));
        const missing = titleParts.filter((_n, i) => !picked[i]);
        if (missing.length) throw new Error(`no session named ${missing.join(", ")} in ${rel(rc.dirAbs)} (kbx record --list)`);
        return void (await importSessions(cfg, store, importJourneys, picked.map((s) => s!.dir)));
      }

      const title = o.auto ? "autopilot" : titleParts.join(" ").trim();
      if (!title) throw new Error('name the workflow: kbx record "Create project" (or walk every module: kbx record --auto)');
      const baseUrl = o.url ?? rc.baseUrl;
      if (!baseUrl) throw new Error("where does the app run? Pass --url http://localhost:4200, or set discovery.options.record.baseUrl (or runtime.baseUrl) in kbx.config.json");
      const base = new URL(baseUrl);
      if (!isLocal(base) && !rc.testEnvironment && !o.yes)
        throw new Error(`${base.origin} is not on this machine. Recording a shared system captures its screens; use test accounts, then run again with --yes (or set "testEnvironment": true)`);
      const role = o.role ? rc.roles?.find((r) => r.name === o.role) : undefined;
      if (o.role && !role) throw new Error(`no role "${o.role}" in discovery.options.record.roles or runtime.roles${rc.roles?.length ? ` (there are: ${rc.roles.map((r) => r.name).join(", ")})` : ""}`);

      const start = o.start ?? rc.start;
      const app = start ? await startApp(start, cfg.repoAbs, base, rc.startTimeoutMs ?? 120_000, (m) => console.log(pc.dim(m))) : undefined;
      const stop = new AbortController();
      const onInt = () => {
        if (stop.signal.aborted) process.exit(130);
        console.log(pc.dim("\nstopping: writing what was recorded (Ctrl+C again to quit at once)"));
        stop.abort();
      };
      process.on("SIGINT", onInt);
      let r: RecordResult;
      try {
        if (!app)
          await waitForUrl(base, 5_000).catch(() => {
            throw new Error(`nothing answers at ${base.href}. Start the app first, or pass --start "npm start" (or set record.start).`);
          });
        if (o.auto) {
          console.log(`${pc.bold("kbx record --auto")}${titleParts.length ? ` ${titleParts.join(" ")}` : " every module"}${role ? pc.dim(` as ${role.name}`) : ""} ${pc.dim(base.origin)}`);
          const { nodes } = await store.loadAll();
          const a = await autopilot({
            nodes,
            modules: titleParts,
            baseUrl,
            role: role ?? (o.role ? { name: o.role } : undefined),
            repo: cfg.repoAbs,
            dir: rc.dirAbs,
            authDir: rc.authDir ? path.resolve(cfg.root, rc.authDir) : undefined,
            loginPaths: rc.loginPaths,
            sampleIds: rc.sampleIds,
            maxPagesPerModule: rc.maxPagesPerModule,
            maxActionsPerPage: rc.maxActionsPerPage,
            pageTimeoutMs: rc.pageTimeoutMs,
            fullPage: rc.fullPage,
            avoid: rc.avoid,
            allowMutations: rc.allowMutations,
            testEnvironment: rc.testEnvironment,
            browser: rc.browser,
            headless: o.headless,
            trace: o.raw && rc.trace !== false,
            har: o.raw && rc.har !== false,
            video: o.raw && rc.video !== false,
            screenshots: rc.screenshots,
            maskSelectors: rc.maskSelectors,
            apiOrigins: rc.apiOrigins,
            correlateMs: rc.correlateMs,
            settleMs: rc.settleMs,
            keepBaseUrl: rc.keepBaseUrl,
            kbxVersion: KBX_VERSION,
            signal: stop.signal,
            log: (m) => console.log(pc.dim(`  ${m}`)),
          });
          for (const s of a.sessions) {
            console.log(`${pc.green("✓")} ${s.session.title}: ${sessionSummary(s.session)}`);
            for (const u of s.session.unreached ?? []) console.log(pc.yellow(`    ⚠ not reached ${u.path}: ${u.why}`));
          }
          if (a.stoppedBy !== "done") console.log(pc.dim(`  stopped (${a.stoppedBy}): the modules walked so far are kept`));
          if (o.import && a.sessions.length) await importSessions(cfg, store, importJourneys);
          return;
        }
        console.log(`${pc.bold("kbx record")} ${title}${role ? pc.dim(` as ${role.name}`) : ""} ${pc.dim(base.origin)}`);
        r = await recordSession({
          title,
          baseUrl,
          path: o.path ?? rc.path,
          role: role ?? (o.role ? { name: o.role } : undefined),
          repo: cfg.repoAbs,
          dir: rc.dirAbs,
          browser: rc.browser,
          headless: o.headless,
          trace: o.raw && rc.trace !== false,
          har: o.raw && rc.har !== false,
          video: o.raw && rc.video !== false,
          screenshots: rc.screenshots,
          maskSelectors: rc.maskSelectors,
          apiOrigins: rc.apiOrigins,
          correlateMs: rc.correlateMs,
          settleMs: rc.settleMs,
          keepBaseUrl: rc.keepBaseUrl,
          kbxVersion: KBX_VERSION,
          signal: stop.signal,
          log: (m) => console.log(pc.dim(`  ${m}`)),
        });
      } finally {
        process.off("SIGINT", onInt);
        if (app) stopApp(app);
      }
      console.log(`${pc.green("✓")} recorded: ${sessionSummary(r.session)}`);
      console.log(pc.dim(`  session: ${rel(r.file)}${r.raw.trace ? ` · raw trace: ${rel(r.raw.trace)}` : ""}`));
      const unmatched = r.session.steps.filter((s) => s.kind !== "open" && s.kind !== "see" && !s.target).length;
      if (unmatched) console.log(pc.yellow(`  ⚠ ${unmatched} step(s) on elements with no name, test id or control: they will not link to actions`));
      if (o.import) await importSessions(cfg, store, importJourneys);
      else console.log(pc.dim("  not imported: kbx record --import"));
    });
}

async function importSessions(cfg: ResolvedConfig, store: KbStore, run: Importer, only?: string[]) {
  const options = withRecordings(cfg);
  if (only) options.journeys = { ...(options.journeys as object), sessions: only };
  await run(cfg, store, ["journeys"], options);
  console.log(pc.dim("next: kbx verify (code ↔ recording), kbx studio (the flow page with its diagrams)"));
}

async function printSessions(dir: string, store: KbStore) {
  const all = await listSessions(dir);
  if (!all.length) return console.log(pc.dim(`no sessions in ${rel(dir)}. Record one: kbx record "Create project"`));
  const { nodes } = await store.loadAll();
  const flows = nodes.filter((n) => n.fm.type === "UserFlow");
  for (const s of all) {
    if (!s.session) {
      console.log(`${pc.red("✗")} ${s.name} ${pc.dim(s.error ?? "")}`);
      continue;
    }
    const flow = flows.find((f) => (f.fm.evidence.runtime ?? []).some((e) => e.includes(s.name)));
    const raw = [s.raw.trace ? "trace" : "", s.raw.har ? "har" : "", s.raw.video ? "video" : ""].filter(Boolean).join(",");
    console.log(
      `${flow ? pc.green("●") : pc.yellow("○")} ${pc.bold(s.name)} ${s.session.title}${s.session.role ? pc.dim(` as ${s.session.role}`) : ""} ${pc.dim(`· ${s.session.mode} · ${sessionSummary(s.session)}${raw ? ` · raw: ${raw}` : ""}`)}${flow ? pc.dim(` → ${flow.fm.id}`) : pc.dim(" (not imported)")}`,
    );
  }
}

async function openTrace(dir: string, name: string, repo: string) {
  const all = await listSessions(dir);
  const s = all.find((x) => x.name === name) ?? all.find((x) => x.name.includes(name));
  if (!s) throw new Error(`no session named ${name} in ${rel(dir)} (kbx record --list)`);
  const trace = path.join(s.dir, "raw", "trace.zip");
  if (!existsSync(trace)) throw new Error(`${s.name} has no raw trace (recorded with --no-raw or trace: false)`);
  console.log(pc.dim(`opening ${rel(trace)} in the Playwright trace viewer…`));
  const child = await showTrace(trace, repo);
  await new Promise((r) => child.once("exit", r));
}

const rel = (p: string) => path.relative(process.cwd(), p) || ".";
