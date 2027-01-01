/**
 * `kbx record`: record a workflow in the running app and turn it into a UserFlow page.
 *
 *   kbx record "Create project" [--role admin] [--url …] [--start "npm start"]
 *   kbx record --list | --import [session…] | --open <session>
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { appLabels, autopilot, browserConfig, loginFileOf, type BrowserSetting, CODE_FILE, codePrints, planGaps, pickBrowser, generateJourneyTests, journeyRunCommand, listSessions, recordSession, reportDirOf, runJourneyTests, sessionSummary, showTrace, startApp, stopApp, waitForUrl, type RecordResult } from "@kbx/discovery";
import { addCanary, canaryFileOf, KbStore } from "@kbx/spec";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { KBX_VERSION } from "./runinfo.js";
import { llmRouter } from "./llm.js";
import { outsideAuthDir, realDataPrelude } from "./privacy.js";

type RoleConf = { name: string; storageState?: string; login?: { path: string; fill: Record<string, string>; submit: string; waitFor?: string } };

/** discovery.options.record, with what it does not say taken from discovery.options.runtime. */
export interface RecordConfig {
  baseUrl?: string;
  start?: string;
  startTimeoutMs?: number;
  path?: string;
  apiOrigins?: string[];
  /** Other sites that are part of the app (opened in the same or a new tab). */
  appOrigins?: string[];
  roles?: RoleConf[];
  /** Recordings folder, relative to the project root (default <workDir>/recordings). */
  dir?: string;
  trace?: boolean;
  har?: boolean;
  video?: boolean;
  screenshots?: boolean;
  /** false: never read what is entered, nor what the API sends and returns. */
  values?: boolean;
  /** What the KB gets of entered values: "masked" (default), "real" (test data only) or "none". */
  valuesInKb?: "masked" | "real" | "none";
  /** Default: only with valuesInKb "real" (screenshots show real data). */
  screenshotsInKb?: boolean;
  maskSelectors?: string[];
  correlateMs?: number;
  settleMs?: number;
  /** Shown only when a page is ready: autopilot and screenshots wait for it. */
  readySelector?: string;
  /** Loading indicators to wait out, besides the usual ones. */
  busySelectors?: string[];
  slowMs?: number;
  /** "msedge", "chrome", "chromium", or settings: name, path, profile, viewport, locale, timezone, proxy, ignoreCertificateErrors, args, slowMo. */
  browser?: BrowserSetting;
  keepBaseUrl?: boolean;
  testEnvironment?: boolean;
  /** Autopilot (kbx record --auto). */
  loginPaths?: string[];
  /** Sites people log in on, besides the known ones (Microsoft, Google, Okta, Auth0 …). */
  loginOrigins?: string[];
  /** What is there only when logged in: a selector ("text=Sign out") or a path ("/home/**"). */
  loggedIn?: string;
  authDir?: string;
  fullPage?: boolean;
  sampleIds?: Record<string, string[]>;
  maxPagesPerModule?: number;
  maxActionsPerPage?: number;
  pageTimeoutMs?: number;
  avoid?: string;
  allowMutations?: boolean;
  /** Changing requests let through all the same (path globs): calls that only read, or keep the login. */
  allowPosts?: string[];
  [k: string]: unknown;
}

/** Every setting record knows: any other name is a typo, said once. */
const RECORD_KEYS = ["baseUrl", "start", "startTimeoutMs", "path", "apiOrigins", "appOrigins", "roles", "dir", "trace", "har", "video", "screenshots", "values", "valuesInKb", "screenshotsInKb", "maskSelectors", "correlateMs", "settleMs", "readySelector", "busySelectors", "slowMs", "browser", "keepBaseUrl", "testEnvironment", "loginPaths", "loginOrigins", "loggedIn", "authDir", "fullPage", "sampleIds", "maxPagesPerModule", "maxActionsPerPage", "pageTimeoutMs", "avoid", "allowMutations", "allowPosts"] as const;
let toldUnknown = false;

