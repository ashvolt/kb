/**
 * The browser kbx drives: which one, how it looks to the app (window, language, proxy), and whether it
 * keeps a profile of its own between runs. A saved login is loaded here too: cookies and local storage as
 * Playwright keeps them, and beside that file the session storage, which Playwright leaves out and where
 * Microsoft's login library keeps its tokens by default.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, BrowserContext, BrowserContextOptions } from "playwright-core";
import { loadPlaywright, NEEDS_PLAYWRIGHT } from "./playwright.js";

export interface BrowserConfig {
  /** "msedge", "chrome", "chromium" (or a channel such as "msedge-beta"). The first that starts when omitted. */
  name?: string;
  /** A browser program (Chromium based) instead of an installed one. */
  path?: string;
  /** Keep a browser profile between runs, one folder per role: the login (single sign-on) stays. Absolute folder. */
  profile?: string;
  /** Page size (default 1280x800), or "window": as large as the window. */
  viewport?: { width: number; height: number } | "window";
  /** Language, e.g. "de-DE". */
  locale?: string;
  /** e.g. "Europe/Berlin". */
  timezone?: string;
  /** User name and password may name environment variables: "${PROXY_PASSWORD}". */
  proxy?: { server: string; bypass?: string; username?: string; password?: string };
  /** Accept self-signed certificates (https://localhost). */
  ignoreCertificateErrors?: boolean;
  /** Extra command line switches. */
  args?: string[];
  /** ms to wait after each thing kbx does, to follow it by eye. */
  slowMo?: number;
}
/** In kbx.config.json: a name, or settings (`profile: true` for the default folder, `proxy` as an address). */
export type BrowserSetting = string | (Omit<BrowserConfig, "profile" | "proxy"> & { profile?: boolean | string; proxy?: string | BrowserConfig["proxy"] });

export const BROWSERS = ["chromium", "msedge", "chrome"];
const PAGE = { width: 1280, height: 800 };

const KINDS: Record<keyof BrowserConfig, (v: unknown) => boolean> = {
  name: (v) => typeof v === "string",
  path: (v) => typeof v === "string",
  profile: (v) => typeof v === "string" || typeof v === "boolean",
  viewport: (v) => v === "window" || (!!v && typeof v === "object" && ["width", "height"].every((k) => Number.isInteger((v as Record<string, unknown>)[k]) && (v as Record<string, number>)[k]! > 0)),
  locale: (v) => typeof v === "string",
  timezone: (v) => typeof v === "string",
  proxy: (v) => typeof v === "string" || (!!v && typeof (v as { server?: unknown }).server === "string"),
  ignoreCertificateErrors: (v) => typeof v === "boolean",
  args: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
  slowMo: (v) => typeof v === "number" && v >= 0,
};

/** Read the setting; a wrong name or value is an error, not something ignored. Folders: `profileDir` for true, others from `root`. */
export function browserConfig(b: BrowserSetting | undefined, o: { root?: string; profileDir?: string } = {}): BrowserConfig {
  if (b === undefined) return {};
  if (typeof b === "string") return { name: b };
  for (const [k, v] of Object.entries(b)) {
    const ok = KINDS[k as keyof BrowserConfig];
    if (!ok) throw new Error(`record.browser: unknown setting "${k}" (there are: ${Object.keys(KINDS).join(", ")})`);
    if (v !== undefined && !ok(v)) throw new Error(`record.browser.${k}: ${JSON.stringify(v)} is not a valid value`);
  }
  const { profile, proxy, ...rest } = b;
  const out: BrowserConfig = { ...rest };
  if (profile === true) out.profile = o.profileDir ?? path.resolve(o.root ?? ".", ".kbx/browser-profile");
  else if (profile) out.profile = path.resolve(o.root ?? ".", profile);
  if (proxy) out.proxy = typeof proxy === "string" ? { server: proxy } : proxy;
  return out;
}

