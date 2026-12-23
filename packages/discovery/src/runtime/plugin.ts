/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Browser, BrowserContext, Page, Request } from "playwright-core";
import { makeId, stableHash, type EdgeType, type KbNode, type NodeDraft } from "@kbx/spec";
import { definePlugin, pluginAssetPath, type DiscoveryContext } from "../plugin.js";
import { browserConfig, launch, pageOptions, pickBrowser, type BrowserSetting } from "./browser.js";
import { loadPlaywright, NEEDS_PLAYWRIGHT } from "./playwright.js";
import { globMatch, matchRoute, templateOf, type Routable } from "./routes.js";

export { launch, pickBrowser } from "./browser.js";
export { loadPlaywright, NEEDS_PLAYWRIGHT, type Playwright } from "./playwright.js";

export const RUNTIME_PLUGIN_ID = "discovery.runtime";

export interface RuntimeOptions {
  /** Where the running app is, e.g. http://localhost:5173. Required. */
  baseUrl: string;
  /** Optional command that starts the app (run in the repo root, stopped afterwards). */
  start?: string;
  startTimeoutMs?: number;
  /** Extra entry paths besides "/" and the routes static discovery found. */
  paths?: string[];
  /** Paths never visited (globs), e.g. ["/logout", "/admin/danger/**"]. */
  ignore?: string[];
  maxPages?: number;
  /** Concrete URLs visited per route template (/orders/1, /orders/2 … count as one route). */
  perRoute?: number;
  /** "chromium" (bundled via `npx playwright install chromium`), "msedge" or "chrome", or settings (BrowserConfig). Tried in order when omitted. */
  browser?: BrowserSetting;
  headless?: boolean;
  /** Time to let the page settle after load (ms). */
  settleMs?: number;
  /**
   * Allow POST/PUT/PATCH/DELETE issued by pages while loading. Off: they are recorded, then blocked.
   * Only accepted together with `testEnvironment: true`: never let the crawler change real data.
   */
  allowMutations?: boolean;
  /** Declares that baseUrl is a disposable test environment (required for allowMutations). */
  testEnvironment?: boolean;
  screenshots?: boolean;
  /**
   * Put the screenshots in the KB (kb/_assets) and show them on the screen pages. Default false: a screen of
   * the running app can show real customer data, and the KB is committed and shared, so screenshots stay in
   * the work folder (.kbx/screenshots), which is never committed.
   */
  screenshotsInKb?: boolean;
  /**
   * Click each visible button once (fresh page per click) to learn which API each UI action calls.
   * Mutating requests stay blocked unless allowMutations is set, so clicks cannot change server data
   * over HTTP. Buttons matching `avoid` (logout, …) are never clicked. Off by default.
   */
  explore?: boolean;
  /** Button labels never clicked in explore mode (case-insensitive regex source). */
  avoid?: string;
  maxActionsPerPage?: number;
  /** Logged-in crawling. Credentials come from environment variables, never from config files. */
  auth?: RoleLogin;
  /**
   * Crawl once per role, each in its own browser session: what each role can reach, and what it is
   * turned away from (sent to the login page, 401/403). A role without storageState or login crawls
   * anonymously. Overrides `auth`.
   */
  roles?: ({ name: string } & RoleLogin)[];
}

export interface RoleLogin {
  /** Playwright storage state file (cookies/localStorage), relative to the repo. */
  storageState?: string;
  login?: {
    path: string;
    /** selector -> value; "${ENV_NAME}" is replaced from the environment. */
    fill: Record<string, string>;
    submit: string;
    /** Selector or path to wait for after submitting. */
    waitFor?: string;
  };
}

interface Observation {
  url: string;
  template: string;
  title: string;
  heading: string;
  calls: { method: string; url: string; path: string; status?: number; blocked?: boolean; crossOrigin: boolean; via?: string }[];
  links: string[];
  forms: { name: string; fields: { name: string; type: string; label: string; required: boolean }[]; submit: string }[];
  actions: string[];
  screenshot?: Uint8Array;
  error?: string;
  /** The role this visit was made as (when roles are configured). */
  role?: string;
  /** The role was turned away: sent elsewhere (e.g. the login page) or refused with 401/403. */
  denied?: string;
}