/** Names in discovery.options.record that kbx does not know, each with the known name it is closest to. */
export function unknownRecordKeys(rc: Record<string, unknown>): { key: string; meant?: string }[] {
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  return Object.keys(rc)
    .filter((k) => !(RECORD_KEYS as readonly string[]).includes(k))
    .map((key) => {
      const k = squash(key);
      const meant = RECORD_KEYS.find((r) => squash(r) === k) ?? RECORD_KEYS.find((r) => k.length >= 4 && (squash(r).startsWith(k) || k.startsWith(squash(r))));
      return meant ? { key, meant } : { key };
    });
}

export function recordConfig(cfg: ResolvedConfig): RecordConfig & { dirAbs: string; real: boolean; authDirAbs: string; inRepoAuthAbs: string } {
  const opts = cfg.discovery.options as Record<string, Record<string, unknown> | undefined>;
  const rt = (opts.runtime ?? opts["discovery.runtime"] ?? {}) as Record<string, unknown>;
  const rc = (opts.record ?? {}) as RecordConfig;
  const unknown = unknownRecordKeys(rc as Record<string, unknown>);
  if (unknown.length && !toldUnknown) {
    toldUnknown = true;
    for (const u of unknown) console.warn(pc.yellow(`! discovery.options.record.${u.key} is not a kbx setting, so it is not used${u.meant ? `: did you mean ${u.meant}?` : ""}`));
  }
  const auth = rt.auth as Omit<RoleConf, "name"> | undefined;
  const roles = rc.roles ?? (rt.roles as RoleConf[] | undefined) ?? (auth ? [{ name: "user", ...auth }] : undefined);
  const real = cfg.dataMode.real;
  const dirAbs = rc.dir ? path.resolve(cfg.root, rc.dir) : path.join(cfg.workAbs, "recordings");
  const inRepoAuthAbs = path.join(path.dirname(dirAbs), "auth");
  // real data: saved logins (live tokens) outside the repository, unless a folder is set
  const authDirAbs = rc.authDir ? path.resolve(cfg.root, rc.authDir) : real ? outsideAuthDir(cfg) : inRepoAuthAbs;
  if (real && rc.valuesInKb === "real") throw new Error(`discovery.options.record.valuesInKb is "real", but this app holds real data (${cfg.dataMode.why}): the KB would get customers' values. Use "masked" or "none".`);
  return {
    ...rc,
    settleMs: msSetting(rc.settleMs, "settleMs"),
    pageTimeoutMs: msSetting(rc.pageTimeoutMs, "pageTimeoutMs"),
    baseUrl: rc.baseUrl ?? (rt.baseUrl as string | undefined),
    start: rc.start ?? (rt.start as string | undefined),
    startTimeoutMs: rc.startTimeoutMs ?? (rt.startTimeoutMs as number | undefined),
    browser: browserSetting(cfg, rc.browser ?? (rt.browser as BrowserSetting | undefined)),
    testEnvironment: rc.testEnvironment ?? (rt.testEnvironment as boolean | undefined),
    allowMutations: rc.allowMutations ?? (rt.allowMutations as boolean | undefined),
    avoid: rc.avoid,
    roles,
    dirAbs,
    real,
    authDir: authDirAbs,
    authDirAbs,
    inRepoAuthAbs,
    // real data: no raw capture unless a setting asks for it by name
    trace: real ? rc.trace === true : rc.trace,
    har: real ? rc.har === true : rc.har,
    video: real ? rc.video === true : rc.video,
  };
}

/**
 * A time in a setting, in milliseconds: 30000, "30000", "30s", "2m" or "500ms".
 * A bare number under 100 is surely meant as seconds: refused, saying so, rather than waiting a few milliseconds.
 */
