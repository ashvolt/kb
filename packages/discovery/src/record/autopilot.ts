/**
 * `kbx record --auto`: the autopilot. It starts from the KB (modules, their pages and routes, the
 * actions on them that only open or show something), asks a person only to log in, and walks each
 * module in a visible browser: opens every page, scrolls so lazy parts load, opens safe tabs, menus and
 * dialogs once, and records it all through the same capture as a manual session, one session per module.
 *
 * It never changes data: POST/PUT/PATCH/DELETE are blocked (unless the app is a declared test
 * environment and mutations are allowed), actions that call a changing API or whose label matches
 * `avoid` are never clicked, and forms are never submitted.
 */
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import type { KbNode } from "@kbx/spec";
import { launch, loadPlaywright, login, NEEDS_PLAYWRIGHT, type RoleLogin } from "../runtime/plugin.js";
import { globMatch, matchRoute, templateRegex, type Routable } from "../runtime/routes.js";
import { CONTINUE_BINDING, loginPromptScript } from "./inject.js";
import { codePrints, gapsOf, shownOn, type CoveredPage, type GapPage, type GapWalk } from "./coverage.js";
import { appLabels } from "./mask.js";
import type { WalkedPage } from "./session.js";
import { recordSession, type RecordOptions, type RecordResult } from "./recorder.js";

// ---------------------------------------------------------------- planning the walk (pure)

export interface WalkAction {
  id: string;
  label: string;
}
export interface WalkPage {
  id: string;
  title: string;
  route: string;
  /** The route has parameters (/projects/:id): it needs a sample id. */
  params: boolean;
  actions: WalkAction[];
}
export interface ModuleWalk {
  id: string;
  title: string;
  pages: WalkPage[];
}

export const DEFAULT_AVOID = "log ?out|sign ?out|delete|remove|destroy|pay|purchase|checkout|submit|save|send|confirm|approve|reject|archive|publish|cancel (order|subscription)|unsubscribe|reset|import|upload";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * One walk per module (all modules with pages, or `only`): its pages, pages without parameters first,
 * and on each the actions that only open or show something: no changing API call, a label not
 * matching `avoid`. Pages in no module form a walk of their own ("Other pages").
 */
