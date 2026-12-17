/**
 * `kbx record`: a person walks a workflow in a visible browser and kbx writes a scrubbed session.
 *
 * Nothing is captured before Start. Logging in happens before recording, in its own browser context,
 * and only the resulting cookies (storage state) are carried over, so no typed credential ends up in
 * the trace, HAR or session. Raw artefacts (trace, HAR, video) stay in the session's `raw/` folder,
 * which is never imported into the KB.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, BrowserContext, Page, Request } from "playwright-core";
import { launch, loadPlaywright, login, NEEDS_PLAYWRIGHT, type RoleLogin } from "../runtime/plugin.js";
import { injectScript, RECORD_BINDING, STATE_BINDING } from "./inject.js";
import { buildSession, newSessionDir, writeSession, type RawCall, type RawEvent, type RecordedSession } from "./session.js";

export interface RecordOptions {
  title: string;
  baseUrl: string;
  /** Path to open first (default "/"). */
  path?: string;
  role?: { name?: string } & RoleLogin;
  /** Repository root: storage state paths are relative to it. */
  repo: string;
  /** Recordings folder (default .kbx/recordings). */
  dir: string;
  browser?: string;
  /** Default false: a person drives it. Tests and CI drive it headless. */
  headless?: boolean;
  /** Raw artefacts, local only (default on). */
  trace?: boolean;
  har?: boolean;
  video?: boolean;
  screenshots?: boolean;
  maskSelectors?: string[];
  apiOrigins?: string[];
  correlateMs?: number;
  settleMs?: number;
  keepBaseUrl?: boolean;
  kbxVersion?: string;
  mode?: RecordedSession["mode"];
  /** Show the floating panel (default true). */
  panel?: boolean;
  log?: (m: string) => void;
  /**
   * Drive the session from code instead of waiting for the person: the autopilot and tests. Recording
   * stops when it returns (or earlier, from the panel).
   */
  drive?: (c: RecorderControl) => Promise<void>;
  /** Stop when aborted (Ctrl+C): what was recorded so far is written. */
  signal?: AbortSignal;
  /** Extra fields for the session (autopilot: module, unreached). Read when the session is written. */
  extra?: Pick<RecordedSession, "module" | "unreached">;
  /** A browser that is already running (the autopilot walks several modules in one window). Not closed. */
  launched?: Browser;
  /** Block POST/PUT/PATCH/DELETE (recorded as failed "blocked"): the autopilot never changes data. */
  blockMutations?: boolean;
  /** Screenshots of the whole page instead of the viewport. */
  fullPage?: boolean;
}

export interface RecorderControl {
  page: Page;
  context: BrowserContext;
  start(): Promise<void>;
  stop(): Promise<void>;
  pause(): void;
  resume(): void;
  mark(label: string): void;
  /** Show a message in the panel (autopilot: "Log in as admin, then press Continue"). */
  say(message?: string): void;
  /** Wait until the page has no API call in flight for a moment (capped at settleMs). */
  settle(): Promise<void>;
  /** The person pressed "Skip page" since the last call (autopilot). */
  takeSkip(): boolean;
  /** Paused from the panel: the autopilot waits. */
  readonly paused: boolean;
  readonly recording: boolean;
}

export interface RecordResult {
  session: RecordedSession;
  dir: string;
  file: string;
  raw: { trace?: string; har?: string; video?: string };
  /** What ended it: the panel's Stop, the window closing, Ctrl+C, or the driver finishing. */
  stoppedBy: "panel" | "closed" | "signal" | "done";
}

const API_TYPES = /^(fetch|xhr|eventsource)$/;
const SHOT_AFTER = new Set(["click", "submit", "select", "check", "route"]);