export function msSetting(v: unknown, name: string): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m)?\s*$/i.exec(String(v));
  if (!m) throw new Error(`record.${name} must be a time: 30000 (milliseconds) or "30s"; it is ${JSON.stringify(v)}`);
  const n = Number(m[1]);
  const unit = (m[2] ?? "ms").toLowerCase();
  if (!m[2] && n > 0 && n < 100) throw new Error(`record.${name} is in milliseconds: ${n} is ${n} ms. For ${n} seconds write ${n * 1000} or "${n}s"`);
  return Math.round(n * (unit === "m" ? 60_000 : unit === "s" ? 1000 : 1));
}

/** A name stays a name; settings are checked, and folders made absolute. */
const browserSetting = (cfg: ResolvedConfig, b: BrowserSetting | undefined): BrowserSetting | undefined => (b === undefined || typeof b === "string" ? b : browserConfig(b, { root: cfg.root, profileDir: path.join(cfg.workAbs, "browser-profile") }));

/** The discovery options with the journeys plugin pointed at the recordings folder. */
export function withRecordings(cfg: ResolvedConfig): Record<string, unknown> {
  const opts = { ...cfg.discovery.options } as Record<string, unknown>;
  const rc = recordConfig(cfg);
  const j = (opts.journeys ?? {}) as Record<string, unknown>;
  opts.journeys = {
    ...j,
    sessions: (j.sessions as string[] | undefined) ?? [rc.dirAbs],
    traces: (j.traces as string[] | undefined) ?? [path.join(cfg.workAbs, "test-results")],
    ...(rc.valuesInKb !== undefined ? { valuesInKb: rc.valuesInKb } : {}),
    ...(rc.screenshotsInKb !== undefined ? { screenshotsInKb: rc.screenshotsInKb } : {}),
  };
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
/** Writes the composed documents again (kb/_docs and the trees in kb.yaml), from what the KB now holds. */
type DocsWriter = (cfg: ResolvedConfig, store: KbStore) => Promise<void>;
let writeDocs: DocsWriter | undefined;

export function registerRecordCommands(program: Command, importJourneys: Importer, docs?: DocsWriter) {
  writeDocs = docs;
  registerJourneyCommands(program, importJourneys);
  program
    .command("record")
    .alias("watch")
    .description("step 3 (watch is its new name): record a workflow in the running app (visible browser, Start/Stop panel) and turn it into a UserFlow page with timings, diagrams and screenshots")
    .argument("[title...]", 'name of the workflow, e.g. "Create project" (with --auto: the modules to walk, e.g. MOD-projects)')
    .option("--url <baseUrl>", "where the app runs (default: discovery.options.record.baseUrl or runtime.baseUrl)")
    .option("--path <path>", "page to open first (default /)")
    .option("--role <name>", "log in as this role (discovery.options.record.roles or runtime.roles)")
    .option("--start <cmd>", "start the app with this command first, stop it afterwards")
    .option("--no-import", "write the session only; import it later with kbx record --import")
    .option("--no-recheck", "do not judge features and capabilities again against the new session")
    .option("--no-docs", "do not write the documents (kb/_docs) again after the import")
    .option("--no-raw", "keep no trace, HAR, video, real values or API data")
    .option("--list", "list the recorded sessions")
    .option("--import", "import the recorded sessions (all, or the ones named) into the KB, without a browser")
    .option("--open <session>", "open a session's raw trace in the Playwright trace viewer")
    .option("--auto", "autopilot: walk the pages of every module (or the ones named) that no recording shows yet, or whose code changed since; you only log in. One session per module, nothing is changed")
    .option("--full", "with --auto: walk everything again, also pages already recorded and unchanged")
    .option("--dry-run", "with --auto: show what would be walked and why, without a browser")
    .option("--headless", "no visible browser (only useful with a script driving it, or --auto with a saved or configured login)")
    .option("--yes", "record an app that is not on this machine (a shared or production system)")
    .action(async (titleParts: string[], o: { url?: string; path?: string; role?: string; start?: string; import: boolean; raw: boolean; list?: boolean; open?: string; headless?: boolean; yes?: boolean; auto?: boolean; full?: boolean; dryRun?: boolean }) => {
      const cfg = await loadConfig();
      const rc = recordConfig(cfg);
      const store = new KbStore(cfg.kbAbs);
      const imp = process.argv.includes("--import");
      const recording = !o.list && !o.open && !imp && !(o.auto && o.dryRun);
      if (rc.real && recording) realDataPrelude(cfg, { recordings: rc.dirAbs, authDir: rc.authDirAbs, inRepoAuth: rc.inRepoAuthAbs }, (m) => console.log(m));
      // what a session saw is never sent anywhere later (salted hashes only)
      const canary = (values: string[]) => void addCanary(canaryFileOf(cfg.workAbs), values);
      // real data: a recording by hand changes nothing either (Save, Delete … are blocked)
      const blockMutations = rc.real && !(rc.allowMutations && rc.testEnvironment === true);
      // --import and --no-import share commander's "import" key, which leaves it unset: read the flag itself
      const doImport = !process.argv.includes("--no-import");

      if (o.list) return void (await printSessions(rc.dirAbs, store));
      if (o.open) return void (await openTrace(rc.dirAbs, o.open, cfg.repoAbs));
      if (imp && !titleParts.length) return void (await importSessions(cfg, store, importJourneys));
      if (imp) {
        // named sessions only
        const all = await listSessions(rc.dirAbs);
        const picked = titleParts.map((n) => all.find((s) => s.name === n || s.name.includes(n)));
        // a walk comes with the earlier walks of its module: it holds only what they had not
        for (const p of [...picked]) if (p?.session?.mode === "auto") picked.push(...all.filter((s) => s.session?.mode === "auto" && s.session.title === p.session!.title && s.session.role === p.session!.role && !picked.includes(s)));
        const missing = titleParts.filter((_n, i) => !picked[i]);
        if (missing.length) throw new Error(`no session named ${missing.join(", ")} in ${rel(rc.dirAbs)} (kbx record --list)`);
        return void (await importSessions(cfg, store, importJourneys, picked.map((s) => s!.dir)));
      }

      const soleRole = (rc.roles?.length ?? 0) <= 1;
      const walkOptions = {
        modules: titleParts,
        repo: cfg.repoAbs,
        dir: rc.dirAbs,
        sampleIds: rc.sampleIds,
        maxPagesPerModule: rc.maxPagesPerModule,
        maxActionsPerPage: rc.maxActionsPerPage,
        avoid: rc.avoid,
        full: o.full,
        soleRole,
      };
      if (o.auto && o.dryRun) return printPlan(await planGaps({ ...walkOptions, nodes: (await store.loadAll()).nodes, role: o.role ? { name: o.role } : undefined }));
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
            ...walkOptions,
            nodes,
            baseUrl,
            role: role ?? (o.role ? { name: o.role } : undefined),
            authDir: rc.authDir ? path.resolve(cfg.root, rc.authDir) : undefined,
            loginPaths: rc.loginPaths,
            loginOrigins: rc.loginOrigins,
            loggedIn: rc.loggedIn,
            pageTimeoutMs: rc.pageTimeoutMs,
            fullPage: rc.fullPage,
            allowMutations: rc.allowMutations,
            allowPosts: rc.allowPosts,
            testEnvironment: rc.testEnvironment,
            browser: rc.browser,
            headless: o.headless,
            trace: o.raw && rc.trace !== false,
            har: o.raw && rc.har !== false,
            video: o.raw && rc.video !== false,
            details: o.raw && !rc.real,
            values: rc.values,
            screenshots: rc.screenshots,
            maskSelectors: rc.maskSelectors,
            apiOrigins: rc.apiOrigins,
            appOrigins: rc.appOrigins,
            canary,
            correlateMs: rc.correlateMs,
            settleMs: rc.settleMs,
            readySelector: rc.readySelector,
            busySelectors: rc.busySelectors,
            keepBaseUrl: rc.keepBaseUrl,
            kbxVersion: KBX_VERSION,
            signal: stop.signal,
            log: (m) => console.log(pc.dim(`  ${m}`)),
          });
          if (!a.sessions.length && a.stoppedBy === "done") console.log(`${pc.green("✓")} nothing new to record: ${a.covered.length} page(s) recorded already and unchanged ${pc.dim("(--dry-run lists them, --full walks them again)")}`);
          for (const s of a.sessions) {
            console.log(`${pc.green("✓")} ${s.session.title}: ${sessionSummary(s.session)}`);
            for (const u of s.session.unreached ?? []) console.log(pc.yellow(`    ⚠ not reached ${u.path}: ${u.why}`));
          }
          if (a.stoppedBy !== "done") console.log(pc.dim(`  stopped (${a.stoppedBy}): the modules walked so far are kept`));
          if (doImport && a.sessions.length) await importSessions(cfg, store, importJourneys);
          return;
        }
        const { nodes } = await store.loadAll();
        console.log(`${pc.bold("kbx record")} ${title}${role ? pc.dim(` as ${role.name}`) : ""} ${pc.dim(base.origin)}`);
        r = await recordSession({
          title,
          baseUrl,
          path: o.path ?? rc.path,
          role: savedLogin(rc, cfg, role),
          profileOf: rc.roles?.length === 1 ? rc.roles[0]!.name : undefined,
          loginOrigins: rc.loginOrigins,
          repo: cfg.repoAbs,
          dir: rc.dirAbs,
          browser: rc.browser,
          headless: o.headless,
          trace: o.raw && rc.trace !== false,
          har: o.raw && rc.har !== false,
          video: o.raw && rc.video !== false,
          details: o.raw && !rc.real,
          values: rc.values,
          appOrigins: rc.appOrigins,
          canary,
          blockMutations,
          allowPosts: rc.allowPosts,
          knownLabels: appLabels(nodes),
          code: await codePrints(nodes, cfg.repoAbs),
          screenshots: rc.screenshots,
          maskSelectors: rc.maskSelectors,
          apiOrigins: rc.apiOrigins,
          correlateMs: rc.correlateMs,
          settleMs: rc.settleMs,
          readySelector: rc.readySelector,
          busySelectors: rc.busySelectors,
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
      if (r.raw.details) console.log(pc.dim(`  real values and API data: ${rel(r.raw.details)} (this machine only; the KB gets ${rc.valuesInKb === "real" ? "the real values: valuesInKb is \"real\"" : rc.valuesInKb === "none" ? "none of the values" : "masked values and field names"})`));
      const unmatched = r.session.steps.filter((s) => s.kind !== "open" && s.kind !== "see" && !s.target).length;
      if (unmatched) console.log(pc.yellow(`  ⚠ ${unmatched} step(s) on elements with no name, test id or control: they will not link to actions`));
      if (doImport) await importSessions(cfg, store, importJourneys);
      else console.log(pc.dim("  not imported: kbx record --import"));
    });
}

