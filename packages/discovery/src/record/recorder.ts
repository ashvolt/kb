/**
 * `kbx record`: a person walks a workflow in a visible browser and kbx writes a scrubbed session.
 *
 * Nothing is captured before Start. Logging in happens before recording, in its own browser context,
 * and only the resulting cookies (storage state) are carried over, so no typed credential ends up in
 * the trace, HAR or session. When a person logs in by hand in the recording window, before Start, that
 * part is taken out of the HAR; the trace only begins at Start. Raw artefacts (trace, HAR, video) and the real values and API data
 * (`details.json`) stay in the session's `raw/` folder, which never leaves this machine by itself.
 * When a password or payment field was used while recording, the trace and the HAR are not kept:
 * they would hold it.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page, Request, Response } from "playwright-core";
import { login, NEEDS_PLAYWRIGHT, type RoleLogin } from "../runtime/plugin.js";
import { browserHost, saveLogin, type BrowserHost, type BrowserSetting } from "../runtime/browser.js";
import { cleanHar } from "./har.js";
import { isAppUrl, mayPass } from "./login.js";
import { injectScript, PANEL_BINDING, RECORD_BINDING, STATE_BINDING } from "./inject.js";
import { DataWords, hasSensitive, NEVER_KEPT, parseBody } from "./mask.js";
import { buildRecording, canonicalJson, DETAILS_FILE, newSessionDir, writeSession, type RawCall, type RawEvent, type RecordedSession, type SessionDetails } from "./session.js";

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
  browser?: BrowserSetting;
  /** Whose browser profile to use (record.browser.profile), when no role is recorded. */
  profileOf?: string;
  /** Sites people log in on, besides the known ones. */
  loginOrigins?: string[];
  /** Default false: a person drives it. Tests and CI drive it headless. */
  headless?: boolean;
  /** Raw artefacts, local only (default on). */
  trace?: boolean;
  har?: boolean;
  video?: boolean;
  /** Real values and API bodies in raw/details.json (default on), on this machine only. */
  details?: boolean;
  /** Read what is entered and shown in fields, and the API's bodies (default true). Written masked, except in the details. */
  values?: boolean;
  /** The app's own labels and messages (from the KB): never taken for data. */
  knownLabels?: string[];
  screenshots?: boolean;
  maskSelectors?: string[];
  apiOrigins?: string[];
  /** Other sites that are part of the app (it opens them in the same or a new tab). Elsewhere only the site's name is recorded. */
  appOrigins?: string[];
  correlateMs?: number;
  /** The longest wait for a page to finish loading and painting (default 10 s). */
  settleMs?: number;
  /** Shown only when the page is ready (e.g. "#app-loaded", "text=Dashboard"): waited for, up to settleMs. */
  readySelector?: string;
  /** Loading indicators to wait out, besides the usual ones (aria-busy, progress bars, spinners, skeletons). */
  busySelectors?: string[];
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
  extra?: Pick<RecordedSession, "module" | "unreached" | "walk">;
  /** Fingerprints of the code behind the pages (codePrints): tells later whether this recording is still current. */
  code?: Record<string, string>;
  /** A browser that is already running (the autopilot walks several modules in one window). Not closed. */
  host?: BrowserHost;
  /** Block POST/PUT/PATCH/DELETE (recorded as failed "blocked"): the autopilot never changes data. */
  blockMutations?: boolean;
  /** With blockMutations: changing requests to let through all the same (path globs), besides logging in and POSTs that read. */
  allowPosts?: string[];
  /** Screenshots of the whole page instead of the viewport. */
  fullPage?: boolean;
  /**
   * Told the values the session saw (typed, shown, sent and returned; the app's own words left out), so
   * that they are never sent anywhere later. The CLI keeps salted hashes of them, not the values.
   */
  canary?: (values: string[]) => void;
}