export function planWalk(nodes: KbNode[], o: { only?: string[]; avoid?: string; maxPagesPerModule?: number; maxActionsPerPage?: number } = {}): ModuleWalk[] {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const avoid = new RegExp(o.avoid ?? DEFAULT_AVOID, "i");
  const live = (n: KbNode) => n.fm.status !== "deprecated" && n.fm.status !== "stale";
  const pages = nodes.filter((n) => n.fm.type === "Page" && typeof n.fm.attrs.route === "string" && live(n));
  const acts = nodes.filter((n) => n.fm.type === "Interaction" && live(n));
  const safeAction = (a: KbNode): WalkAction | undefined => {
    const label = ((a.fm.attrs.element ?? {}) as { label?: string }).label?.trim();
    if (!label || avoid.test(label) || label.length > 60) return undefined;
    const ev = String(a.fm.attrs.event ?? "click");
    if (!/click|tap|press|select|toggle|open|change/i.test(ev) || /submit/i.test(ev)) return undefined;
    const changes = (a.fm.edges.calls ?? []).some((e) => {
      const m = String(byId.get(e)?.fm.attrs.method ?? "GET").toUpperCase();
      return !SAFE_METHODS.has(m);
    });
    return changes ? undefined : { id: a.fm.id, label };
  };
  const walkPage = (p: KbNode): WalkPage => {
    const here = shownOn(p, byId);
    const actions = acts
      .filter((a) => (a.fm.edges.part_of ?? []).some((x) => here.has(x)))
      .map(safeAction)
      .filter((x): x is WalkAction => !!x)
      .filter((a, i, xs) => xs.findIndex((b) => b.label.toLowerCase() === a.label.toLowerCase()) === i)
      .sort((a, b) => a.label.localeCompare(b.label))
      .slice(0, o.maxActionsPerPage ?? 12);
    const route = p.fm.attrs.route as string;
    return { id: p.fm.id, title: p.fm.title, route, params: /[:*]|\{/.test(route), actions };
  };
  const modules = nodes.filter((n) => n.fm.type === "Module" && live(n));
  const out: ModuleWalk[] = [];
  const placed = new Set<string>();
  for (const m of modules.sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
    const mine = pages.filter((p) => (p.fm.edges.part_of ?? []).includes(m.fm.id));
    if (!mine.length) continue;
    mine.forEach((p) => placed.add(p.fm.id));
    out.push({ id: m.fm.id, title: m.fm.title, pages: order(mine.map(walkPage)).slice(0, o.maxPagesPerModule ?? 40) });
  }
  const rest = pages.filter((p) => !placed.has(p.fm.id));
  if (rest.length) out.push({ id: "other-pages", title: "Other pages", pages: order(rest.map(walkPage)).slice(0, o.maxPagesPerModule ?? 40) });
  return o.only?.length ? out.filter((w) => o.only!.some((x) => x === w.id || w.id.endsWith(`-${x}`) || w.title.toLowerCase() === x.toLowerCase())) : out;
}

const order = (ps: WalkPage[]) => [...ps].sort((a, b) => Number(a.params) - Number(b.params) || a.route.length - b.route.length || a.route.localeCompare(b.route));

/** A concrete URL path for a route template, from sample ids (config) or links seen on earlier pages. */
export function fillRoute(route: string, samples: Map<string, string>, sampleIds: Record<string, string[]> = {}): string | undefined {
  if (!/[:*]|\{/.test(route)) return route;
  const conf = sampleIds[route]?.[0];
  if (conf) return conf.startsWith("/") ? conf : route.replace(/:[A-Za-z_]\w*|\{[^}]+\}/, conf);
  return samples.get(route);
}

/**
 * Ids the app listed in its own JSON answers (GET /api/documents → [{ "id": 1 }]), as a sample for a route
 * with one id whose segment before it names the same thing (/documents/:id → /documents/1). For apps whose
 * lists open a row by script instead of a link.
 */
export function routeFromLists(route: string, lists: Map<string, string[]>): string | undefined {
  const params = route.match(/:[A-Za-z_]\w*|\{[^}]+\}|\*/g) ?? [];
  if (params.length !== 1) return undefined;
  const segs = route.split("/");
  const at = segs.findIndex((x) => x === params[0]);
  const noun = segs[at - 1]?.toLowerCase();
  if (!noun || /[:*{]/.test(noun)) return undefined;
  for (const [apiPath, ids] of lists) if (ids.length && apiPath.toLowerCase().replace(/\/$/, "").split("/").pop() === noun) return route.replace(params[0]!, encodeURIComponent(ids[0]!));
  return undefined;
}

/** The ids in a JSON list answer: an array of objects with id (or uuid, or slug), or { data | items | results: [...] }. */
export function idsOfList(body: unknown): string[] {
  const arr = Array.isArray(body) ? body : body && typeof body === "object" ? ["data", "items", "results", "rows"].map((k) => (body as Record<string, unknown>)[k]).find(Array.isArray) : undefined;
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const x of arr.slice(0, 20)) {
    if (!x || typeof x !== "object") continue;
    const id = ["id", "uuid", "slug"].map((k) => (x as Record<string, unknown>)[k]).find((v) => typeof v === "string" || typeof v === "number");
    if (id !== undefined && String(id).length <= 80) out.push(String(id));
  }
  return out;
}

// ---------------------------------------------------------------- logging in, once

export interface AutopilotOptions extends Omit<RecordOptions, "title" | "drive" | "path" | "launched" | "extra" | "mode" | "role"> {
  nodes: KbNode[];
  /** Module ids (or names) to walk; all when empty. */
  modules?: string[];
  role?: { name: string } & RoleLogin;
  /** Saved logins per role (Playwright storage state), git-ignored. Default <dir>/../auth. */
  authDir?: string;
  /** Routes that are the login page (globs). */
  loginPaths?: string[];
  /** Ids for routes with parameters: { "/projects/:id": ["demo-1"] }. */
  sampleIds?: Record<string, string[]>;
  maxPagesPerModule?: number;
  maxActionsPerPage?: number;
  pageTimeoutMs?: number;
  /** Labels never clicked (regex source). */
  avoid?: string;
  /** Let changing requests through: only with testEnvironment. */
  allowMutations?: boolean;
  testEnvironment?: boolean;
  /** Tests: log in for the person (the prompt is shown all the same). */
  onLogin?: (page: Page) => Promise<void>;
  /** Walk everything again, also what is already recorded. */
  full?: boolean;
  /** The app has at most one role: recordings that name none count for it. */
  soleRole?: boolean;
  /** Is a recording's file on this machine? Default: looked for in `dir`. */
  hasSession?: (file: string) => boolean;
  /** How long to wait for the person to log in (default 10 minutes). */
  loginTimeoutMs?: number;
}

