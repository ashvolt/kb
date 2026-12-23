// Logging in on another site (Microsoft style): email first, back with a code, tokens in session storage;
// the saved login, the browser profile, the browser settings, and no password in what is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { autopilot, browserConfig, isAppUrl, isSignOn, recordSession, runtimeBrowser } from "../dist/index.js";

const serve = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, "127.0.0.1", () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });

/** An app that keeps its token in session storage, and the site people log in on. */
async function ssoApp() {
  const state = { sso: true, valid: "tok1", next: 1, seen: [], app: "", forbid: false };
  const page = (res, html, headers = {}) => res.writeHead(200, { "content-type": "text/html", ...headers }).end("<!doctype html><title>x</title>" + html);
  const idp = await serve((req, res) => {
    const u = new URL(req.url, "http://x");
    state.seen.push(`idp ${req.method} ${u.pathname}`);
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (u.pathname.endsWith("/token")) {
      if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
      state.valid = `tok${++state.next}`;
      return res.writeHead(200, { "content-type": "application/json", ...cors }).end(JSON.stringify({ access_token: state.valid }));
    }
    const back = { location: `${state.app}/#code=abc&state=xyz` };
    if (u.pathname.endsWith("/authorize")) {
      if (state.sso && /sso=1/.test(req.headers.cookie ?? "")) return res.writeHead(302, back).end();
      return page(res, '<form action="/common/password"><input type="email" name="loginfmt"><button>Next</button></form>');
    }
    if (u.pathname === "/common/password") return page(res, '<form method="post" action="/common/login"><input type="password" name="passwd"><button>Sign in</button></form>');
    if (u.pathname === "/common/login") return res.writeHead(302, { ...back, "set-cookie": "sso=1; Path=/; Max-Age=86400" }).end();
    res.writeHead(404).end();
  });
  const app = await serve((req, res) => {
    state.seen.push(`app ${req.method} ${req.url}`);
    // a call this user may not make (an admin feature): 403 also when logged in
    if (req.url === "/api/admin-only") return res.writeHead(state.forbid ? 403 : 200, { "content-type": "application/json" }).end("{}");
    if (req.url.startsWith("/api/")) return res.writeHead(req.headers.authorization === `Bearer ${state.valid}` ? 200 : 401, { "content-type": "application/json" }).end('{"name":"x"}');
    page(res, `<h1>Loading</h1><script>
const authorize = () => setTimeout(() => { location.href = "${idp.url}/common/oauth2/v2.0/authorize"; }, 300);
const show = async () => {
  fetch("/api/admin-only");
  const r = await fetch("/api/me", { headers: { authorization: "Bearer " + sessionStorage.getItem("msal.token") } });
  if (r.status === 401) { sessionStorage.removeItem("msal.token"); return authorize(); }
  document.querySelector("h1").textContent = "Orders";
};
if (location.hash.includes("code=")) setTimeout(async () => {
  const t = await (await fetch("${idp.url}/common/oauth2/v2.0/token", { method: "POST", body: "code=abc" })).json();
  sessionStorage.setItem("msal.token", t.access_token);
  history.replaceState(null, "", location.pathname);
  show();
}, 700);
else if (sessionStorage.getItem("msal.token")) show();
else authorize();
</script>`);
  });
  state.app = app.url;
  return { state, url: app.url, idp: idp.url, close: () => (app.s.closeAllConnections(), idp.s.closeAllConnections(), app.s.close(), idp.s.close()) };
}

const nodes = ["home:/", "orders:/orders"].map((x) => {
  const [id, route] = x.split(":");
  return { path: "", body: "", fm: { id: `PAGE-${id}`, type: "Page", title: id, status: "draft", origin: "discovery.static", edges: { part_of: ["MOD-orders"] }, evidence: {}, attrs: { route } } };
});
nodes.push({ path: "", body: "", fm: { id: "MOD-orders", type: "Module", title: "Orders", status: "draft", origin: "discovery.static", edges: {}, evidence: {}, attrs: {} } });

const signIn = async (page) => {
  await page.fill("[name=loginfmt]", "SECRET-USER@acme.com");
  await page.click("text=Next");
  await page.fill("[name=passwd]", "SECRET-PW");
  await page.click("text=Sign in");
};

