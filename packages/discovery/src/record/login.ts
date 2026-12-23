/**
 * Logging in before a walk. The app may have a login page of its own, or send people to another site
 * (Microsoft, Google, Okta, a company's own), as a page or a popup, and come back with a code it still has
 * to exchange. kbx waits until the app itself is there and quiet, records nothing meanwhile, and keeps the
 * login for the next run.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import type { Page, Request } from "playwright-core";
import { login, type RoleLogin } from "../runtime/plugin.js";
import { loginStored, loginSummary, saveLogin, slugOf, type BrowserHost } from "../runtime/browser.js";
import { globMatch } from "../runtime/routes.js";
import { CONTINUE_BINDING, loginPromptScript } from "./inject.js";

export const DEFAULT_LOGIN_PATHS = ["/login", "/signin", "/sign-in", "/auth/**", "/account/login", "/users/sign_in"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface LoginOptions {
  baseUrl: string;
  /** Repository root: a role's storage state is relative to it. */
  repo: string;
  /** Recordings folder: logins are kept beside it unless `authDir` says where. */
  dir: string;
  role?: { name?: string } & RoleLogin;
  authDir?: string;
  /** Routes that are the login page (globs). */
  loginPaths?: string[];
  /** Sites people log in on, besides the known ones. */
  loginOrigins?: string[];
  /** Other sites that are part of the app. */
  appOrigins?: string[];
  apiOrigins?: string[];
  /** Shown (a selector) or open (a path glob) only when logged in. Without it kbx judges by what it sees. */
  loggedIn?: string;
  headless?: boolean;
  allowMutations?: boolean;
  /** Changing requests (POST, PUT …) to let through all the same: path globs ("/api/auth/**"). For calls that only read, or that log in. */
  allowPosts?: string[];
  pageTimeoutMs?: number;
  /** How long to wait for the person to log in (default 10 minutes). */
  loginTimeoutMs?: number;
  /** Tests: log in for the person (the prompt is shown all the same). */
  onLogin?: (page: Page) => Promise<void>;
}

const LOGIN_SITES = /(^|\.)(login\.microsoftonline\.(com|us|cn)|login\.partner\.microsoftonline\.cn|login\.live\.com|login\.microsoft\.com|login\.windows\.net|b2clogin\.com|ciamlogin\.com|accounts\.google\.com|(oauth2|securetoken|identitytoolkit)\.googleapis\.com|okta\.com|oktapreview\.com|okta-emea\.com|auth0\.com|onelogin\.com|pingidentity\.com|pingone\.(com|eu|asia|ca)|amazoncognito\.com|duosecurity\.com)$/i;
/** Endpoints of the OpenID Connect protocol: they give out tokens and change nothing in the app. */
const TOKEN_PATHS = /\/(oauth2?|connect|openid-connect)\/([^/]+\/)*token$/i;

/** A request to a login site or for a token: let through also when nothing may be changed, or the login runs out. */
export function isSignOn(url: string, loginOrigins: string[] = []): boolean {
  const u = new URL(url);
  return LOGIN_SITES.test(u.hostname) || TOKEN_PATHS.test(u.pathname) || loginOrigins.some((x) => new URL(x).origin === u.origin);
}

/** Is this address in the app (not on a login site)? */
export function isAppUrl(url: string, o: Pick<LoginOptions, "baseUrl" | "appOrigins" | "loginOrigins">): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const base = new URL(o.baseUrl);
  if ((o.loginOrigins ?? []).some((x) => new URL(x).origin === u.origin)) return false;
  // http://app sends to https://app
  const sameHost = u.hostname === base.hostname && !u.port && !base.port && /^https?:$/.test(u.protocol);
  return u.origin === base.origin || sameHost || (o.appOrigins ?? []).some((x) => new URL(x).origin === u.origin);
}

/** Coming back from the login site, the address carries a code the app still has to exchange. */
export const finishing = (u: URL) => {
  const q = `${u.search}&${u.hash.replace(/^#\/?/, "")}`;
  return /[?&](code|id_token|access_token|SAMLResponse)=/.test(q) && /[?&](state|session_state|client_info)=/.test(q);
};

const PROVIDER = /^((sign|log)[ -]?in|continue|connect) (with|using|via) .+/i;
const SIGN_IN = /^(sign|log)[ -]?in$/i;