/** Every string a session's details hold that is not the app's own word. */
export function seenValues(details: SessionDetails, isKnown: (s: string) => boolean): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 12 || out.size >= 50_000) return;
    if (typeof v === "string") {
      const t = v.replace(/\s+/g, " ").trim();
      if (t && t.length <= 300 && t !== NEVER_KEPT && !isKnown(t)) out.add(t);
    } else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x, depth + 1);
  };
  for (const s of details.steps) walk([s.value, s.shows, s.title, s.heading, (s.ui ?? []).map((u) => [u.name, u.value, u.text])], 0);
  for (const c of details.calls) walk([c.request, c.response], 0);
  return [...out];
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
  /** Wait until the page has loaded and painted: requests done, no spinner, the DOM still (capped at settleMs). */
  settle(on?: Page): Promise<void>;
  /** The person pressed "Skip page" since the last call (autopilot). */
  takeSkip(): boolean;
  /** Paused from the panel: the autopilot waits. */
  readonly paused: boolean;
  readonly recording: boolean;
  /** ms since Start. */
  readonly elapsed: number;
}

export interface RecordResult {
  session: RecordedSession;
  dir: string;
  file: string;
  raw: { trace?: string; har?: string; video?: string; details?: string };
  /** The trace and HAR were dropped: a password or payment field was used while recording. */
  secretUsed?: boolean;
  /** What ended it: the panel's Stop, the window closing, Ctrl+C, or the driver finishing. */
  stoppedBy: "panel" | "closed" | "signal" | "done";
}

const API_TYPES = /^(fetch|xhr|eventsource)$/;
/** What a page is still loading when one of these is in flight (a stream or a long poll is not waited for). */
const LOADING_TYPES = /^(document|script|stylesheet|image|font|fetch|xhr)$/;
/** A request open longer than this is a long poll or a stream: not waited for. */
const LONG_POLL_MS = 5_000;
export const DEFAULT_BUSY = ['[aria-busy="true"]', '[role="progressbar"]', ".spinner", ".loading", ".loader", ".skeleton", '[class*="spinner"]', '[class*="skeleton"]', '[class*="shimmer"]', ".MuiCircularProgress-root", ".ant-spin-spinning"];

/**
 * In the page: is it ready? Which loading indicator shows, if any, and how long since the DOM last changed.
 * Installs a watcher of changes on its first call.
 */
function readiness(a: { busy: string[] }) {
  const w = window as unknown as { __kbxChanged?: number };
  if (w.__kbxChanged === undefined) {
    w.__kbxChanged = performance.now();
    new MutationObserver(() => (w.__kbxChanged = performance.now())).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
  };
  let busy = "";
  for (const sel of a.busy) {
    try {
      if (Array.from(document.querySelectorAll(sel)).some(shown)) {
        busy = sel;
        break;
      }
    } catch {
      /* a selector this browser does not know */
    }
  }
  return { busy, quietFor: performance.now() - w.__kbxChanged, complete: document.readyState === "complete" };
}
const SHOT_AFTER = new Set(["click", "dblclick", "press", "submit", "select", "check", "route"]);
const NOT_A_STEP = new Set(["value", "ui", "message"]);
/** What a person does: in another tab than before, they switched to it first. */
const BY_HAND = new Set(["click", "dblclick", "fill", "check", "select", "press", "submit"]);
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i;