export interface AutopilotResult {
  sessions: RecordResult[];
  /** Saved login used (or written) for the role. */
  auth?: string;
  stoppedBy: RecordResult["stoppedBy"];
  /** What was (to be) walked, and why. */
  plan: GapWalk[];
  /** Pages left out: recorded already. */
  covered: CoveredPage[];
}

/** What a walk would do now: pages to walk with the reason for each, and pages recorded already. */
export async function planGaps(o: Pick<AutopilotOptions, "nodes" | "modules" | "repo" | "dir" | "avoid" | "maxPagesPerModule" | "maxActionsPerPage" | "full" | "soleRole" | "hasSession" | "sampleIds" | "code"> & { role?: { name: string } }) {
  const plan = planWalk(o.nodes, { only: o.modules, avoid: o.avoid, maxPagesPerModule: o.maxPagesPerModule, maxActionsPerPage: o.maxActionsPerPage });
  if (!plan.length) throw new Error(o.modules?.length ? `no module named ${o.modules.join(", ")} with pages in the KB` : "the KB has no pages with routes to walk: run kbx discover first");
  const code = o.code ?? (await codePrints(o.nodes, o.repo));
  if (o.full) return { code, todo: plan.map((m): GapWalk => ({ ...m, pages: m.pages.map((p) => ({ ...p, how: "all", why: "everything is walked again" })) })), covered: [], actionsDone: new Set<string>() };
  const hasSession = o.hasSession ?? ((file: string) => existsSync(path.join(o.dir, ...file.replace(/\\/g, "/").split("/").slice(-2))));
  return { code, ...gapsOf(plan, o.nodes, { prints: code, role: o.role?.name, soleRole: o.soleRole, hasSession, sampleIds: o.sampleIds }) };
}

const DEFAULT_LOGIN_PATHS = ["/login", "/signin", "/sign-in", "/auth/**", "/account/login", "/users/sign_in"];

async function loginWall(page: Page, loginPaths: string[], statuses: number[]): Promise<string | undefined> {
  let p = "/";
  try {
    p = new URL(page.url()).pathname;
  } catch {
    /* about:blank */
  }
  if (loginPaths.some((g) => globMatch(g, p))) return `sent to ${p}`;
  if (await page.locator("input[type=password]").first().isVisible().catch(() => false)) return "a password field is shown";
  if (statuses.some((s) => s === 401 || s === 403)) return "the API answered 401/403";
  return undefined;
}

/**
 * A login the walk can use: the role's storage state, its form login (from environment variables),
 * the saved login of an earlier run if it still works, or the person logging in by hand while kbx
 * waits. Done in a context that records nothing; the storage state is saved for the next run.
 */