/** Why the page is not the app for someone logged in; undefined when it is. */
export async function loginWall(page: Page, o: LoginOptions, statuses: number[] = []): Promise<string | undefined> {
  let u: URL;
  try {
    u = new URL(page.url());
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(u.protocol)) return undefined;
  if (!isAppUrl(u.href, o)) return `sent to ${u.hostname}`;
  if ((o.loginPaths ?? DEFAULT_LOGIN_PATHS).some((g) => globMatch(g, u.pathname))) return `sent to ${u.pathname}`;
  if (finishing(u)) return "the login is being finished";
  const shown = (l: ReturnType<Page["locator"]>) => l.first().isVisible().catch(() => false);
  if (o.loggedIn) {
    const there = /^\/(?!\/)/.test(o.loggedIn) ? globMatch(o.loggedIn, u.pathname) : await shown(page.locator(o.loggedIn));
    return there ? undefined : `${o.loggedIn} (record.loggedIn) is not there`;
  }
  if (await shown(page.locator("input[type=password]"))) return "a password field is shown";
  // a start page with a button to log in; a plain "Sign in" may also be on a public page, so only when a role is asked for
  for (const name of [PROVIDER, ...(o.role?.name ? [SIGN_IN] : [])])
    for (const role of ["button", "link"] as const) {
      const l = page.getByRole(role, { name });
      if (await shown(l)) return `“${(await l.first().innerText().catch(() => "")).trim().slice(0, 40) || "Sign in"}” is shown`;
    }
  if (statuses.some((s) => s === 401 || s === 403)) return "the API answered 401/403";
  return undefined;
}

/** Paths of logging in and keeping the login: with the app's own backend too (a token exchange after Microsoft's sign-in). */
const AUTH_PATH = /\/(signin-|signin\b|sign-in|oauth2?\b|oidc\b|saml|tokens?\b|refresh|session\b|sessions\b|login\b|logon\b|sso\b|auth\b|authenticate|authorize|connect\/token|\.auth\/)/i;
/** Paths of calls that read with a POST: a search, a list, a query, Get… in .NET. */
const READ_PATH = /\/(search|query|queries|find|lookup|filter|list|count|fetch)(\/|$)/i;
/** GetOrders, get-orders, get_orders: not getaway. */
const GET_PATH = /\/[Gg]et([A-Z]|[-_][a-z])[^/]*$/;

/**
 * May a changing request go through while kbx changes nothing? Logging in and keeping the login, a GraphQL query
 * (not a mutation), a POST that reads, a known login site, or a path the person allowed (record.allowPosts).
 */