export async function recordSession(o: RecordOptions): Promise<RecordResult> {
  const log = o.log ?? (() => {});
  const base = new URL(o.baseUrl);
  const sdir = newSessionDir(o.dir, o.title);
  const rawDir = path.join(sdir, "raw");
  await mkdir(path.join(sdir, "shots"), { recursive: true });
  const keepRaw = { trace: o.trace !== false, har: o.har !== false, video: o.video !== false };
  const readValues = o.values !== false;
  const words = new DataWords(o.knownLabels);
  const ours = new Set([base.origin, ...[...(o.apiOrigins ?? []), ...(o.appOrigins ?? [])].map((x) => new URL(x).origin)]);
  if (keepRaw.har || keepRaw.video || keepRaw.trace) await mkdir(rawDir, { recursive: true });

  const host = o.host ?? (await browserHost({ browser: o.browser, headless: o.headless ?? false }, log, o.repo));
  const whose = o.role?.name ?? o.profileOf;
  let made: string | undefined;
  let context: BrowserContext | undefined;
  // the login a script made for this recording is not kept
  const dropMade = async () => {
    if (made) for (const f of [made, made.replace(/\.json$/, ".session.json")]) await rm(f, { force: true });
    made = undefined;
  };
  try {
    // ---- log in first, in a context of its own: only its cookies move on
    let storageState = o.role?.storageState ? path.resolve(o.repo, o.role.storageState) : undefined;
    if (o.role?.login) {
      const lc = await host.open({ login: storageState, role: whose });
      try {
        log(`logging in${o.role.name ? ` as ${o.role.name}` : ""}`);
        await login(lc, base, o.role.login);
        storageState = made = path.join(sdir, "login.json");
        await saveLogin(lc, made, (u) => isAppUrl(u, o));
      } finally {
        await lc.close().catch(() => {});
      }
    }

    const size = typeof host.config.viewport === "object" ? host.config.viewport : { width: 1280, height: 800 };
    context = await host.open({
      login: storageState,
      role: whose,
      options: {
        ...(keepRaw.har ? { recordHar: { path: path.join(rawDir, "session.har"), content: "omit" as const } } : {}),
        ...(keepRaw.video ? { recordVideo: { dir: rawDir, size } } : {}),
      },
    });
    await dropMade();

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
    /** Requests in flight, with when they started. */
    const inflight = new Map<Request, number>();
    const started = new Map<Request, RawCall>();
    let lastNetwork = Date.now();
    let shooting: Promise<void> = Promise.resolve();
    let page!: Page;
    /** Every tab: its number, and whether it opened while recording and has not reported its first screen. */
    const tabs = new Map<Page, { n: number; born: number; fresh?: number; behind?: boolean }>();
    /** The tab the person is in, and those before it. */
    let active!: Page;
    let visited: Page[] = [];
    /** The latest click asked for a tab behind this one (Ctrl+click, middle click). */
    let behindAt = 0;
    let lastOpened = 0;
    const otherSites = new Set<string>();
    /** A password was typed on another site: it is in the trace all the same. */
    let secretElsewhere = false;

    const steps = () => events.filter((e) => !NOT_A_STEP.has(e.kind)).length;
    /** Bodies still being read. */
    const reading = new Set<Promise<void>>();
    const stateOf = () => ({ recording, paused, steps: steps(), calls: calls.filter((c) => c.t >= startedAt).length, startedAt, message, ...(stoppedAt ? { stopping: true } : {}) });

    const busy = [...DEFAULT_BUSY, ...(o.busySelectors ?? [])];
    const waitMs = o.settleMs ?? 10_000;
    const toldWait = new Set<string>();
    /**
     * Wait until the page has loaded and painted: no request it needs in flight for a moment, the load event fired,
     * no loading indicator showing, the ready mark there, the DOM still for 400 ms, then one frame painted. At most settleMs.
     */
    const settle = async (on?: Page) => {
      const cap = Date.now() + waitMs;
      const p = on ?? active ?? page;
      /** A request the page still needs, by its path. */
      const pending = () => {
        const now = Date.now();
        for (const [r, t] of inflight)
          if (now - t < LONG_POLL_MS && LOADING_TYPES.test(r.resourceType())) {
            try {
              return `${r.resourceType()} ${new URL(r.url()).pathname.slice(0, 80)}`;
            } catch {
              return r.resourceType();
            }
          }
        return "";
      };
      let readyMark = !o.readySelector;
      let why = "";
      while (Date.now() < cap) {
        await new Promise((r) => setTimeout(r, 100));
        const open = pending();
        if (open) {
          why = `a request is still loading (${open})`;
          continue;
        }
        if (Date.now() - lastNetwork < 300) continue;
        if (!p || p.isClosed()) return;
        if (!readyMark) readyMark = await p.locator(o.readySelector!).first().isVisible().catch(() => false);
        const r = await p.evaluate(readiness, { busy }).catch(() => undefined);
        why = !r ? "the page did not answer" : !r.complete ? "the page has not finished loading" : r.busy ? `a loading indicator shows (${r.busy})` : r.quietFor < 400 ? "the page keeps changing" : !readyMark ? `${o.readySelector} is not shown` : "";
        if (why) continue;
        // one frame painted after the last change
        await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))).catch(() => {});
        return;
      }
      // said once a page and reason: what to set when the wait is too short, or waits for nothing
      const where = p && !p.isClosed() ? new URL(p.url()).pathname : "";
      const key = `${where} ${why.replace(/\(.*\)/, "")}`;
      if (why && !toldWait.has(key)) {
        toldWait.add(key);
        log(`waited ${Math.round(waitMs / 1000)} s for ${where || "the page"}: ${why}. Going on. (record.settleMs, record.readySelector, record.busySelectors)`);
      }
    };
    const shoot = (index: number, page: Page) => {
      if (o.screenshots === false) return;
      shooting = shooting.then(async () => {
        // after Stop the screenshots still waiting are dropped: each would first wait for the page to settle
        if (stoppedAt) return;
        await settle(page);
        if (!recording || stoppedAt || page.isClosed() || "site" in whereIs(page)) return;
        const rel = `shots/${String(shots.size + 1).padStart(3, "0")}.jpg`;
        try {
          const mask = (o.maskSelectors ?? ["input[type=password]", "[data-sensitive]"]).map((s) => page.locator(s));
          const buf = await page.screenshot({ type: "jpeg", quality: 70, animations: "disabled", mask, timeout: 5_000, fullPage: !!o.fullPage, style: "kbx-recorder,kbx-login-prompt{opacity:0!important}" });
          await writeFile(path.join(sdir, rel), buf);
          shots.set(index, rel);
        } catch {
          /* page navigated away or closed mid-shot: no screenshot for this step */
        }
      });
    };

    /** A site of the app, or on this machine. */
    const allowed = (url: string) => {
      const u = new URL(url);
      return ours.has(u.origin) || LOCAL.test(u.hostname);
    };
    const whereIs = (p: Page): { path: string } | { site: string } => {
      const url = p.url();
      if (!/^https?:/.test(url)) return { path: "/(generated-document)" };
      const u = new URL(url);
      if (allowed(url)) return { path: u.pathname };
      otherSites.add(u.origin);
      return { site: u.hostname };
    };
    const goTo = (p: Page) => {
      if (p === active) return;
      visited = [...visited.filter((x) => x !== p && x !== active), active];
      active = p;
    };
    /** The person is in another tab than before: a step of its own. */
    const switchTo = (p: Page, t: number, closed?: number) => {
      goTo(p);
      events.push({ kind: "route", t, tab: tabs.get(p)!.n, ...whereIs(p), switched: true, ...(closed ? { closed } : {}) });
      const i = events.length - 1;
      shoot(i, p);
      void p.title().then((title) => (events[i]!.title = title), () => {});
    };
    let pageScript = "";
    const addTab = (p: Page) => {
      if (tabs.has(p)) return;
      // Chromium runs init scripts in a window.open() popup only for the blank page it starts as
      const ensure = async () => {
        if (!(await p.evaluate("!!window.__kbxRecorderLoaded"))) await p.evaluate(pageScript);
      };
      p.on("domcontentloaded", () => void ensure().catch(() => {}));
      if (p.url() !== "about:blank") void ensure().catch(() => {});
      const during = recording && !paused && !stoppedAt;
      const behind = during && Date.now() - behindAt < 3000;
      behindAt = 0;
      tabs.set(p, { n: tabs.size + 1, born: Date.now(), ...(during ? { fresh: Date.now() } : {}), ...(behind ? { behind } : {}) });
      if (!active) active = p;
      else if (!behind) goTo(p);
      p.on("close", () => {
        const n = tabs.get(p)!.n;
        visited = visited.filter((x) => x !== p);
        if (p === active && visited.length) {
          const back = visited[visited.length - 1]!;
          if (recording && !paused && !stoppedAt) switchTo(back, Date.now(), n);
          else goTo(back);
          visited = visited.filter((x) => x !== p);
        }
        closed();
      });
      if (!during) return;
      // a PDF, a generated document: nothing in it reports a screen
      setTimeout(() => {
        const tab = tabs.get(p)!;
        if (!tab.fresh || p.isClosed() || !recording || paused || stoppedAt) return;
        events.push({ kind: "route", t: tab.fresh, tab: tab.n, ...whereIs(p), opened: true });
        delete tab.fresh;
        shoot(events.length - 1, p);
      }, 3000).unref();
    };

    let starting = false;
    const start = async () => {
      if (recording || starting) return;
      starting = true;
      // before the clock: on a busy machine this takes seconds, and the first screen would seem to come late
      if (keepRaw.trace) await context!.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
      recording = true;
      paused = false;
      startedAt = Date.now();
      message = undefined;
      // the screen the session starts on, in the tab the person is in
      const page = active;
      const at = page.isClosed() ? undefined : whereIs(page);
      if (at) {
        events.push({ kind: "route", t: startedAt, tab: tabs.get(page)!.n, ...at, title: await page.title().catch(() => undefined) });
        shoot(events.length - 1, page);
        await page.evaluate("window.__kbxRescan && window.__kbxRescan()").catch(() => {});
      }
      log("recording");
    };
    const stop = async () => {
      if (!recording || stoppedAt) return void stopResolve();
      stoppedAt = Date.now();
      message = "Stopping: saving the recording";
      log("stopping: saving the recording (trace, video, network log); the window closes when it is saved");
      stopResolve();
    };

    await context.exposeBinding(RECORD_BINDING, async (src, input: unknown) => {
      const ev = input as Omit<RawEvent, "kind"> & { kind: RawEvent["kind"] | "control"; action?: string; label?: string; behind?: boolean };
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
      if (!ev || typeof ev.t !== "number" || paused || stoppedAt) return;
      const from = src.page;
      addTab(from);
      const tab = tabs.get(from)!;
      const { kind } = ev as { kind: string };
      if (!recording) {
        if (kind === "active" || BY_HAND.has(kind)) goTo(from);
        return;
      }
      // the page's clock and ours can differ by a few ms: never before Start
      const t = Math.max(ev.t, startedAt);
      if (ev.behind) {
        // its tab may be known before the click that opened it
        const just = [...tabs].find(([p, x]) => p !== from && x.fresh && Date.now() - x.born < 1500);
        if (just) (just[1].behind = true), goTo(from);
        else behindAt = Date.now();
      }
      // the click that opened the new tab can be reported after it: that is no way back
      if (from !== active && t > (tabs.get(active)?.born ?? 0) && (BY_HAND.has(kind) || kind === "active")) {
        // a move of the mouse just before the new tab covered this one is not a way back
        const cover = tabs.get(active)?.fresh;
        if (kind === "active" && (cover !== undefined || Date.now() - lastOpened < 700)) return;
        switchTo(from, t);
      }
      if (kind === "active") return;
      const where = whereIs(from);
      // another site: that the person went there is a step; what they did there is not ours to keep
      if ("site" in where && kind !== "route") {
        if (ev.target?.sensitive) secretElsewhere = true;
        return;
      }
      const { behind: _b, ...rest } = ev;
      events.push({ ...(rest as RawEvent), t, tab: tab.n, ...(kind === "route" && "site" in where ? { path: undefined, title: undefined, heading: undefined, site: where.site } : {}), ...(kind === "route" && tab.fresh ? { opened: true } : {}) });
      if (kind === "route" && tab.fresh) {
        if (!tab.behind) lastOpened = Date.now();
        delete tab.fresh;
      }
      if (SHOT_AFTER.has(ev.kind)) shoot(events.length - 1, from);
      return undefined;
    });
    await context.exposeBinding(STATE_BINDING, () => stateOf());
    // where the panel was dragged: the same place on the next page and in a new tab
    let panelAt: { x: number; y: number } | null = null;
    await context.exposeBinding(PANEL_BINDING, (_src, pos?: { x?: unknown; y?: unknown }) => {
      if (pos && typeof pos.x === "number" && typeof pos.y === "number" && Number.isFinite(pos.x) && Number.isFinite(pos.y)) panelAt = { x: Math.round(pos.x), y: Math.round(pos.y) };
      return panelAt;
    });
    pageScript = injectScript({ panel: o.panel !== false, title: `kbx · ${o.title}`, mode: o.mode === "manual" || !o.drive ? "manual" : "auto", values: readValues });
    await context.addInitScript({ content: pageScript });
    if (o.blockMutations) {
      const blocked = new Set<string>();
      await context.route("**/*", (route) => {
        const r = route.request();
        if (mayPass(r.method(), r.url(), r.postData(), o)) return route.continue();
        // said once each: a page that does not load may need one of these to read its data or keep its login
        const where = new URL(r.url()).pathname;
        if (!blocked.has(`${r.method()} ${where}`)) {
          blocked.add(`${r.method()} ${where}`);
          log(`blocked ${r.method()} ${where} (kbx changes nothing in the app). If it only reads, or keeps the login, allow it: record.allowPosts: ["${where}"]`);
        }
        return route.abort("blockedbyclient");
      });
    }

    // ---- network (only while recording; headers are never kept)
    // what the API returns: its field names, and which words on the screen are data. Answers from before
    // Start only tell data from the app's words
    const readBody = async (r: Request, res: Response) => {
      const type = res.headers()["content-type"] ?? "";
      if (!allowed(r.url())) return;
      if (r.resourceType() === "document" && /html/i.test(type)) {
        // data a server-rendered page starts with (Next.js)
        const m = (await res.text()).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (m) words.addJson(parseBody(m[1]));
        return;
      }
      if (!/^(fetch|xhr)$/.test(r.resourceType()) || !/json/i.test(type) || Number(res.headers()["content-length"] ?? 0) > 2_000_000) return;
      const c = started.get(r);
      const body = parseBody(await res.text(), type);
      if (body === undefined) return;
      words.addJson(body);
      if (c && startedAt && c.t >= startedAt) c.response = body;
    };
    context.on("request", (r) => {
      lastNetwork = Date.now();
      inflight.set(r, Date.now());
      // before Start, calls are kept only to recognise polling (never written); paused: nothing
      if (paused || stoppedAt || (!recording && calls.length > 2000)) return;
      const c: RawCall = { method: r.method(), url: r.url(), resourceType: r.resourceType(), t: Date.now() };
      try {
        const n = tabs.get(r.frame().page())?.n;
        if (n) c.tab = n;
      } catch {
        /* a service worker, or a page that is only just opening */
      }
      if (recording && readValues && API_TYPES.test(c.resourceType) && allowed(c.url)) {
        try {
          c.request = parseBody(r.postData(), r.headers()["content-type"]);
        } catch {
          /* a binary body is not read */
        }
      }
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
          if (!res || !readValues || stoppedAt) return;
          const p: Promise<void> = Promise.race([readBody(r, res).catch(() => {}), new Promise<void>((ok) => setTimeout(ok, 5000).unref())]).finally(() => reading.delete(p));
          reading.add(p);
        })
        .catch(() => {})
        .finally(() => done(r));
    });
    context.on("requestfailed", (r) => done(r, r.failure()?.errorText ?? "failed"));

    const closed = () => {
      if (context && context.pages().length === 0 && !stoppedAt) {
        stoppedBy = "closed";
        void stop();
      }
    };
    context.on("page", addTab);
    // a profile opens with an empty tab
    page = context.pages()[0] ?? (await context.newPage());
    addTab(page);
    const onDisconnect = () => {
      stoppedBy = "closed";
      void stop();
    };
    context.once("close", onDisconnect);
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
      // a driver waits for the tab it drives, not for one that opened beside it (a profile's start page, a login tab)
      settle: (on?: Page) => settle(on ?? page),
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
      get elapsed() {
        return startedAt ? Date.now() - startedAt : 0;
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
    // closing the window closes its tabs one after the other: that is the end, not a way back
    if ((stoppedBy as string) === "closed") while (events.length && events[events.length - 1]!.closed && events[events.length - 1]!.t > stoppedAt - 1500) events.pop();
    if (otherSites.size) log(`other sites opened, recorded by name only: ${[...otherSites].join(", ")}. If one is part of the app, add it to record.appOrigins`);
    await shooting.catch(() => {});
    await Promise.all([...reading]);

    // a password typed or sent while recording is in the trace and the HAR: neither is kept
    const secretUsed = secretElsewhere || events.some((e) => e.kind === "fill" && e.target?.sensitive) || calls.some((c) => c.t >= startedAt && hasSensitive(c.request));
    if (startedAt && secretUsed) {
      if (keepRaw.trace) await context.tracing.stop().catch(() => {});
      keepRaw.trace = keepRaw.har = false;
      log("a password or payment field was used while recording: the raw trace and HAR are not kept (they would hold it)");
    }

    const raw: RecordResult["raw"] = {};
    if (keepRaw.trace && startedAt) {
      const file = path.join(rawDir, "trace.zip");
      await context.tracing.stop({ path: file }).then(() => (raw.trace = file), () => {});
    }
    const video = page.video();
    context.off("close", onDisconnect);
    await context.close().catch(() => {});
    context = undefined;
    if (keepRaw.har && startedAt && (await cleanHar(path.join(rawDir, "session.har"), startedAt, allowed))) raw.har = path.join(rawDir, "session.har");
    else await rm(path.join(rawDir, "session.har"), { force: true });
    if (video) raw.video = await video.path().catch(() => undefined);

    if (!startedAt) {
      // Start was never pressed: nothing to keep
      await rm(sdir, { recursive: true, force: true });
      throw new Error("nothing recorded: Start was not pressed before the window closed");
    }
    const { session, details } = buildRecording({
      words,
      title: o.title,
      mode: o.mode ?? (o.drive ? "auto" : "manual"),
      role: o.role?.name,
      baseUrl: o.baseUrl,
      apiOrigins: [...ours],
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
      code: o.code,
    });
    // screenshots no step points at (a duplicate route report) are removed
    const used = new Set(session.steps.map((s) => s.shot).filter(Boolean));
    for (const rel of shots.values()) if (!used.has(rel)) await rm(path.join(sdir, rel), { force: true });
    const file = await writeSession(sdir, session);
    try {
      // what the session kept as it was (a heading "Order 1", a status) was judged the app's own text: not a canary
      const kept = new Set<string>();
      const walk = (v: unknown, d: number): void => {
        if (d > 12) return;
        if (typeof v === "string") kept.add(v.replace(/\s+/g, " ").trim());
        else if (Array.isArray(v)) for (const x of v) walk(x, d + 1);
        else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x, d + 1);
      };
      walk(session, 0);
      if (o.canary) o.canary(seenValues(details, (s) => words.isKnown(s) || kept.has(s)));
    } catch (e) {
      log(`could not note the values seen for the privacy check: ${(e as Error).message}`);
    }
    if (readValues && o.details !== false) {
      raw.details = path.join(rawDir, DETAILS_FILE);
      await mkdir(rawDir, { recursive: true });
      await writeFile(raw.details, canonicalJson(details), "utf8");
    }
    return { session, dir: sdir, file, raw, stoppedBy, ...(secretUsed ? { secretUsed } : {}) };
  } finally {
    await context?.close().catch(() => {});
    await dropMade();
    if (!o.host) await host.close().catch(() => {});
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