export async function ensureLogin(browser: Browser, o: AutopilotOptions, log: (m: string) => void): Promise<string | undefined> {
  const base = new URL(o.baseUrl);
  const name = o.role?.name ?? "default";
  const authDir = o.authDir ?? path.join(path.dirname(o.dir), "auth");
  const saved = path.join(authDir, `${name.replace(/[^\w.-]+/g, "_")}.json`);
  if (o.role?.storageState) return path.resolve(o.repo, o.role.storageState);
  await mkdir(authDir, { recursive: true });
  // a scripted login starts clean: with the saved login loaded, the login page would only redirect away
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, storageState: !o.role?.login && existsSync(saved) ? saved : undefined });
  try {
    if (o.role?.login) {
      log(`logging in as ${name}`);
      await login(ctx, base, o.role.login);
      await ctx.storageState({ path: saved });
      return saved;
    }
    // changing requests only from the login page itself, or to another host (single sign-on)
    const loginPaths = o.loginPaths ?? DEFAULT_LOGIN_PATHS;
    if (!o.allowMutations)
      await ctx.route("**/*", (route) => {
        const req = route.request();
        if (SAFE_METHODS.has(req.method())) return route.continue();
        let from = "/";
        try {
          from = new URL(req.frame().url()).pathname;
        } catch {
          /* no frame yet */
        }
        const to = new URL(req.url());
        return to.origin !== base.origin || loginPaths.some((g) => globMatch(g, from)) || loginPaths.some((g) => globMatch(g, to.pathname)) ? route.continue() : route.abort("blockedbyclient");
      });
    const statuses: number[] = [];
    let ok = 0;
    ctx.on("response", (r) => {
      const t = r.request().resourceType();
      if (t !== "fetch" && t !== "xhr") return;
      statuses.push(r.status());
      if (r.status() < 300) ok++;
    });
    const page = await ctx.newPage();
    await page.goto(base.href, { waitUntil: "domcontentloaded", timeout: o.pageTimeoutMs ?? 30_000 });
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    const wall = await loginWall(page, o.loginPaths ?? DEFAULT_LOGIN_PATHS, statuses);
    if (!wall) {
      if (existsSync(saved)) log(`saved login for ${name} still works`);
      await ctx.storageState({ path: saved });
      return saved;
    }
    // the person logs in; kbx waits and records nothing
    log(`login needed (${wall}): log in as ${name} in the browser, then press Continue`);
    let pressed = false;
    await page.exposeBinding(CONTINUE_BINDING, () => void (pressed = true));
    await ctx.addInitScript({ content: loginPromptScript(`kbx: log in as ${name}, then press Continue. Nothing is recorded while you log in.`) });
    await page.evaluate(loginPromptScript(`kbx: log in as ${name}, then press Continue. Nothing is recorded while you log in.`)).catch(() => {});
    if (o.onLogin) await o.onLogin(page);
    const until = Date.now() + (o.loginTimeoutMs ?? 600_000);
    const okBefore = ok;
    let clearSince = 0;
    while (Date.now() < until) {
      if (page.isClosed()) throw new Error("the browser was closed before logging in");
      if (pressed) break;
      statuses.length = 0;
      const still = await loginWall(page, o.loginPaths ?? DEFAULT_LOGIN_PATHS, []);
      if (!still) {
        clearSince ||= Date.now();
        // in: the login page is gone and the app's API answered, or it stayed gone for a moment
        if (ok > okBefore || Date.now() - clearSince > 3_000) break;
      } else clearSince = 0;
      await page.waitForTimeout(500);
    }
    if (Date.now() >= until) throw new Error(`no login within ${Math.round((o.loginTimeoutMs ?? 600_000) / 60_000)} min`);
    await ctx.storageState({ path: saved });
    log(`login saved for the next run: ${saved}`);
    return saved;
  } finally {
    await ctx.close().catch(() => {});
  }
}

// ---------------------------------------------------------------- walking

type Misses = NonNullable<NonNullable<RecordOptions["extra"]>["unreached"]>;