function registerJourneyCommands(program: Command, importJourneys: Importer) {
  const j = program.command("journeys").description("Playwright journey tests for the workflows that change data: generated from the KB, reviewed by you, run with tracing");
  j.command("generate")
    .description("write one Playwright test file per feature (e2e/kbx/<feature>.spec.ts) from what the KB knows; every locator, route, API and message is checked against the KB")
    .argument("[ids...]", "features, flows or modules (default: every feature with screens)")
    .option("--out <dir>", "folder for the tests, relative to the repo", "e2e/kbx")
    .option("--force", "ask again even where the KB did not change (files you edited are still kept)")
    .action(async (ids: string[], o: { out: string; force?: boolean }) => {
      const cfg = await loadConfig();
      const rc = recordConfig(cfg);
      const llm = llmRouter(cfg).for("generate");
      if (!llm) throw new Error("journeys generate needs a model: set llm.routes.generate in kbx.config.json (kbx doctor shows what is set up)");
      if (!(await llm.ping())) throw new Error(`LLM provider "${llm.name}" is not reachable. Run "kbx doctor".`);
      const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
      const r = await generateJourneyTests({ nodes, repo: cfg.repoAbs, outDir: o.out, llm, only: ids, force: o.force, baseUrl: rc.baseUrl, cacheDir: path.join(cfg.workAbs, "journeys", "plans"), progress: (m) => process.stdout.isTTY && process.stdout.write(`\r\x1b[K${pc.dim(m)}`) });
      if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
      for (const w of r.written) {
        console.log(`${pc.green("✓")} ${w.file} ${pc.dim(`${w.tests} test(s) for ${w.feature}`)}`);
        for (const x of w.refused) console.log(pc.yellow(`    ⚠ left out: ${x}`));
      }
      for (const f of r.kept) console.log(`${pc.dim("·")} ${f} ${pc.dim("(edited by you: kept)")}`);
      if (r.current.length) console.log(pc.dim(`${r.current.length} file(s) current`));
      for (const x of r.refused) console.log(`${pc.yellow("⚠")} ${x.feature}: no test written (${x.why})`);
      if (r.skipped.length) console.log(pc.dim(`${r.skipped.length} feature(s) have no screens in the KB: ${r.skipped.slice(0, 5).join(", ")}${r.skipped.length > 5 ? ", …" : ""}`));
      if (r.config) console.log(pc.dim(`wrote ${r.config} (yours from now on)`));
      if (r.written.length) console.log(pc.dim("next: review the tests, then kbx journeys run (needs @playwright/test in the app and a test environment)"));
    });
  j.command("run")
    .description("run the journey tests with tracing against a test environment, then import the runs (timed flows, tests linked to features and criteria)")
    .option("--out <dir>", "folder of the tests, relative to the repo", "e2e/kbx")
    .option("--role <name>", "run as this role (its saved login in .kbx/auth, or its storageState)")
    .option("--url <baseUrl>", "where the app runs")
    .option("--headed", "show the browser")
    .option("--grep <text>", "only tests whose title matches")
    .option("--no-import", "run only; import later with kbx discover -p journeys")
    .option("--no-recheck", "do not judge features and capabilities again against the new runs")
    .option("--no-docs", "do not write the documents (kb/_docs) again after the import")
    .action(async (o: { out: string; role?: string; url?: string; headed?: boolean; grep?: string; import: boolean }) => {
      const cfg = await loadConfig();
      const rc = recordConfig(cfg);
      const baseUrl = o.url ?? rc.baseUrl;
      if (!baseUrl) throw new Error("where does the app run? Pass --url, or set discovery.options.record.baseUrl (or runtime.baseUrl)");
      if (rc.testEnvironment !== true)
        throw new Error(`journey tests create and change data. Run them only against a disposable test environment, and say so with "testEnvironment": true in discovery.options.record (or runtime)`);
      let storageState: string | undefined;
      if (o.role) {
        const role = rc.roles?.find((r) => r.name === o.role);
        const saved = path.join(rc.authDir ? path.resolve(cfg.root, rc.authDir) : path.join(path.dirname(rc.dirAbs), "auth"), `${o.role.replace(/[^\w.-]+/g, "_")}.json`);
        storageState = role?.storageState ? path.resolve(cfg.repoAbs, role.storageState) : existsSync(saved) ? saved : undefined;
        if (!storageState) throw new Error(`no login for ${o.role}: give the role a storageState, or log in once with kbx record --auto --role ${o.role}`);
      }
      const resultsDir = path.join(cfg.workAbs, "test-results");
      const browserPath = typeof rc.browser === "object" ? rc.browser.path : undefined;
      const browser = browserPath ? undefined : await pickBrowser({ browser: rc.browser }, cfg.repoAbs).catch(() => undefined);
      const run = { browserPath, repo: cfg.repoAbs, outDir: o.out, baseUrl, storageState, resultsDir, headed: o.headed, grep: o.grep, browser };
      const c = journeyRunCommand(run);
      console.log(pc.dim(`${c.cmd} ${c.args.join(" ")}`));
      const prints = await codePrints((await store(cfg).loadAll()).nodes, cfg.repoAbs);
      const code = await runJourneyTests(run);
      if (existsSync(resultsDir)) await writeFile(path.join(resultsDir, CODE_FILE), JSON.stringify(prints), "utf8");
      if (code !== 0) {
        console.log(pc.yellow(`⚠ some tests failed (exit ${code}): their traces are imported too, so the flows show where`));
        process.exitCode = code;
      }
      if (o.import) {
        await importJourneys(cfg, store(cfg), ["journeys"], withRecordings(cfg));
        await recheck(cfg, store(cfg), importJourneys);
        if (writeDocs && !process.argv.includes("--no-docs")) await writeDocs(cfg, store(cfg));
      }
      // where people read the results: Playwright's HTML report (with each test's trace), or the studio's Runtime view
      const report = reportDirOf(resultsDir);
      if (existsSync(path.join(report, "index.html"))) console.log(pc.dim(`report: ${rel(path.join(report, "index.html"))} (npx playwright show-report ${rel(report)}, or Runtime in kbx studio)`));
    });
}