const fromEnv = (s: string | undefined) =>
  s?.replace(/\$\{(\w+)\}/g, (_m, k: string) => {
    const v = process.env[k];
    if (v === undefined) throw new Error(`record.browser.proxy needs environment variable ${k}`);
    return v;
  });

/** A window someone looks at opens maximized, as a browser does, unless its size or place is set. */
export const windowArgs = (c: BrowserConfig, headless: boolean): string[] => {
  const args = c.args ?? [];
  if (headless || viewportOf(c, headless) || args.some((a) => /^--(start-|window-size|window-position)/.test(a))) return args;
  return [...args, "--start-maximized"];
};

const launchOptions = (c: BrowserConfig, name: string, headless: boolean) => ({
  headless,
  ...(c.path ? { executablePath: c.path } : name === "chromium" ? {} : { channel: name }),
  ...(c.proxy ? { proxy: { ...c.proxy, username: fromEnv(c.proxy.username), password: fromEnv(c.proxy.password) } } : {}),
  ...(windowArgs(c, headless).length ? { args: windowArgs(c, headless) } : {}),
  ...(c.slowMo ? { slowMo: c.slowMo } : {}),
});

/**
 * The page's size: a set size, else the window's in a window someone looks at (it follows the window and
 * zooms as in their own browser), else 1280×800 (headless: screenshots of the same size each run).
 */
const viewportOf = (c: BrowserConfig, headless: boolean) => (c.viewport === "window" ? null : (c.viewport ?? (headless ? PAGE : null)));

/** How a page looks to the app. `headless`: no window (the default). */
export const pageOptions = (c: BrowserConfig, headless = true): BrowserContextOptions => ({
  viewport: viewportOf(c, headless),
  ...(c.locale ? { locale: c.locale } : {}),
  ...(c.timezone ? { timezoneId: c.timezone } : {}),
  ...(c.ignoreCertificateErrors ? { ignoreHTTPSErrors: true } : {}),
});