export async function autopilot(o: AutopilotOptions): Promise<AutopilotResult> {
  const log = o.log ?? (() => {});
  if (o.allowMutations && o.testEnvironment !== true) throw new Error('allowMutations lets the autopilot change data; it is only accepted together with "testEnvironment": true');
  const { todo: plan, covered, actionsDone, code } = await planGaps(o);
  if (covered.length) log(`${covered.length} page(s) recorded already and unchanged: left out`);
  if (!plan.length) return { sessions: [], stoppedBy: "done", plan, covered };
  if (!(await loadPlaywright([o.repo]))) throw new Error(NEEDS_PLAYWRIGHT);
  const browser = await launch({ browser: o.browser, headless: o.headless ?? false }, log, o.repo);
  const base = new URL(o.baseUrl);
  const sessions: RecordResult[] = [];
  let stoppedBy: RecordResult["stoppedBy"] = "done";
  const samples = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const labels = appLabels(o.nodes);
  const allRoutes: Routable[] = o.nodes.filter((n) => n.fm.type === "Page" && typeof n.fm.attrs.route === "string").map((n) => ({ id: n.fm.id, template: n.fm.attrs.route as string }));
  // pages that may link to a page with an id: visited for the id even when they are recorded already
  const everyPage = planWalk(o.nodes, { avoid: o.avoid }).flatMap((m) => m.pages.map((p) => ({ ...p, module: m.id })));
  const byId = new Map(o.nodes.map((n) => [n.fm.id, n]));
  const helpersOf = (p: WalkPage, module: string) => {
    const plain = everyPage.filter((x) => !x.params && x.id !== p.id);
    const near = plain.filter((x) => x.route.length > 1 && p.route.startsWith(`${x.route}/`)).sort((a, b) => b.route.length - a.route.length);
    const links = plain.filter((x) => (byId.get(x.id)?.fm.edges.navigates_to ?? []).includes(p.id));
    return [...new Set([...near, ...links, ...plain.filter((x) => x.module === module)])].slice(0, 6);
  };
  const visited = new Set<string>();
  const idFor = (route: string) => fillRoute(route, samples, o.sampleIds) ?? routeFromLists(route, lists);
  try {
    const auth = await ensureLogin(browser, o, log);
    for (const [i, mod] of plan.entries()) {
      if (o.signal?.aborted) break;
      log(`module ${i + 1}/${plan.length}: ${mod.title} (${mod.pages.length} pages)`);
      const walk: WalkedPage[] = [];
      const extra: NonNullable<RecordOptions["extra"]> = { module: mod.id, unreached: [], walk };
      const r = await recordSession({
        ...o,
        title: `Walk: ${mod.title}`,
        mode: "auto",
        launched: browser,
        knownLabels: o.knownLabels ?? labels,
        role: auth ? { name: o.role?.name ?? "default", storageState: auth } : o.role ? { name: o.role.name } : undefined,
        blockMutations: !o.allowMutations,
        extra,
        code,
        async drive(c) {
          c.page.on("response", (res) => {
            const req = res.request();
            if (req.method() !== "GET" || !/json/i.test(res.headers()["content-type"] ?? "") || res.status() >= 300) return;
            const u = new URL(res.url());
            if (u.origin !== base.origin && !(o.apiOrigins ?? []).includes(u.origin)) return;
            void res
              .json()
              .then((b) => {
                const ids = idsOfList(b);
                if (ids.length) lists.set(u.pathname, ids);
              })
              .catch(() => {});
          });
          await c.start();
          const unreached = extra.unreached!;
          const visit = async (p: WalkPage, how: WalkedPage["how"]) => {
            const miss = (why: string) => void unreached.push({ path: p.route, why, page: p.id, ...(code[p.id] ? { code: code[p.id] } : {}) });
            const target = idFor(p.route);
            if (!target) return miss("needs an id: no earlier page linked to one or listed one; set record.sampleIds");
            const entry: WalkedPage = { page: p.id, how: "miss", from: c.elapsed, done: false, clicked: [], absent: [] };
            walk.push(entry);
            const res = await c.page.goto(new URL(target, base).href, { waitUntil: "domcontentloaded", timeout: o.pageTimeoutMs ?? 20_000 }).catch((e: Error) => e);
            if (res instanceof Error) return miss(`did not load (${res.message.split("\n")[0]})`);
            // an error page answers with its own status (/404, /500): reached
            if (res && res.status() >= 400 && !p.route.split("/").includes(String(res.status()))) return miss(`HTTP ${res.status()}`);
            await c.settle();
            const now = new URL(c.page.url()).pathname;
            if (now !== new URL(target, base).pathname && (o.loginPaths ?? DEFAULT_LOGIN_PATHS).some((g) => globMatch(g, now))) return miss(`turned away (sent to ${now})`);
            if (!templateRegex(p.route).test(now) && matchRoute(now, allRoutes)?.id !== p.id) miss(`redirected to ${now}`);
            entry.how = how;
            visited.add(p.id);
            await scrollThrough(c.page, () => c.settle());
            await harvest(c.page, base, allRoutes, samples);
            if (how !== "helper")
              for (const a of p.actions) {
                if (!c.recording || c.takeSkip()) break;
                while (c.paused && c.recording) await c.page.waitForTimeout(300);
                // a menu every page has is opened on the first one only
                if (!o.full && actionsDone.has(a.id)) continue;
                const clicked = await openOnce(c.page, a.label, target, base, () => c.settle());
                if (!c.recording) break;
                (clicked ? entry.clicked : entry.absent).push(a.id);
                if (clicked) actionsDone.add(a.id);
              }
            entry.done = c.recording;
          };
          for (const [k, p] of (mod.pages as GapPage[]).entries()) {
            if (!c.recording) return;
            while (c.paused && c.recording) await c.page.waitForTimeout(300);
            c.takeSkip();
            c.say(`page ${k + 1}/${mod.pages.length}`);
            for (const h of idFor(p.route) ? [] : helpersOf(p, mod.id)) {
              if (visited.has(h.id)) continue;
              if (!c.recording) return;
              await visit(h, "helper");
              if (idFor(p.route)) break;
            }
            await visit(p, p.how);
          }
          c.say(undefined);
        },
      });
      // tried again what failed before, and it failed the same way: nothing new to keep
      if (!o.full && r.stoppedBy === "done" && !walk.some((w) => w.how === "all" || w.how === "rest") && sameMisses(o.nodes, mod.id, o.role?.name, extra.unreached!)) await rm(r.dir, { recursive: true, force: true });
      else sessions.push(r);
      if (r.stoppedBy !== "done") {
        stoppedBy = r.stoppedBy;
        break;
      }
    }
    return { sessions, auth, stoppedBy, plan, covered };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Does the module's flow in this role already say these pages, with this code, could not be reached for these reasons? */
function sameMisses(nodes: KbNode[], module: string, role: string | undefined, now: Misses): boolean {
  const had = nodes
    .filter((n) => n.fm.type === "UserFlow" && n.fm.attrs.mode === "auto" && n.fm.attrs.module === module && (n.fm.attrs.role ?? "default") === (role ?? "default"))
    .flatMap((n) => (n.fm.attrs.unreached ?? []) as Misses);
  return now.every((u) => had.some((x) => x.path === u.path && x.why === u.why && x.code === u.code));
}

/** Scroll to the bottom in steps (lazy lists, charts below the fold), then back to the top. */
async function scrollThrough(page: Page, settle: () => Promise<void>) {
  for (let i = 0; i < 10; i++) {
    const more = await page
      .evaluate(() => {
        const before = scrollY;
        scrollBy(0, Math.round(innerHeight * 0.8));
        return scrollY > before && scrollY + innerHeight < document.documentElement.scrollHeight + 2;
      })
      .catch(() => false);
    await page.waitForTimeout(250);
    await settle();
    if (!more) break;
  }
  await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
}

/** Links on the page that fill a parameter route (/projects/42 for /projects/:id): sample ids for later pages. */
async function harvest(page: Page, base: URL, routes: Routable[], samples: Map<string, string>) {
  const hrefs = await page.evaluate(() => Array.from(document.querySelectorAll("a[href]")).map((a) => (a as HTMLAnchorElement).href)).catch(() => [] as string[]);
  for (const h of hrefs) {
    let u: URL;
    try {
      u = new URL(h);
    } catch {
      continue;
    }
    if (u.origin !== base.origin) continue;
    const r = matchRoute(u.pathname, routes);
    if (r && /[:*]|\{/.test(r.template) && !samples.has(r.template)) samples.set(r.template, u.pathname);
  }
}

/** Open a tab, menu or dialog once by its label, then close it again (Escape, or back to the page). False: not on the page, or not to be pressed. */
async function openOnce(page: Page, label: string, pagePath: string, base: URL, settle: () => Promise<void>): Promise<boolean> {
  const exact = { name: label, exact: true };
  const candidates = [page.getByRole("tab", exact), page.getByRole("button", exact), page.getByRole("menuitem", exact), page.getByRole("link", exact), page.getByText(label, { exact: true })];
  for (const loc of candidates) {
    const el = loc.first();
    if (!(await el.isVisible().catch(() => false))) continue;
    // a submit button is never pressed, whatever its label
    const submits = await el
      .evaluate((n) => !!n.closest("form") && (n.tagName === "BUTTON" || n.tagName === "INPUT") && (n as HTMLButtonElement).type === "submit")
      .catch(() => true);
    if (submits) return false;
    const before = page.url();
    await el.click({ timeout: 3_000 }).catch(() => {});
    await settle();
    if (page.url() !== before) await page.goto(new URL(pagePath, base).href, { waitUntil: "domcontentloaded" }).catch(() => {});
    else await page.keyboard.press("Escape").catch(() => {});
    await settle();
    return true;
  }
  return false;
}