/**
 * Brownfield runtime discovery: drives the running app in a real browser, reads every page it can
 * reach, and records what the UI actually shows and calls. It is read-only by design: it follows
 * links, never clicks buttons or submits forms, and blocks mutating requests unless allowed.
 */
export const runtimePlugin = definePlugin({
  id: RUNTIME_PLUGIN_ID,
  mode: "brownfield",
  description: "Crawls the running app with Playwright: pages, navigation, API calls, forms (read-only)",
  async discover(ctx) {
    const o = ctx.options as unknown as RuntimeOptions;
    if (!o.baseUrl) throw new Error(`${RUNTIME_PLUGIN_ID}: set discovery.options.runtime.baseUrl in kbx.config.json (e.g. "http://localhost:5173")`);
    if (o.allowMutations && o.testEnvironment !== true)
      throw new Error(`${RUNTIME_PLUGIN_ID}: allowMutations lets the crawler change data; it is only accepted for a disposable test environment. Set "testEnvironment": true as well if ${o.baseUrl} is one.`);
    const base = new URL(o.baseUrl);
    const warnings: string[] = [];
    const { nodes } = await ctx.kb.loadAll();

    const pages: (Routable & { node: KbNode })[] = nodes
      .filter((n) => n.fm.type === "Page" && typeof n.fm.attrs.route === "string")
      .map((n) => ({ id: n.fm.id, template: n.fm.attrs.route as string, node: n }));
    const endpoints: (Routable & { node: KbNode })[] = nodes
      .filter((n) => n.fm.type === "Endpoint" && typeof n.fm.attrs.path === "string")
      .map((n) => ({ id: n.fm.id, template: n.fm.attrs.path as string, method: String(n.fm.attrs.method ?? "").toUpperCase() || undefined, node: n }));

    // fail before starting the app when there is nothing to crawl it with
    if (!(await loadPlaywright([ctx.repo]))) throw new Error(NEEDS_PLAYWRIGHT);
    const app = o.start ? await startApp(o.start, ctx.repo, base, o.startTimeoutMs ?? 120_000, ctx.log) : undefined;
    let browser: Browser | undefined;
    try {
      if (!app) await waitForUrl(base, 5_000).catch(() => {
        throw new Error(`${RUNTIME_PLUGIN_ID}: nothing answers at ${base.href}. Start the app first, or set "start" (e.g. "npm run dev").`);
      });
      browser = await launch(o, ctx.log, ctx.repo);
      const roles: ({ name?: string } & RoleLogin)[] = o.roles?.length ? o.roles : [{ ...o.auth }];
      const observations: Observation[] = [];
      for (const role of roles) {
        const context = await browser.newContext({
          ...pageOptions(browserConfig(o.browser), o.headless ?? true),
          storageState: role.storageState ? path.resolve(ctx.repo, role.storageState) : undefined,
        });
        try {
          if (role.name) ctx.log(`crawling as ${role.name}`);
          if (role.login) await login(context, base, role.login);
          const loginPath = role.login?.path ?? o.roles?.find((r) => r.login)?.login?.path;
          for (const x of await crawl(context, base, o, pages, ctx, loginPath)) observations.push(role.name ? { ...x, role: role.name } : x);
        } finally {
          await context.close().catch(() => {});
        }
      }
      await writeRawObservations(ctx.workDir, observations.map(({ screenshot: _s, ...x }) => x));
      // screenshots stay on this machine unless screenshotsInKb: a screen can show real customer data
      if (!o.screenshotsInKb) {
        await writeLocalShots(ctx.workDir, observations);
        // screenshots an earlier version put in the KB leave it (they can show customer data)
        const old = ctx.kb.abs(pluginAssetPath(RUNTIME_PLUGIN_ID, "screenshots"));
        if (existsSync(old)) {
          await rm(old, { recursive: true, force: true });
          warnings.push(`removed the screenshots an earlier run put in the KB (${pluginAssetPath(RUNTIME_PLUGIN_ID, "screenshots")}); they stay in ${path.join(ctx.workDir, "screenshots")}. If they were committed, they remain in the git history`);
        }
      }
      return toDrafts(observations, { pages, endpoints, base, o, warnings, kbNodes: nodes });
    } finally {
      await browser?.close().catch(() => {});
      if (app) stopApp(app);
    }
  },
});

// ---------------------------------------------------------------- crawling