export function mayPass(method: string, url: string, body: string | null | undefined, o: Pick<LoginOptions, "allowPosts" | "loginOrigins">): boolean {
  if (SAFE_METHODS.has(method)) return true;
  if (isSignOn(url, o.loginOrigins)) return true;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if ((o.allowPosts ?? []).some((g) => globMatch(g, u.pathname))) return true;
  if (AUTH_PATH.test(u.pathname)) return true;
  if (method === "POST" && /graphql/i.test(u.pathname)) return !!body && !/(^|"query"\s*:\s*")\s*mutation\b/.test(body.trimStart()) && /\bquery\b|\{/.test(body);
  return method === "POST" && (READ_PATH.test(u.pathname) || GET_PATH.test(u.pathname));
}

export const loginFileOf = (o: Pick<LoginOptions, "authDir" | "dir">, role?: string) => path.join(o.authDir ?? path.join(path.dirname(o.dir), "auth"), `${slugOf(role)}.json`);

/**
 * A login the walk can use: the role's storage state, its form login (from environment variables),
 * the saved login or browser profile of an earlier run if it still works, or the person logging in by hand
 * while kbx waits. Done in a window that records nothing. Returns the login's file.
 */
export async function ensureLogin(host: BrowserHost, o: LoginOptions, log: (m: string) => void): Promise<string> {
  const base = new URL(o.baseUrl);
  const name = o.role?.name ?? "default";
  const saved = loginFileOf(o, o.role?.name);
  if (o.role?.storageState) return path.resolve(o.repo, o.role.storageState);
  const known = existsSync(saved) || host.hasProfile(o.role?.name);
  // a scripted login starts clean: with the saved login loaded, the login page would only redirect away
  const ctx = await host.open({ login: !o.role?.login && existsSync(saved) ? saved : undefined, role: o.role?.name });
  const isApp = (url: string) => isAppUrl(url, o);
  try {
    if (o.role?.login) {
      log(`logging in as ${name}`);
      await login(ctx, base, o.role.login);
      await saveLogin(ctx, saved, isApp);
      return saved;
    }
    // nothing in the app is changed: changing requests only to log in
    const loginPaths = o.loginPaths ?? DEFAULT_LOGIN_PATHS;
    const forLogin = (req: Request) => {
      const to = new URL(req.url());
      if (to.origin !== base.origin) return true;
      let from: URL | undefined;
      try {
        from = new URL(req.frame().url());
      } catch {
        /* no frame yet */
      }
      // the login site posting its answer back (/signin-oidc), the login page, or the app fetching its session
      if (from && /^https?:$/.test(from.protocol) && from.origin !== base.origin) return true;
      return [from?.pathname ?? "/", to.pathname].some((p) => loginPaths.some((g) => globMatch(g, p))) || isSignOn(req.url(), o.loginOrigins) || /\/(signin-|oauth|oidc|saml|token\b|session\b|login\b|sso\b)/i.test(to.pathname);
    };
    const blocked = new Set<string>();
    if (!o.allowMutations)
      await ctx.route("**/*", (route) => {
        const r = route.request();
        if (SAFE_METHODS.has(r.method()) || forLogin(r) || mayPass(r.method(), r.url(), r.postData(), o)) return route.continue();
        const key = `${r.method()} ${new URL(r.url()).pathname}`;
        if (!blocked.has(key)) {
          blocked.add(key);
          log(`blocked ${key} while logging in (kbx changes nothing in the app). If the login needs it, allow it: record.allowPosts: ["${new URL(r.url()).pathname}"]`);
        }
        return route.abort("blockedbyclient");
      });

    const statuses: number[] = [];
    let ok = 0;
    /** API calls that succeeded since the page last navigated: a 401 before the token is ready, then a retry that works, is logged in. */
    let okHere = 0;
    const api = new Set([base.origin, ...[...(o.apiOrigins ?? []), ...(o.appOrigins ?? [])].map((x) => new URL(x).origin)]);
    ctx.on("response", (r) => {
      if (!/^(fetch|xhr)$/.test(r.request().resourceType()) || !api.has(new URL(r.url()).origin)) return;
      statuses.push(r.status());
      if (r.status() < 300) ok++, okHere++;
    });
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    // what the API answered before going to the login site and back is over
    page.on("framenavigated", (f) => void (f === page.mainFrame() && ((statuses.length = 0), (okHere = 0))));
    const quiet = () => page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    await page.goto(base.href, { waitUntil: "domcontentloaded", timeout: o.pageTimeoutMs ?? 30_000 });
    await quiet();

    // an app may go to the login site only after it has started; and with a login that still works it goes there
    // and comes back by itself
    const patience = Date.now() + (known ? 10_000 : 0);
    let wall: string | undefined;
    for (let clear = 0; ; await page.waitForTimeout(250)) {
      wall = await loginWall(page, o, okHere ? [] : statuses);
      if (!wall) {
        clear ||= Date.now();
        if (Date.now() - clear >= 1_500) break;
      } else {
        clear = 0;
        if (Date.now() >= patience) break;
      }
    }
    if (!wall) {
      if (known) log(`saved login for ${name} still works`);
      await saveLogin(ctx, saved, isApp);
      return saved;
    }
    if (o.headless && !o.onLogin) throw new Error(`login needed (${wall}), and without a window nobody can log in: run once without --headless and log in as ${name}`);

    // the person logs in; kbx waits and records nothing
    log(`login needed (${wall}): log in as ${name} in the browser, then press Continue`);
    let pressed = false;
    const prompt = loginPromptScript(`kbx: log in as ${name}, then press Continue. Nothing is recorded while you log in.`);
    await ctx.exposeBinding(CONTINUE_BINDING, () => void (pressed = true));
    await ctx.addInitScript({ content: prompt });
    await page.evaluate(prompt).catch(() => {});
    if (o.onLogin) await o.onLogin(page);
    const until = Date.now() + (o.loginTimeoutMs ?? 600_000);
    let clearSince = 0;
    let okBefore = 0;
    let told = "";
    while (Date.now() < until) {
      if (page.isClosed()) throw new Error("the browser was closed before logging in");
      if (pressed) break;
      wall = await loginWall(page, o);
      if (!wall) {
        if (!clearSince) {
          clearSince = Date.now();
          okBefore = ok;
        }
        // in: the app is back and its API answered, or it stayed for a moment
        if ((ok > okBefore && Date.now() - clearSince > 1_000) || Date.now() - clearSince > 3_000) break;
      } else {
        clearSince = 0;
        for (const p of ctx.pages()) {
          const code = isApp(p.url()) ? undefined : ((await p.locator("body").innerText({ timeout: 500 }).catch(() => "")).match(/AADSTS\d+/) ?? [])[0];
          if (code && code !== told) log(`Microsoft refused the login (${(told = code)}): the page in the browser says why`);
        }
      }
      await page.waitForTimeout(500);
    }
    if (Date.now() >= until) throw new Error(`no login within ${Math.round((o.loginTimeoutMs ?? 600_000) / 60_000)} min (${wall ?? "the app did not stay open"}). If you were logged in, tell kbx how to see it: record.loggedIn, e.g. "text=Sign out"`);
    await quiet();
    // the app may still be exchanging the code from the login site for its token
    const stored = await loginStored(ctx, isApp);
    await saveLogin(ctx, saved, isApp);
    const kept = await loginSummary(saved);
    log(`login saved for the next run: ${saved} (${kept.text})`);
    if (!stored && !kept.token)
      log(`no token or login cookie was found in what the app keeps: if the pages that follow ask for the login again, the app may keep its login in memory only, or a call it needs was blocked (see "blocked" above; record.allowPosts)`);
    return saved;
  } finally {
    await ctx.close().catch(() => {});
  }
}