export async function recordSession(o: RecordOptions): Promise<RecordResult> {
  const log = o.log ?? (() => {});
  if (!(await loadPlaywright([o.repo]))) throw new Error(NEEDS_PLAYWRIGHT);
  const base = new URL(o.baseUrl);
  const sdir = newSessionDir(o.dir, o.title);
  const rawDir = path.join(sdir, "raw");
  await mkdir(path.join(sdir, "shots"), { recursive: true });
  const keepRaw = { trace: o.trace !== false, har: o.har !== false, video: o.video !== false };
  if (keepRaw.har || keepRaw.video || keepRaw.trace) await mkdir(rawDir, { recursive: true });

  const browser: Browser = o.launched ?? (await launch({ browser: o.browser, headless: o.headless ?? false }, log, o.repo));
  let context: BrowserContext | undefined;
  try {
    // ---- log in first, in a context of its own: only its cookies move on
    let storageState: string | Awaited<ReturnType<BrowserContext["storageState"]>> | undefined = o.role?.storageState ? path.resolve(o.repo, o.role.storageState) : undefined;
    if (o.role?.login) {
      const lc = await browser.newContext({ storageState: typeof storageState === "string" ? storageState : undefined });
      try {
        log(`logging in${o.role.name ? ` as ${o.role.name}` : ""}`);
        await login(lc, base, o.role.login);
        storageState = await lc.storageState();
      } finally {
        await lc.close().catch(() => {});
      }
    }

    context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState,
      ...(keepRaw.har ? { recordHar: { path: path.join(rawDir, "session.har"), content: "omit" as const } } : {}),
      ...(keepRaw.video ? { recordVideo: { dir: rawDir, size: { width: 1280, height: 800 } } } : {}),
    });

    // ---- state
    const events: RawEvent[] = [];
    const calls: RawCall[] = [];
    const marks: { t: number; label: string }[] = [];
    const shots = new Map<number, string>();
    let recording = false;
    let paused = false;
    let startedAt = 0;
    let stoppedAt = 0;
    let message: string | undefined;
    let skip = false;
    let stoppedBy: RecordResult["stoppedBy"] = "done";
    let stopResolve!: () => void;
    const stopped = new Promise<void>((r) => (stopResolve = r));
    const inflight = new Set<Request>();
    const started = new Map<Request, RawCall>();
    let lastNetwork = Date.now();
    let shooting: Promise<void> = Promise.resolve();
    let page!: Page;

    const steps = () => events.length;
    const stateOf = () => ({ recording, paused, steps: steps(), calls: calls.filter((c) => c.t >= startedAt).length, startedAt, message });

    const settle = async () => {
      const cap = Date.now() + (o.settleMs ?? 2000);
      while (Date.now() < cap) {
        if (![...inflight].some((r) => API_TYPES.test(r.resourceType())) && Date.now() - lastNetwork >= 300) return;
        await new Promise((r) => setTimeout(r, 100));
      }
    };
    const shoot = (index: number) => {
      if (o.screenshots === false) return;
      shooting = shooting.then(async () => {
        await settle();
        if (!recording || page.isClosed()) return;
        const rel = `shots/${String(shots.size + 1).padStart(3, "0")}.jpg`;
        try {
          const mask = (o.maskSelectors ?? ["input[type=password]", "[data-sensitive]"]).map((s) => page.locator(s));
          const buf = await page.screenshot({ type: "jpeg", quality: 70, animations: "disabled", mask, timeout: 5_000, fullPage: !!o.fullPage, style: "kbx-recorder,kbx-login-prompt{visibility:hidden!important}" });
          await writeFile(path.join(sdir, rel), buf);
          shots.set(index, rel);
        } catch {
          /* page navigated away or closed mid-shot: no screenshot for this step */
        }
      });
    };

    const start = async () => {
      if (recording) return;
      recording = true;
      paused = false;
      startedAt = Date.now();
      message = undefined;
      if (keepRaw.trace) await context!.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
      // the screen the session starts on
      const p = page.isClosed() ? undefined : new URL(page.url()).pathname;
      if (p) {
        events.push({ kind: "route", t: startedAt, path: p, title: await page.title().catch(() => undefined) });
        shoot(events.length - 1);
      }
      log("recording");
    };
    const stop = async () => {
      if (!recording || stoppedAt) return void stopResolve();
      stoppedAt = Date.now();
      stopResolve();
    };

    await context.exposeBinding(RECORD_BINDING, async (_src, input: unknown) => {
      const ev = input as Omit<RawEvent, "kind"> & { kind: RawEvent["kind"] | "control"; action?: string; label?: string };
      if (ev?.kind === "control") {
        if (ev.action === "start") await start();
        else if (ev.action === "stop") {
          stoppedBy = "panel";
          await stop();
        }
        else if (ev.action === "pause") paused = !paused;
        else if (ev.action === "resume") paused = false;
        else if (ev.action === "skip") skip = true;
        else if (ev.action === "mark" && ev.label && recording) marks.push({ t: Date.now(), label: String(ev.label).slice(0, 120) });
        return stateOf();
      }
      if (!recording || paused || stoppedAt) return;
      if (!ev || typeof ev.t !== "number") return;
      // the page's clock and ours can differ by a few ms: never before Start
      events.push({ ...(ev as RawEvent), t: Math.max(ev.t, startedAt) });
      if (SHOT_AFTER.has(ev.kind)) shoot(events.length - 1);
      return undefined;
    });
    await context.exposeBinding(STATE_BINDING, () => stateOf());
    await context.addInitScript({ content: injectScript({ panel: o.panel !== false, title: `kbx · ${o.title}`, mode: o.mode === "manual" || !o.drive ? "manual" : "auto" }) });
    if (o.blockMutations)
      await context.route("**/*", (route) => (["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.continue() : route.abort("blockedbyclient")));

    // ---- network (only while recording; bodies and headers are never read)
    context.on("request", (r) => {
      lastNetwork = Date.now();
      inflight.add(r);
      // before Start, calls are kept only to recognise polling (never written); paused: nothing
      if (paused || stoppedAt || (!recording && calls.length > 2000)) return;
      const c: RawCall = { method: r.method(), url: r.url(), resourceType: r.resourceType(), t: Date.now() };
      started.set(r, c);
      calls.push(c);
    });
    const done = (r: Request, failed?: string) => {
      lastNetwork = Date.now();
      inflight.delete(r);
      const c = started.get(r);
      if (!c) return;
      started.delete(r);
      const tm = r.timing();
      c.durationMs = tm.responseEnd > 0 ? tm.responseEnd : Date.now() - c.t;
      if (failed) c.failed = failed;
    };
    context.on("requestfinished", (r) => {
      void r
        .response()
        .then((res) => {
          const c = started.get(r);
          if (c && res) c.status = res.status();
        })
        .catch(() => {})
        .finally(() => done(r));
    });
    context.on("requestfailed", (r) => done(r, r.failure()?.errorText ?? "failed"));

    page = await context.newPage();
    // full page loads report their route from the init script as well; popups are followed the same way
    const closed = () => {
      if (context && context.pages().length === 0 && !stoppedAt) {
        stoppedBy = "closed";
        void stop();
      }
    };
    context.on("page", (p) => p.on("close", closed));
    page.on("close", closed);
    const onDisconnect = () => {
      stoppedBy = "closed";
      void stop();
    };
    browser.once("disconnected", onDisconnect);
    o.signal?.addEventListener(
      "abort",
      () => {
        stoppedBy = "signal";
        void stop();
      },
      { once: true },
    );

    await page.goto(new URL(o.path ?? "/", base).href, { waitUntil: "domcontentloaded", timeout: 60_000 });
    log(o.drive ? "driving the session" : "browser open: press Start in the kbx panel (bottom right), walk the workflow, then press Stop or close the window");

    const control: RecorderControl = {
      page,
      context,
      start,
      stop,
      pause: () => void (paused = true),
      resume: () => void (paused = false),
      mark: (label) => void (recording && marks.push({ t: Date.now(), label })),
      say: (m) => void (message = m),
      settle,
      takeSkip: () => {
        const s = skip;
        skip = false;
        return s;
      },
      get paused() {
        return paused;
      },
      get recording() {
        return recording && !stoppedAt;
      },
    };
    if (o.drive) {
      await Promise.race([o.drive(control), stopped]);
      if (!stoppedAt) {
        await settle();
        await stop();
      }
    } else await stopped;
    if (!stoppedAt) stoppedAt = Date.now();
    await shooting.catch(() => {});

    const raw: RecordResult["raw"] = {};
    if (keepRaw.trace && startedAt) {
      const file = path.join(rawDir, "trace.zip");
      await context.tracing.stop({ path: file }).then(() => (raw.trace = file), () => {});
    }
    const video = page.video();
    browser.off("disconnected", onDisconnect);
    await context.close().catch(() => {});
    context = undefined;
    if (keepRaw.har) raw.har = path.join(rawDir, "session.har");
    if (video) raw.video = await video.path().catch(() => undefined);

    if (!startedAt) {
      // Start was never pressed: nothing to keep
      await rm(sdir, { recursive: true, force: true });
      throw new Error("nothing recorded: Start was not pressed before the window closed");
    }
    const session = buildSession({
      title: o.title,
      mode: o.mode ?? (o.drive ? "auto" : "manual"),
      role: o.role?.name,
      baseUrl: o.baseUrl,
      apiOrigins: o.apiOrigins,
      startedAt,
      stoppedAt,
      events,
      calls,
      marks,
      shots,
      correlateMs: o.correlateMs,
      kbxVersion: o.kbxVersion,
      keepBaseUrl: o.keepBaseUrl,
      ...o.extra,
    });
    // screenshots no step points at (a duplicate route report) are removed
    const used = new Set(session.steps.map((s) => s.shot).filter(Boolean));
    for (const rel of shots.values()) if (!used.has(rel)) await rm(path.join(sdir, rel), { force: true });
    const file = await writeSession(sdir, session);
    return { session, dir: sdir, file, raw, stoppedBy };
  } finally {
    await context?.close().catch(() => {});
    if (!o.launched) await browser.close().catch(() => {});
  }
}

/** One line about a session, for the terminal. */
export function sessionSummary(s: RecordedSession): string {
  const calls = s.steps.flatMap((x) => x.calls ?? []);
  const slow = [...calls].sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))[0];
  const sec = Math.round(s.durationMs / 1000);
  return [
    `${s.steps.length} steps`,
    `${calls.length} calls`,
    s.background.length ? `${s.background.reduce((n, b) => n + b.count, 0)} background calls` : "",
    `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`,
    slow?.durationMs !== undefined ? `slowest ${slow.method} ${slow.path} ${slow.durationMs} ms` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Open a trace in the Playwright trace viewer (the playwright-core CLI that ships with kbx).
 * Returns the child process; it runs until the viewer is closed.
 */
export async function showTrace(traceFile: string, repo: string) {
  const { createRequire } = await import("node:module");
  const { existsSync, readFileSync } = await import("node:fs");
  const { spawn } = await import("node:child_process");
  let cli: string | undefined;
  for (const from of [import.meta.url, path.join(path.resolve(repo), "noop.js"), path.join(process.cwd(), "noop.js")]) {
    try {
      let dir = path.dirname(createRequire(from).resolve("playwright-core"));
      for (let i = 0; i < 5 && !cli; i++, dir = path.dirname(dir)) {
        const pj = path.join(dir, "package.json");
        if (existsSync(pj) && (JSON.parse(readFileSync(pj, "utf8")) as { name?: string }).name === "playwright-core") cli = path.join(dir, "cli.js");
      }
      if (cli) break;
    } catch {
      /* not there */
    }
  }
  if (!cli || !existsSync(cli)) throw new Error(NEEDS_PLAYWRIGHT);
  return spawn(process.execPath, [cli, "show-trace", traceFile], { stdio: "inherit" });
}