async function crawl(context: BrowserContext, base: URL, o: RuntimeOptions, pages: Routable[], ctx: DiscoveryContext, loginPath?: string): Promise<Observation[]> {
  const maxPages = o.maxPages ?? 60;
  const perRoute = o.perRoute ?? 1;
  const ignore = ["/logout", "/signout", "/sign-out", "**/logout", ...(o.ignore ?? [])];
  const seeds = ["/", ...(o.paths ?? []), ...pages.map((p) => p.template).filter((t) => !/[:{*]/.test(t))];
  const queue = [...new Set(seeds)];
  const seenUrl = new Set<string>();
  const perTemplate = new Map<string, number>();
  const out: Observation[] = [];

  while (queue.length && out.length < maxPages) {
    const p = queue.shift()!;
    if (seenUrl.has(p) || ignore.some((g) => globMatch(g, p))) continue;
    seenUrl.add(p);
    const tpl = matchRoute(p, pages)?.template ?? templateOf(p);
    if ((perTemplate.get(tpl) ?? 0) >= perRoute) continue;
    perTemplate.set(tpl, (perTemplate.get(tpl) ?? 0) + 1);

    ctx.progress?.(`crawl ${out.length + 1}/${Math.min(maxPages, out.length + queue.length + 1)} ${p}`);
    const obs = await visit(context, new URL(p, base), tpl, o, loginPath);
    out.push(obs);
    if (!obs.denied) for (const l of obs.links) if (!seenUrl.has(l)) queue.push(l);
  }
  // deterministic order regardless of crawl timing
  return out.sort((a, b) => a.template.localeCompare(b.template) || a.url.localeCompare(b.url));
}

/** A page whose network traffic, popups and dialogs are recorded into `obs`. */
async function instrument(context: BrowserContext, url: URL, obs: Observation, o: RuntimeOptions): Promise<Page> {
  const page = await context.newPage();
  const record = (r: Request, blocked = false) => {
    const t = r.resourceType();
    const u = new URL(r.url());
    const isApi = t === "fetch" || t === "xhr" || t === "eventsource" || t === "websocket";
    // window.open("/api/…") and direct downloads show up as documents outside the visited page
    const isDocApi = t === "document" && u.pathname !== url.pathname && u.origin === url.origin;
    if (!isApi && !isDocApi) return;
    obs.calls.push({ method: r.method(), url: u.href, path: u.pathname, blocked, crossOrigin: u.origin !== url.origin });
  };
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (!o.allowMutations && !["GET", "HEAD", "OPTIONS"].includes(r.method())) {
      record(r, true);
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  page.on("request", (r) => {
    if (["GET", "HEAD", "OPTIONS"].includes(r.method()) || o.allowMutations) record(r);
  });
  page.on("response", (res) => {
    const c = obs.calls.find((x) => x.url === res.url() && x.status === undefined);
    if (c) c.status = res.status();
  });
  // window.open(...) is recorded as a call, then the popup is closed. Dialogs/downloads are refused.
  // window.open(): the popup's navigation request fires on the context before its frame exists,
  // so it is caught there (pages are visited one at a time, so it belongs to this page).
  const onContextRequest = (r: Request) => {
    if (!r.isNavigationRequest()) return;
    let owner: Page | undefined;
    try {
      owner = r.frame().page();
    } catch {
      owner = undefined; // frame not created yet: a new window
    }
    if (owner === page) return;
    const u = new URL(r.url());
    if (u.protocol.startsWith("http")) obs.calls.push({ method: r.method(), url: u.href, path: u.pathname, crossOrigin: u.origin !== url.origin });
  };
  context.on("request", onContextRequest);
  page.once("close", () => context.off("request", onContextRequest));
  page.on("popup", (p) => void p.waitForLoadState("domcontentloaded", { timeout: 3_000 }).catch(() => {}).finally(() => void p.close().catch(() => {})));
  page.on("dialog", (d) => void d.dismiss());
  page.on("download", (d) => void d.cancel());
  return page;
}

async function settle(page: Page, o: RuntimeOptions) {
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(o.settleMs ?? 500);
}

const DEFAULT_AVOID = "log ?out|sign ?out|delete account|unsubscribe";

async function visit(context: BrowserContext, url: URL, template: string, o: RuntimeOptions, loginPath?: string): Promise<Observation> {
  const obs: Observation = { url: url.pathname, template, title: "", heading: "", calls: [], links: [], forms: [], actions: [] };
  const page = await instrument(context, url, obs, o);
  try {
    const res = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await settle(page, o);
    const landed = new URL(page.url()).pathname;
    if (res && (res.status() === 401 || res.status() === 403)) obs.denied = `refused (${res.status()})`;
    // sent to the login page (server redirect, or a client-side route guard after load)
    else if (landed !== url.pathname && (landed === loginPath || /(^|\/)(log-?in|sign-?in|auth)(\/|$)/i.test(landed)) && url.pathname !== loginPath)
      obs.denied = `sent to ${landed}`;
    if (obs.denied) {
      obs.calls = [];
      return obs;
    }
    const info = await page.evaluate(() => {
      const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
      const labelFor = (el: Element) => {
        const id = el.getAttribute("id");
        const lab = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : el.closest("label");
        return text(lab) || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
      };
      const visible = (el: Element) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      return {
        title: document.title,
        heading: text(document.querySelector("h1")),
        links: [...document.querySelectorAll("a[href]")].map((a) => (a as HTMLAnchorElement).href),
        forms: [...document.querySelectorAll("form")].filter(visible).map((f, i) => ({
          name: f.getAttribute("name") || f.getAttribute("aria-label") || f.getAttribute("id") || text(f.querySelector("button[type=submit], button:not([type]), input[type=submit]")) || `form ${i + 1}`,
          fields: [...f.querySelectorAll("input, select, textarea")]
            .filter((el) => !["hidden", "submit", "button"].includes((el as HTMLInputElement).type))
            .map((el) => ({
              name: el.getAttribute("name") || el.getAttribute("id") || labelFor(el) || el.tagName.toLowerCase(),
              type: el.tagName === "INPUT" ? (el as HTMLInputElement).type : el.tagName.toLowerCase(),
              label: labelFor(el),
              required: (el as HTMLInputElement).required,
            })),
          submit: text(f.querySelector("button[type=submit], button:not([type]), input[type=submit]")) || (f.querySelector("input[type=submit]") as HTMLInputElement | null)?.value || "",
        })),
        actions: [...document.querySelectorAll("button, [role=button], input[type=button]")]
          .filter((b) => visible(b) && !b.closest("form"))
          .map((b) => text(b) || b.getAttribute("aria-label") || "")
          .filter(Boolean),
      };
    });
    obs.title = info.title;
    obs.heading = info.heading;
    obs.forms = info.forms;
    obs.actions = [...new Set(info.actions)].slice(0, 30);
    obs.links = [
      ...new Set(
        info.links
          .map((h) => {
            try {
              const u = new URL(h);
              return u.origin === url.origin && !/\.(pdf|zip|csv|xlsx?|png|jpe?g|svg)$/i.test(u.pathname) ? u.pathname : undefined;
            } catch {
              return undefined;
            }
          })
          .filter((x): x is string => !!x && x !== url.pathname),
      ),
    ].sort();
    if (o.screenshots !== false) obs.screenshot = await page.screenshot({ type: "png", animations: "disabled" });
  } catch (e) {
    obs.error = (e as Error).message.split("\n")[0]!;
  } finally {
    await page.close();
  }
  if (o.explore && !obs.error) await explore(context, url, obs, o);
  return obs;
}

/** Click each action once on a fresh copy of the page; calls made after the click belong to it. */
async function explore(context: BrowserContext, url: URL, obs: Observation, o: RuntimeOptions) {
  const avoid = new RegExp(o.avoid ?? DEFAULT_AVOID, "i");
  const labels = obs.actions.filter((a) => !avoid.test(a)).slice(0, o.maxActionsPerPage ?? 10);
  for (const label of labels) {
    const before = obs.calls.length;
    const page = await instrument(context, url, obs, o);
    try {
      await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await settle(page, o);
      obs.calls.length = before; // drop the reload's own traffic, already recorded on the first visit
      await page.getByRole("button", { name: label, exact: true }).first().click({ timeout: 3_000 });
      await settle(page, o);
      for (const c of obs.calls.slice(before)) c.via = label;
    } catch {
      obs.calls.length = Math.min(obs.calls.length, before);
    } finally {
      await page.close();
    }
  }
}

/** Log in through the app's form; `${ENV}` placeholders are filled from the environment, never stored. */
export async function login(context: BrowserContext, base: URL, l: NonNullable<RoleLogin["login"]>) {
  const page: Page = await context.newPage();
  await page.goto(new URL(l.path, base).href, { waitUntil: "domcontentloaded" });
  for (const [sel, raw] of Object.entries(l.fill)) {
    const value = raw.replace(/\$\{(\w+)\}/g, (_m, k: string) => {
      const v = process.env[k];
      if (v === undefined) throw new Error(`${RUNTIME_PLUGIN_ID}: login needs environment variable ${k}`);
      return v;
    });
    await page.fill(sel, value);
  }
  await page.click(l.submit);
  if (l.waitFor?.startsWith("/")) await page.waitForURL((u) => u.pathname.startsWith(l.waitFor!), { timeout: 30_000 });
  else if (l.waitFor) await page.waitForSelector(l.waitFor, { timeout: 30_000 });
  else await page.waitForLoadState("networkidle").catch(() => {});
  await page.close();
}

// ---------------------------------------------------------------- drafts

/** The menu and header the screens share (the layout), as one page. */
export const SHELL_PAGE = "PAGE-shell";

function toDrafts(
  obs: Observation[],
  env: { pages: (Routable & { node: KbNode })[]; endpoints: (Routable & { node: KbNode })[]; base: URL; o: RuntimeOptions; warnings: string[]; kbNodes: KbNode[] },
) {
  const drafts = new Map<string, NodeDraft>();
  const assets: { path: string; data: Uint8Array }[] = [];
  const known = new Set(env.kbNodes.map((n) => n.fm.id));
  // Identity attrs (route, method, path) belong to whoever created the node. Emitting them only
  // for our own nodes keeps reruns stable and never fights static discovery over its fields.
  const origin = new Map(env.kbNodes.map((n) => [n.fm.id, n.fm.origin]));
  const ours = (id: string) => !origin.has(id) || origin.get(id) === RUNTIME_PLUGIN_ID;
  const pageIdOf = (tpl: string) => env.pages.find((p) => p.template === tpl)?.id ?? makeId("Page", tpl === "/" ? "home" : tpl.replace(/:param/g, "detail"));
  const stats = { pages: 0, newPages: 0, apiCalls: 0, newEndpoints: 0, blocked: 0, forms: 0, errors: 0 };

  // roles: one Role node each, and per page which roles got in and which were turned away
  const roleNames = env.o.roles?.length ? env.o.roles.map((r) => r.name) : [];
  for (const name of roleNames)
    drafts.set(makeId("Role", name), { id: makeId("Role", name), type: "Role", title: name, evidence: { runtime: [`crawled as ${name}`] }, confidence: 0.6 });
  const deniedBy = new Map<string, Observation[]>();
  for (const x of obs) if (x.denied) deniedBy.set(x.template, [...(deniedBy.get(x.template) ?? []), x]);
  for (const [tpl, ds] of deniedBy)
    if (!obs.some((x) => x.template === tpl && !x.denied)) env.warnings.push(`${tpl}: no crawled role could open it (${[...new Set(ds.map((d) => `${d.role ?? "anonymous"}: ${d.denied}`))].join("; ")})`);

  const byTemplate = new Map<string, Observation[]>();
  for (const x of obs) if (!x.denied) byTemplate.set(x.template, [...(byTemplate.get(x.template) ?? []), x]);

  // the menu and header: a link found on most screens is the layout's, not each screen's own way on. It goes once
  // on a "Menu and header" page; each screen keeps only the links of its own content (a row that opens a detail)
  const targetOf = (l: string) => env.pages.find((p) => matchRoute(l, [p]))?.template ?? templateOf(l);
  const linkedFrom = new Map<string, Set<string>>();
  for (const [tpl, list] of byTemplate)
    for (const x of list) for (const l of x.links) {
      const t = targetOf(l);
      if (byTemplate.has(t) && t !== tpl) linkedFrom.set(t, (linkedFrom.get(t) ?? new Set()).add(tpl));
    }
  const shell = new Set(byTemplate.size >= 3 ? [...linkedFrom].filter(([t, from]) => from.size >= Math.max(2, Math.ceil(0.6 * (byTemplate.size - 1))) && t).map(([t]) => t) : []);
  if (shell.size)
    drafts.set(SHELL_PAGE, {
      id: SHELL_PAGE,
      type: "Page",
      title: "Menu and header",
      attrs: { shell: true },
      edges: { navigates_to: [...shell].sort().map(pageIdOf) },
      evidence: { runtime: [`links found on ${Math.max(...[...shell].map((t) => linkedFrom.get(t)!.size))} of ${byTemplate.size} screens`] },
      blocks: { runtime: { heading: "What the running app shows", content: `The menu and header, on most screens. They lead to: ${[...shell].sort().map((t) => `\`${t}\``).join(", ")}.` } },
      confidence: 0.6,
    });

  for (const [tpl, list] of byTemplate) {
    const first = list[0]!;
    const id = pageIdOf(tpl);
    const edges: Partial<Record<EdgeType, string[]>> = {};
    const add = (rel: EdgeType, target: string) => (edges[rel] = [...new Set([...(edges[rel] ?? []), target])]);
    const callRows: string[] = [];
    const actionRows: string[] = [];
    if (list.every((x) => x.error)) {
      stats.errors++;
      env.warnings.push(`${first.url}: ${first.error}`);
      continue;
    }
    stats.pages++;
    if (!known.has(id)) stats.newPages++;

    for (const x of list) {
      for (const l of x.links) {
        const t = targetOf(l);
        if (byTemplate.has(t) && t !== tpl && !shell.has(t)) add("navigates_to", pageIdOf(t));
      }
      for (const c of x.calls) {
        stats.apiCalls++;
        if (c.blocked) stats.blocked++;
        // calls made by clicking an action go to their own table, keyed by the action label
        const row = (pathCell: string, result: string | number) =>
          (c.via ? actionRows : callRows).push(`${c.via ? `| “${escapeMd(c.via)}” ` : ""}| ${c.method} | ${pathCell} | ${result} |`);
        if (c.crossOrigin) {
          row(`${new URL(c.url).origin}${c.path}`, "external");
          continue;
        }
        const ep = matchRoute(c.path, env.endpoints, c.method);
        const epTpl = ep?.template ?? templateOf(c.path);
        const epId = ep?.id ?? makeId("Endpoint", `${c.method}-${epTpl.replace(/:param/g, "by-id")}`);
        add("calls", epId);
        row("`" + epTpl + "`", c.blocked ? "blocked (read-only crawl)" : (c.status ?? ""));
        const d = drafts.get(epId) ?? {
          id: epId,
          type: "Endpoint" as const,
          title: `${c.method} ${epTpl}`,
          // a runtime-only endpoint gets the same identity attrs static discovery would give it
          attrs: ours(epId) ? { method: c.method, path: epTpl } : {},
          evidence: { runtime: [] as string[] },
          tags: ours(epId) ? ["runtime-only"] : [],
          confidence: 0.6,
        };
        if (!ep && !known.has(epId) && !drafts.has(epId)) stats.newEndpoints++;
        const as = x.role ? ` as ${x.role}` : "";
        d.evidence!.runtime = [...new Set([...(d.evidence!.runtime ?? []), c.via ? `called by “${c.via}” on ${tpl}${as}` : `called from ${tpl}${as}`])];
        drafts.set(epId, d);
      }
    }

    // forms become Form nodes, part of the page
    const formIds: string[] = [];
    for (const f of first.forms) {
      stats.forms++;
      const fid = makeId("Form", `${tpl === "/" ? "home" : tpl.replace(/:param/g, "detail")}-${f.name}`);
      formIds.push(fid);
      drafts.set(fid, {
        id: fid,
        type: "Form",
        title: `${humanizePath(tpl)}: ${f.name}`,
        attrs: { fields: f.fields, submit: f.submit },
        edges: { part_of: [id] },
        evidence: { runtime: [`form on ${tpl}`] },
        blocks: { fields: { heading: "Fields", content: renderFields(f) } },
        confidence: 0.6,
      });
    }

    let shot: string | undefined;
    if (first.screenshot && env.o.screenshotsInKb) {
      const rel = `screenshots/${id}.png`;
      assets.push({ path: rel, data: first.screenshot });
      shot = pluginAssetPath(RUNTIME_PLUGIN_ID, rel);
    }

    // who can open it: when only some roles get in, the page is guarded by those roles
    let access: { roles: string[]; deniedFor: { role: string; result: string }[] } | undefined;
    if (roleNames.length) {
      const seen = [...new Set(list.map((x) => x.role).filter((r): r is string => !!r))].sort();
      const denied = (deniedBy.get(tpl) ?? []).filter((d) => d.role && !seen.includes(d.role));
      access = { roles: seen, deniedFor: uniqBy(denied.map((d) => ({ role: d.role!, result: d.denied! })), (d) => d.role).sort((a, b) => a.role.localeCompare(b.role)) };
      if (access.deniedFor.length) for (const r of seen) add("guarded_by", makeId("Role", r));
    }
    const existing = env.pages.find((p) => p.template === tpl)?.node;
    const block = renderPageBlock({ tpl, list, callRows, actionRows, formIds, shot, depth: existing ? existing.path.split("/").length - 1 : 2, explored: !!env.o.explore, access });
    drafts.set(id, {
      id,
      type: "Page",
      title: existing?.fm.title ?? humanizePath(tpl),
      attrs: { ...(ours(id) ? { route: tpl } : {}), ...(access ? { access } : {}) },
      edges,
      evidence: { runtime: access ? access.roles.map((r) => `visited ${tpl} as ${r}`) : [`visited ${tpl}`] },
      tags: ours(id) ? ["runtime-only"] : [],
      blocks: { runtime: { heading: "Observed at runtime", content: block } },
      confidence: 0.6,
      // what the page *is* (route, calls, links, forms), not volatile data it happened to show
      fingerprint: stableHash({ edges, forms: first.forms, access }),
    });
  }

  for (const x of obs) if (x.error && !env.warnings.some((w) => w.startsWith(x.url))) env.warnings.push(`${x.url}: ${x.error}`);
  const blocked = obs.flatMap((x) => x.calls.filter((c) => c.blocked).map((c) => `${c.method} ${c.path} (from ${x.template})`));
  if (blocked.length) env.warnings.push(`blocked ${blocked.length} mutating request(s) during crawl (set allowMutations to permit): ${[...new Set(blocked)].slice(0, 5).join(", ")}`);

  return { drafts: [...drafts.values()].sort((a, b) => a.id.localeCompare(b.id)), warnings: env.warnings, stats, assets };
}

function renderPageBlock(x: {
  tpl: string;
  list: Observation[];
  callRows: string[];
  actionRows: string[];
  formIds: string[];
  shot?: string;
  depth: number;
  explored: boolean;
  access?: { roles: string[]; deniedFor: { role: string; result: string }[] };
}): string {
  const first = x.list[0]!;
  const lines: string[] = [];
  const urls = [...new Set(x.list.map((l) => l.url))];
  lines.push(`Route \`${x.tpl}\`${urls.length > 1 || first.url !== x.tpl ? `, seen as ${urls.map((u) => `\`${u}\``).join(", ")}` : ""}.`);
  if (x.access) {
    lines.push(`Opened by: ${x.access.roles.map(escapeMd).join(", ") || "—"}.`);
    if (x.access.deniedFor.length) lines.push(`Turned away: ${x.access.deniedFor.map((d) => `${escapeMd(d.role)} (${escapeMd(d.result)})`).join(", ")}.`);
  }
  // headings of parameterised pages show data (e.g. "Order 42"), so only stable pages quote theirs
  if (first.heading && !x.tpl.includes(":")) lines.push(`Heading: **${escapeMd(first.heading)}**.`);
  if (x.shot) lines.push("", `![Screenshot of ${x.tpl}](${"../".repeat(x.depth)}${x.shot})`);
  const rows = [...new Set(x.callRows)].sort();
  if (rows.length) lines.push("", "**API calls while loading**", "", "| Method | Path | Result |", "|---|---|---|", ...rows);
  const acts = [...new Set(x.actionRows)].sort();
  if (acts.length) lines.push("", "**What the actions call**", "", "| Action | Method | Path | Result |", "|---|---|---|---|", ...acts);
  if (first.actions.length) lines.push("", `**Actions offered**${x.explored ? "" : " (not clicked)"}: ${first.actions.map((a) => `“${escapeMd(a)}”`).join(", ")}`);
  if (x.formIds.length) lines.push("", `**Forms**: ${first.forms.map((f) => escapeMd(f.name)).join(", ")}`);
  return lines.join("\n");
}

function renderFields(f: Observation["forms"][number]): string {
  if (!f.fields.length) return "_No input fields._";
  return [
    "| Field | Type | Label | Required |",
    "|---|---|---|---|",
    ...f.fields.map((x) => `| ${escapeMd(x.name)} | ${x.type} | ${escapeMd(x.label)} | ${x.required ? "yes" : ""} |`),
    "",
    f.submit ? `Submit button: “${escapeMd(f.submit)}”` : "",
  ].join("\n").trim();
}

function humanizePath(tpl: string): string {
  if (tpl === "/") return "Home";
  const segs = tpl.split("/").filter((s) => s && s !== ":param");
  const last = segs[segs.length - 1] ?? "page";
  const words = last.replace(/[-_]+/g, " ");
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  return tpl.endsWith(":param") ? `${name.replace(/s$/, "")} detail` : name;
}

const escapeMd = (s: string) => s.replace(/[|*_`[\]<>]/g, (c) => `\\${c}`);

function uniqBy<T>(xs: T[], key: (x: T) => string): T[] {
  return [...new Map(xs.map((x) => [key(x), x])).values()];
}

// ---------------------------------------------------------------- browser & app process

export async function waitForUrl(url: URL, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < until) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      await r.body?.cancel();
      return;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw last instanceof Error ? last : new Error(`timeout waiting for ${url.href}`);
}

export async function startApp(cmd: string, cwd: string, base: URL, timeoutMs: number, log: (m: string) => void): Promise<ChildProcess> {
  log(`starting app: ${cmd}`);
  const child = spawn(cmd, { cwd, shell: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  let output = "";
  child.stdout?.on("data", (d) => (output = (output + d).slice(-4000)));
  child.stderr?.on("data", (d) => (output = (output + d).slice(-4000)));
  try {
    await Promise.race([
      waitForUrl(base, timeoutMs),
      new Promise((_r, reject) => child.once("exit", (code) => reject(new Error(`app exited with code ${code}`)))),
    ]);
  } catch (e) {
    stopApp(child);
    throw new Error(`${RUNTIME_PLUGIN_ID}: could not start the app with "${cmd}": ${(e as Error).message}\n${output.trim().split("\n").slice(-10).join("\n")}`);
  }
  return child;
}

export function stopApp(child: ChildProcess) {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGTERM"); // whole process group (npm -> vite -> esbuild …)
    } catch {
      child.kill("SIGTERM");
    }
  }
}

/** Raw observations in the work dir (not committed), for debugging a crawl. */
async function writeLocalShots(workDir: string, obs: Observation[]) {
  const dir = path.join(workDir, "screenshots");
  let n = 0;
  for (const x of obs) {
    if (!x.screenshot) continue;
    if (!n++) await mkdir(dir, { recursive: true });
    const name = new URL(x.url, "http://x").pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
    await writeFile(path.join(dir, `${name}${x.role ? `.${x.role.replace(/[^a-z0-9]+/gi, "-")}` : ""}.png`), x.screenshot);
  }
}

async function writeRawObservations(workDir: string, obs: unknown) {
  await mkdir(workDir, { recursive: true });
  await writeFile(path.join(workDir, "crawl.json"), JSON.stringify(obs, null, 2));
}

/** True when playwright-core can be loaded (it ships with kbx; a browser is needed as well, see runtimeBrowser). */
export async function runtimeCrawlerAvailable(repo?: string): Promise<boolean> {
  return !!(await loadPlaywright(repo ? [repo] : []));
}

/**
 * Which browser the crawler can start ("chromium", "msedge", "chrome"), or the reasons none could:
 * it is started headless and closed again.
 */
export async function runtimeBrowser(o: { repo?: string; browser?: BrowserSetting } = {}): Promise<{ browser?: string; errors: string[] }> {
  const pw = await loadPlaywright(o.repo ? [o.repo] : []);
  if (!pw) return { errors: [NEEDS_PLAYWRIGHT] };
  const errors: string[] = [];
  try {
    return { browser: await pickBrowser({ browser: o.browser }, o.repo ?? "."), errors };
  } catch (e) {
    return { errors: [(e as Error).message] };
  }
}