/**
 * The login of an earlier walk (kbx record --auto), for a recording by hand: without a role, that of the only
 * role there is (the recording still names none).
 */
function savedLogin(rc: RecordConfig & { dirAbs: string }, cfg: ResolvedConfig, role: RoleConf | undefined) {
  if (role?.storageState || role?.login) return role;
  const name = role?.name ?? (rc.roles?.length === 1 ? rc.roles[0]!.name : undefined);
  const file = loginFileOf({ dir: rc.dirAbs, authDir: rc.authDir ? path.resolve(cfg.root, rc.authDir) : undefined }, name);
  return existsSync(file) ? { ...role, storageState: file } : role;
}

/** kbx record --auto --dry-run */
function printPlan(g: Awaited<ReturnType<typeof planGaps>>) {
  const n = g.todo.reduce((s, m) => s + m.pages.length, 0);
  console.log(n ? `${pc.bold(String(n))} page(s) to walk:` : `${pc.green("✓")} nothing to walk`);
  for (const m of g.todo) {
    console.log(`  ${pc.bold(m.title)}`);
    for (const p of m.pages) console.log(`    ${p.route} ${pc.dim(p.why)}`);
  }
  if (!g.covered.length) return;
  console.log(`${g.covered.length} page(s) recorded already and unchanged:`);
  const by = { person: "recorded by a person", walk: "walked", test: "tested" };
  for (const c of g.covered) console.log(pc.dim(`    ${c.route} ${c.note ? `not reachable: ${c.note}` : by[c.by]} (${c.flow})`));
}