async function firstThat<T>(c: BrowserConfig, start: (name: string) => Promise<T>): Promise<{ name: string; it: T }> {
  const errors: string[] = [];
  for (const name of c.path ? [c.path] : c.name ? [c.name] : BROWSERS) {
    try {
      return { name, it: await start(name) };
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  throw new Error(`no browser could be started (${errors.join("; ")}). ${c.profile ? "Is another kbx window open with the same profile? Close it. Else install" : "Install"} Edge/Chrome or run: npx playwright install chromium`);
}

export async function launch(o: { browser?: BrowserSetting; headless?: boolean }, log: (m: string) => void, repo: string): Promise<Browser> {
  const pw = await loadPlaywright([repo]);
  if (!pw) throw new Error(NEEDS_PLAYWRIGHT);
  const c = browserConfig(o.browser);
  const r = await firstThat(c, (name) => pw.chromium.launch(launchOptions(c, name, o.headless ?? true)));
  log(`browser: ${r.name}`);
  return r.it;
}

/** The first browser that starts here (the configured one, else Playwright's Chromium, Edge, Chrome). */
export async function pickBrowser(o: { browser?: BrowserSetting }, repo: string): Promise<string> {
  let name = "chromium";
  const b = await launch({ browser: o.browser, headless: true }, (m) => (name = m.replace(/^browser: /, "")), repo);
  await b.close();
  return name;
}

/**
 * Where sessions open their windows: one browser with a clean context each, or a profile that is kept
 * (one browser process per context, so a context must be closed before the next opens).
 */
export interface BrowserHost {
  config: BrowserConfig;
  /** `login`: a saved login file. `role`: whose profile. */
  open(o: { login?: string; role?: string; options?: BrowserContextOptions }): Promise<BrowserContext>;
  /** The role has a profile that may already be logged in. */
  hasProfile(role?: string): boolean;
  close(): Promise<void>;
}

export const slugOf = (role: string | undefined) => (role ?? "default").replace(/[^\w.-]+/g, "_");

export async function browserHost(o: { browser?: BrowserSetting; headless?: boolean }, log: (m: string) => void, repo: string): Promise<BrowserHost> {
  const c = browserConfig(o.browser);
  if (!c.profile) {
    const browser = await launch(o, log, repo);
    return {
      config: c,
      hasProfile: () => false,
      async open({ login, options }) {
        const ctx = await browser.newContext({ ...pageOptions(c, o.headless ?? true), ...options, ...(login ? { storageState: login } : {}) });
        await restoreSession(ctx, login);
        return ctx;
      },
      close: () => browser.close(),
    };
  }
  const pw = await loadPlaywright([repo]);
  if (!pw) throw new Error(NEEDS_PLAYWRIGHT);
  let said = false;
  let open: BrowserContext | undefined;
  const dirOf = (role?: string) => path.join(c.profile!, slugOf(role));
  return {
    config: c,
    hasProfile: (role) => existsSync(dirOf(role)),
    async open({ login, role, options }) {
      const dir = dirOf(role);
      await mkdir(dir, { recursive: true });
      const r = await firstThat(c, (name) => pw.chromium.launchPersistentContext(dir, { ...launchOptions(c, name, o.headless ?? false), ...pageOptions(c, o.headless ?? false), ...options }));
      open = r.it;
      if (!said) log(`browser: ${r.name}, profile ${dir}`);
      said = true;
      // the profile drops cookies that last for one browser session: the saved login has them
      if (login) {
        const cookies = (JSON.parse(await readFile(login, "utf8")) as Awaited<ReturnType<BrowserContext["storageState"]>>).cookies ?? [];
        const key = (x: { name: string; domain: string; path: string }) => `${x.name}|${x.domain}|${x.path}`;
        const has = new Set((await open.cookies()).map(key));
        await open.addCookies(cookies.filter((x) => !has.has(key(x))));
      }
      await restoreSession(open, login);
      return open;
    },
    close: async () => void (await open?.close().catch(() => {})),
  };
}

// ---------------------------------------------------------------- a login kept in files

const sessionFileOf = (login: string) => login.replace(/\.json$/i, "") + ".session.json";
const MARK = "kbx-login";

/** Put the saved session storage back, once per tab: after logging out it stays out. */
async function restoreSession(ctx: BrowserContext, login: string | undefined) {
  const file = login && sessionFileOf(login);
  if (!file || !existsSync(file)) return;
  const all = JSON.stringify(JSON.parse(await readFile(file, "utf8")));
  await ctx.addInitScript({
    content: `(() => { try {
  const items = (${all})[location.origin];
  if (!items || window.top !== window || sessionStorage.getItem("${MARK}")) return;
  sessionStorage.setItem("${MARK}", "1");
  for (const [k, v] of Object.entries(items)) if (sessionStorage.getItem(k) === null) sessionStorage.setItem(k, v);
} catch (e) {} })();`,
  });
}

/** A key or value that holds a login: a JWT, or a name such as msal…, …token…, auth…. */
const TOKENISH = /token|msal|auth|jwt|bearer|session|credential|idtoken|access/i;

/** What a context's app tabs keep, by name: changes while the app is still storing its login. */
async function storageNames(ctx: BrowserContext, isApp: (url: string) => boolean): Promise<{ sig: string; token: boolean }> {
  let sig = "";
  let token = false;
  for (const p of ctx.pages()) {
    if (p.isClosed() || !isApp(p.url())) continue;
    const r = (await p
      .evaluate(() => {
        const all = [...Object.entries({ ...localStorage }), ...Object.entries({ ...sessionStorage })];
        return { keys: all.map(([k, v]) => `${k}:${v.length}`).sort().join("|"), jwt: all.some(([, v]) => /eyJ[\w-]{10,}\.[\w-]{10,}\./.test(v)), names: all.map(([k]) => k) };
      })
      .catch(() => undefined)) as { keys: string; jwt: boolean; names: string[] } | undefined;
    if (!r) continue;
    sig += r.keys;
    token ||= r.jwt || r.names.some((k) => TOKENISH.test(k));
  }
  const cookies = await ctx.cookies().catch(() => []);
  token ||= cookies.some((c) => TOKENISH.test(c.name) || /^\.?AspNetCore|^ESTSAUTH|^connect\.sid$|^sid$/i.test(c.name));
  return { sig: sig + "#" + cookies.map((c) => c.name).sort().join(","), token };
}

/**
 * Wait until the app has stored its login: what its tabs keep has not changed for 1.5 s, and holds something like a token,
 * or 15 s have gone by. An app that exchanges the code from the login site for a token does that after it is back.
 */
export async function loginStored(ctx: BrowserContext, isApp: (url: string) => boolean, maxMs = 15_000): Promise<boolean> {
  const until = Date.now() + maxMs;
  let last = "";
  let since = Date.now();
  let token = false;
  while (Date.now() < until) {
    const now = await storageNames(ctx, isApp);
    token = now.token;
    if (now.sig !== last) (last = now.sig), (since = Date.now());
    else if (token && Date.now() - since >= 1_500) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return token;
}

/** What a saved login holds, by name only: cookies by site, and the keys kept per origin. Never a value. */
export async function loginSummary(file: string): Promise<{ text: string; token: boolean }> {
  const state = JSON.parse(await readFile(file, "utf8")) as { cookies?: { name: string; domain: string }[]; origins?: { origin: string; localStorage?: { name: string; value: string }[] }[] };
  const beside = sessionFileOf(file);
  const sessions = (existsSync(beside) ? JSON.parse(await readFile(beside, "utf8")) : {}) as Record<string, Record<string, string>>;
  const cookies = state.cookies ?? [];
  const sites = [...new Set(cookies.map((c) => c.domain.replace(/^\./, "")))];
  const local = (state.origins ?? []).map((o) => [o.origin, o.localStorage ?? []] as const);
  const keys = [...local.flatMap(([, l]) => l.map((x) => [x.name, x.value] as const)), ...Object.values(sessions).flatMap((s) => Object.entries(s))];
  const token = keys.some(([k, v]) => TOKENISH.test(k) || /eyJ[\w-]{10,}\.[\w-]{10,}\./.test(v)) || cookies.some((c) => TOKENISH.test(c.name));
  const parts = [
    `${cookies.length} cookie(s)${sites.length ? ` (${sites.slice(0, 4).join(", ")}${sites.length > 4 ? " …" : ""})` : ""}`,
    `local storage: ${local.reduce((n, [, l]) => n + l.length, 0)} key(s)`,
    `session storage: ${Object.values(sessions).reduce((n, s) => n + Object.keys(s).length, 0)} key(s)`,
  ];
  return { text: parts.join(", "), token };
}

/** Save the login of a context: `file` (Playwright's storage state) and, beside it, the app's session storage. */
export async function saveLogin(ctx: BrowserContext, file: string, isApp: (url: string) => boolean): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  // some apps keep tokens in IndexedDB; keys that cannot be copied make that part fail
  const state = await ctx.storageState({ indexedDB: true }).catch(() => ctx.storageState());
  await writeFile(file, JSON.stringify(state, null, 2), "utf8");
  const sessions: Record<string, Record<string, string>> = {};
  for (const p of ctx.pages()) {
    if (p.isClosed() || !isApp(p.url())) continue;
    const items = (await p.evaluate(() => Object.entries({ ...sessionStorage })).catch(() => [])) as [string, string][];
    // a login that is under way in this tab is not one to go on with elsewhere
    const kept = items.filter(([k]) => k !== MARK && !/interaction\.status/.test(k));
    if (kept.length) sessions[new URL(p.url()).origin] = Object.fromEntries(kept);
  }
  const beside = sessionFileOf(file);
  if (Object.keys(sessions).length) await writeFile(beside, JSON.stringify(sessions), "utf8");
  else await rm(beside, { force: true });
}