test("login on another site: recognised, waited for until the token is there, kept, renewed by itself; a profile", { timeout: 180_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  const app = await ssoApp();
  const root = await mkdtemp(path.join(tmpdir(), "kbx-login-"));
  const auth = path.join(root, ".kbx", "auth");
  let logins = 0;
  const logs = [];
  const run = (more = {}) =>
    autopilot({ nodes, baseUrl: app.url, repo: root, dir: path.join(root, ".kbx", "recordings"), role: { name: "user" }, browser, headless: true, video: false, trace: false, settleMs: 600, full: true, loginTimeoutMs: 20_000, log: (m) => logs.push(m), onLogin: async (p) => (logins++, signIn(p)), ...more });
  const reached = (r) => r.sessions.flatMap((s) => s.session.steps.filter((x) => x.calls?.some((c) => c.path === "/api/me" && c.status === 200)).map((x) => x.path));
  try {
    await assert.rejects(run({ onLogin: undefined }), /login needed \(sent to 127\.0\.0\.1\).*without --headless/, "nobody can log in without a window");
    assert.ok(!existsSync(path.join(auth, "user.json")), "not taken for logged in");

    const r1 = await run();
    assert.equal(logins, 1);
    assert.deepEqual(reached(r1), ["/", "/orders"]);
    assert.equal(r1.sessions[0].session.unreached, undefined);
    assert.match(await readFile(path.join(auth, "user.session.json"), "utf8"), /msal\.token/);
    const har = await readFile(r1.sessions[0].raw.har, "utf8");
    assert.match(har, /\/api\/me/);
    assert.doesNotMatch(har, /Bearer|SECRET/, "no tokens in the HAR");

    // a call the user may not make answers 403, the others work: still logged in
    app.state.forbid = true;
    assert.deepEqual(reached(await run()), ["/", "/orders"]);
    assert.equal(logins, 1, "a 403 next to calls that work is not a login wall");
    app.state.forbid = false;

    // the login site has forgotten us: only the kept session storage can work
    app.state.sso = false;
    assert.deepEqual(reached(await run()), ["/", "/orders"]);
    assert.equal(logins, 1, "the kept login was used");
    assert.ok(logs.some((m) => /saved login for user still works/.test(m)));

    // the token has run out, the login site still knows us: there and back without the person
    app.state.sso = true;
    app.state.valid = "gone";
    assert.deepEqual(reached(await run()).at(-1), "/orders");
    assert.equal(logins, 1);
    // it runs out during the walk: renewing it is not blocked, and the page is opened again
    const r4 = await run({ log: (m) => m === "recording" && (app.state.valid = "gone") });
    assert.equal(r4.sessions[0].session.unreached, undefined, JSON.stringify(r4.sessions[0].session.unreached));
    assert.equal(logins, 1);

    // a profile of its own: logged in once, also without the saved files
    const own = { browser: { name: browser, profile: path.join(root, "profile"), viewport: { width: 1000, height: 700 }, locale: "de-DE" } };
    await rm(auth, { recursive: true, force: true });
    assert.deepEqual(reached(await run(own)), ["/", "/orders"]);
    assert.equal(logins, 2, "a new profile knows nobody");
    await rm(auth, { recursive: true, force: true });
    assert.deepEqual(reached(await run(own)), ["/", "/orders"]);
    assert.equal(logins, 2, "the profile is still logged in");
    assert.ok(existsSync(path.join(root, "profile", "user")), "one profile per role");
  } finally {
    app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test("recording by hand: a login typed before Start is in nothing that is kept; browser settings reach the page", { timeout: 90_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  const site = await serve((req, res) => res.writeHead(200, { "content-type": "text/html", "set-cookie": "sid=SECRET-SID" }).end('<h1>Hi</h1><form method="post"><input type="password" name="pw"><button>Go</button></form>'));
  const root = await mkdtemp(path.join(tmpdir(), "kbx-login-"));
  try {
    let seen;
    const r = await recordSession({
      title: "By hand", baseUrl: site.url, repo: root, dir: path.join(root, "rec"), headless: true, video: false, settleMs: 300,
      browser: { name: browser, viewport: { width: 900, height: 600 }, locale: "fr-FR", timezone: "Asia/Tokyo" },
      async drive(c) {
        await c.page.fill("[name=pw]", "SECRET-PW");
        await c.page.click("text=Go");
        await c.page.waitForLoadState();
        await c.start();
        await c.page.goto(`${site.url}/after`);
        seen = await c.page.evaluate(() => [innerWidth, navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone]);
        await c.settle();
      },
    });
    assert.deepEqual(seen, [900, "fr-FR", "Asia/Tokyo"]);
    const har = await readFile(r.raw.har, "utf8");
    assert.match(har, /\/after/);
    assert.doesNotMatch(har, /SECRET/);
  } finally {
    site.s.closeAllConnections();
    site.s.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("browser settings are checked; login sites and the app's own addresses are told apart", () => {
  assert.deepEqual(browserConfig("msedge"), { name: "msedge" });
  assert.equal(browserConfig({ profile: true }, { profileDir: "/x/p" }).profile, "/x/p");
  assert.deepEqual(browserConfig({ proxy: "http://p:8080" }).proxy, { server: "http://p:8080" });
  assert.throws(() => browserConfig({ profil: true }), /unknown setting "profil".*profile/);
  assert.throws(() => browserConfig({ viewport: { width: "1280", height: 800 } }), /record\.browser\.viewport/);
  assert.ok(isSignOn("https://login.microsoftonline.com/common/login"));
  assert.ok(isSignOn("https://contoso.b2clogin.com/x"));
  assert.ok(isSignOn("https://adfs.corp.example/adfs/oauth2/token"));
  assert.ok(isSignOn("https://id.corp.example/check", ["https://id.corp.example"]));
  assert.ok(!isSignOn("https://evil-okta.com/x"));
  assert.ok(!isSignOn("http://localhost:3000/api/tokens"));
  const o = { baseUrl: "http://app.example", appOrigins: ["https://admin.example"] };
  assert.deepEqual(["https://app.example/x", "https://admin.example/", "http://app.example:8080/", "https://login.microsoftonline.com/"].map((u) => isAppUrl(u, o)), [true, true, false, false]);
});

test("an app that gets its token from its own backend after the login (a POST), and reads with a POST: both go through; other changes are blocked and said", { timeout: 120_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  const seen = [];
  const app = await serve((req, res) => {
    const u = new URL(req.url, "http://x");
    seen.push(`${req.method} ${u.pathname}`);
    const json = (code, b) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(b));
    if (u.pathname === "/api/auth/exchange") return json(200, { token: "T1" });
    if (u.pathname === "/api/orders/search") return json(req.headers.authorization === "Bearer T1" ? 200 : 401, { ids: [1] });
    if (u.pathname === "/api/me") return json(req.headers.authorization === "Bearer T1" ? 200 : 401, { name: "x" });
    if (u.pathname === "/api/track") return json(200, {});
    if (u.pathname === "/login") return res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><title>x</title><form action="/"><input type="hidden" name="code" value="abc"><input type="password" name="pw"><button>Sign in</button></form>');
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>x</title><h1>Loading</h1><script>
(async () => {
  const q = new URLSearchParams(location.search);
  if (q.get("code")) {
    const t = await (await fetch("/api/auth/exchange", { method: "POST", body: q.get("code") })).json();
    await new Promise((r) => setTimeout(r, 800));
    sessionStorage.setItem("app.idtoken", t.token);
    history.replaceState(null, "", location.pathname);
  }
  const tok = sessionStorage.getItem("app.idtoken");
  if (!tok) return void (location.href = "/login");
  const h = { authorization: "Bearer " + tok };
  if ((await fetch("/api/me", { headers: h })).status !== 200) return void (location.href = "/login");
  await fetch("/api/orders/search", { method: "POST", headers: h, body: "{}" });
  fetch("/api/track", { method: "POST", body: "{}" }).catch(() => {});
  document.querySelector("h1").textContent = "Orders";
})();
</script>`);
  });
  const root = await mkdtemp(path.join(tmpdir(), "kbx-login-own-"));
  const logs = [];
  try {
    const r = await autopilot({
      nodes, baseUrl: app.url, repo: root, dir: path.join(root, ".kbx", "recordings"), role: { name: "user" }, browser, headless: true, video: false, trace: false, settleMs: 3_000, full: true, loginTimeoutMs: 20_000, log: (m) => logs.push(m),
      onLogin: async (p) => { await p.fill("[name=pw]", "SECRET-PW"); await p.click("text=Sign in"); },
    });
    const reached = r.sessions.flatMap((s) => s.session.steps.filter((x) => x.calls?.some((c) => c.path === "/api/me" && c.status === 200)).map((x) => x.path));
    assert.deepEqual(reached, ["/", "/orders"], logs.join("\n"));
    assert.ok(seen.includes("POST /api/orders/search"), "the POST that reads went through");
    assert.ok(!seen.includes("POST /api/track"), "a change is still blocked");
    assert.ok(logs.some((m) => /^blocked POST \/api\/track .*record\.allowPosts: \["\/api\/track"\]/.test(m)), logs.join("\n"));
    assert.equal(logs.filter((m) => /^blocked POST \/api\/track/.test(m)).length <= 2, true, "said once a window");
    const saved = logs.find((m) => /^login saved/.test(m));
    assert.match(saved, /session storage: 1 key\(s\)/);
    assert.doesNotMatch(logs.join("\n"), /T1|SECRET/, "no token or password in what is said");
  } finally {
    app.s.closeAllConnections();
    app.s.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