const store = (cfg: ResolvedConfig) => new KbStore(cfg.kbAbs);

async function importSessions(cfg: ResolvedConfig, store: KbStore, run: Importer, only?: string[]) {
  const options = withRecordings(cfg);
  if (only) options.journeys = { ...(options.journeys as object), sessions: only };
  await run(cfg, store, ["journeys"], options);
  await recheck(cfg, store, run);
  // the written documents (screens, capabilities, features, modules) show the new recordings too
  if (writeDocs && !process.argv.includes("--no-docs")) await writeDocs(cfg, store);
  console.log(pc.dim("next: kbx verify (code ↔ recording), kbx studio (the flow page with its diagrams)"));
}

/**
 * New sessions are new evidence: features (merges) and capabilities found earlier are judged again. The model
 * answers come from the cache (sessions are never in a prompt), so this costs no model call unless the code
 * changed. Proposals follow the evidence; approved ones are only flagged. Skipped with --no-recheck.
 */
export async function recheck(cfg: ResolvedConfig, store: KbStore, run: Importer) {
  if (process.argv.includes("--no-recheck")) return;
  const ran = ["features", "modules", "capabilities"].filter((p) => existsSync(path.join(cfg.kbAbs, "_meta", "ledger", `discovery.${p}.json`)));
  if (!ran.length) return;
  console.log(pc.dim(`rechecking ${ran.join(", ")} against the sessions (cached model answers; --no-recheck to skip)`));
  await run(cfg, store, ran, cfg.discovery.options);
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
