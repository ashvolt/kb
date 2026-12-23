// Runtime discovery: route templating, and a real crawl of a tiny app (skipped when no
// Chromium/Edge/Chrome is available to playwright-core). Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile } from "@kbx/spec";
import { globMatch, matchRoute, runDiscovery, runtimePlugin, templateOf } from "../dist/index.js";

test("concrete paths map to route templates", () => {
  assert.equal(templateOf("/orders/42/"), "/orders/:param");
  assert.equal(templateOf("/users/64b7f0c2a1e4b3d2c1a0f9e8/edit"), "/users/:param/edit");
  assert.equal(templateOf("/products/SKU-12"), "/products/:param");
  assert.equal(templateOf("/orders/export/csv"), "/orders/export/csv");
  const known = [
    { id: "a", template: "/api/orders/:param" },
    { id: "b", template: "/api/orders/export/csv" },
    { id: "c", template: "/api/stock/{sku}", method: "GET" },
  ];
  assert.equal(matchRoute("/api/orders/export/csv", known).id, "b", "most specific wins");
  assert.equal(matchRoute("/api/orders/7", known).id, "a");
  assert.equal(matchRoute("/api/stock/X1", known, "GET").id, "c");
  assert.equal(matchRoute("/api/stock/X1", known, "POST"), undefined);
  // an every-method handler (Next.js API route) answers any method; an exact method on the same path wins
  const auth = [{ id: "any", template: "/api/auth/:param", method: "ANY" }, { id: "post", template: "/api/auth/:param", method: "POST" }];
  assert.equal(matchRoute("/api/auth/session", auth, "GET").id, "any");
  assert.equal(matchRoute("/api/auth/signin", auth, "POST").id, "post");
  assert.ok(globMatch("/admin/**", "/admin/users/1"));
  assert.ok(!globMatch("/admin/*", "/admin/users/1"));
});

const PAGE = (title, body, script = "") =>
  `<!doctype html><title>${title}</title><nav><a href="/orders">Orders</a> <a href="/reports">Reports</a></nav><h1>${title}</h1>${body}<script>${script}</script>`;

function appServer() {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const u = new URL(req.url, "http://x");
    const html = (b) => (res.writeHead(200, { "content-type": "text/html" }), res.end(b));
    const json = (b) => (res.writeHead(200, { "content-type": "application/json" }), res.end(JSON.stringify(b)));
    if (u.pathname === "/") return html(PAGE("Home", ""));
    if (u.pathname === "/orders")
      return html(
        PAGE(
          "Orders",
          `<a href="/orders/1">1</a><a href="/orders/2">2</a><button id="x">Export CSV</button><button>Log out</button>
<form aria-label="New order"><label for="e">Email</label><input id="e" name="email" type="email" required><button type="submit">Create</button></form>`,
          `fetch('/api/orders'); document.getElementById('x').onclick = () => window.open('/api/orders/export');
document.querySelector('form').onsubmit = (e) => { e.preventDefault(); fetch('/api/orders', { method: 'POST' }); };`,
        ),
      );
    if (/^\/orders\/\d+$/.test(u.pathname)) return html(PAGE("Order", `<button>Cancel order</button>`, `fetch('/api/orders/1'); document.querySelector('main, body').querySelectorAll('button')[0].onclick = () => fetch('/api/orders/1', { method: 'DELETE' });`));
    if (u.pathname === "/reports") return html(PAGE("Reports", "", `fetch('/api/reports')`));
    if (u.pathname.startsWith("/api/")) return json({ ok: true });
    res.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, hits, base: `http://127.0.0.1:${server.address().port}` })));
}

async function browserAvailable() {
  try {
    const { chromium } = await import("playwright-core");
    for (const channel of [undefined, "msedge", "chrome"]) {
      try {
        const b = await chromium.launch({ channel });
        await b.close();
        return true;
      } catch {}
    }
  } catch {}
  return false;
}

test("crawl: runtime evidence lands on static nodes, new things are found, nothing is mutated", { timeout: 120_000 }, async (t) => {
  if (!(await browserAvailable())) return t.skip("no browser for playwright-core");
  const { server, hits, base } = await appServer();
  const root = await mkdtemp(path.join(tmpdir(), "kbx-runtime-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    // what static discovery would have found
    await reconcile(store, "discovery.static", [
      { id: "PAGE-orders", type: "Page", title: "Orders Page", attrs: { route: "/orders" }, evidence: { code: ["src/Orders.tsx#L1-L9"] } },
      { id: "PAGE-orders-detail", type: "Page", title: "Order Detail Page", attrs: { route: "/orders/:id" } },
      { id: "API-get-api-orders", type: "Endpoint", title: "GET /api/orders", attrs: { method: "GET", path: "/api/orders" } },
      { id: "API-delete-api-orders-by-id", type: "Endpoint", title: "DELETE /api/orders/:param", attrs: { method: "DELETE", path: "/api/orders/:param" } },
    ]);
    const run = () =>
      runDiscovery({
        plugins: [runtimePlugin],
        repo: root,
        kb: store,
        workDir: path.join(root, ".kbx"),
        options: { runtime: { baseUrl: base, explore: true, settleMs: 200 } },
      });
    const [r] = await run();

    const { nodes } = await store.loadAll();
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    const orders = byId.get("PAGE-orders");
    assert.equal(orders.fm.title, "Orders Page", "static title kept");
    assert.deepEqual(orders.fm.evidence.runtime, ["visited /orders"]);
    assert.ok(orders.fm.edges.calls.includes("API-get-api-orders"));
    assert.ok(orders.fm.edges.navigates_to.includes("PAGE-orders-detail"), "param route matched to the static template");
    const block = getAutoBlock(orders.body, "runtime");
    assert.match(block, /“Export CSV” \| GET \| `\/api\/orders\/export`/, "window.open captured in explore mode");
    // screenshots stay on this machine (.kbx/screenshots), never in the KB, which is committed and shared
    assert.ok(!existsSync(store.abs("_assets/discovery.runtime/screenshots/PAGE-orders.png")), "no screenshot in the KB");
    assert.ok(existsSync(path.join(root, ".kbx", "discovery.runtime", "screenshots", "orders.png")), "the screenshot is kept locally");
    assert.doesNotMatch(orders.body, /!\[Screenshot/, "no screenshot on the page");

    const form = byId.get("FORM-orders-new-order");
    assert.deepEqual(form.fm.attrs.fields, [{ name: "email", type: "email", label: "Email", required: true }]);

    assert.ok(byId.get("PAGE-reports").fm.tags.includes("runtime-only"), "page static analysis missed");
    assert.equal(byId.get("API-get-api-reports").fm.attrs.path, "/api/reports");

    // safety: no mutating request reached the server, logout was never clicked
    assert.ok(!hits.some((h) => /^(POST|PUT|PATCH|DELETE) /.test(h)), hits.join(", "));
    assert.ok(byId.get("PAGE-orders-detail").fm.edges.calls.includes("API-delete-api-orders-by-id"), "blocked DELETE still recorded");
    assert.match(r.result.warnings.join("\n"), /blocked 1 mutating request/);
    const crawl = JSON.parse(await readFile(path.join(root, ".kbx/discovery.runtime/crawl.json"), "utf8"));
    assert.ok(!crawl.some((o) => o.calls.some((c) => c.via === "Log out")));

    // rerun is quiet
    const [again] = await run();
    assert.equal(again.report.created.length + again.report.updated.length, 0, JSON.stringify(again.report));
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("mutations need a declared test environment", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-runtime-mut-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    const [r] = await runDiscovery({ plugins: [runtimePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: { runtime: { baseUrl: "http://127.0.0.1:9", allowMutations: true } } });
    assert.match(String(r.error ?? r.result?.warnings ?? ""), /only accepted for a disposable test environment/);
  } catch (e) {
    assert.match(e.message, /only accepted for a disposable test environment/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function roleServer() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const role = /(?:^|;\s*)role=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
    const html = (title, body, script = "") => (res.writeHead(200, { "content-type": "text/html" }), res.end(`<!doctype html><title>${title}</title><h1 id="h">${title}</h1>${body}<script>${script}</script>`));
    const nav = `<a href="/orders">Orders</a> <a href="/admin">Admin</a>`;
    if (u.pathname === "/login") return html("Login", `<input id="user"><button id="go">Sign in</button>`, `document.getElementById('go').onclick = () => { document.cookie = 'role=' + document.getElementById('user').value + '; path=/'; location.href = '/'; };`);
    if (u.pathname === "/") return html("Home", nav);
    if (u.pathname === "/orders") return role ? html("Orders", nav, `fetch('/api/orders')`) : (res.writeHead(302, { location: "/login" }), res.end());
    if (u.pathname === "/admin") {
      if (!role) return res.writeHead(302, { location: "/login" }), res.end();
      if (role !== "admin") return res.writeHead(403, { "content-type": "text/html" }), res.end("<h1>Forbidden</h1>");
      return html("Admin", nav, `fetch('/api/admin/stats')`);
    }
    if (u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "application/json" }), res.end("{}");
    res.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

test("roles: one crawl per role; who opens each page, who is turned away; credentials from env only", { timeout: 180_000 }, async (t) => {
  if (!(await browserAvailable())) return t.skip("no browser for playwright-core");
  const { server, base } = await roleServer();
  const root = await mkdtemp(path.join(tmpdir(), "kbx-runtime-roles-"));
  process.env.KBX_TEST_ADMIN_USER = "admin";
  process.env.KBX_TEST_CUSTOMER_USER = "customer";
  try {
    const store = new KbStore(path.join(root, "kb"));
    const login = (env) => ({ path: "/login", fill: { "#user": `\${${env}}` }, submit: "#go", waitFor: "#h" });
    const [r] = await runDiscovery({
      plugins: [runtimePlugin],
      repo: root,
      kb: store,
      workDir: path.join(root, ".kbx"),
      options: {
        runtime: {
          baseUrl: base,
          settleMs: 100,
          screenshots: false,
          roles: [{ name: "admin", login: login("KBX_TEST_ADMIN_USER") }, { name: "customer", login: login("KBX_TEST_CUSTOMER_USER") }, { name: "anonymous" }],
        },
      },
    });
    const { nodes } = await store.loadAll();
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    assert.deepEqual(["ROLE-admin", "ROLE-customer", "ROLE-anonymous"].filter((id) => byId.has(id)).length, 3);

    const admin = byId.get("PAGE-admin");
    assert.deepEqual(admin.fm.attrs.access, { roles: ["admin"], deniedFor: [{ role: "anonymous", result: "sent to /login" }, { role: "customer", result: "refused (403)" }] });
    assert.deepEqual(admin.fm.edges.guarded_by, ["ROLE-admin"]);
    assert.match(getAutoBlock(admin.body, "runtime"), /Turned away: anonymous \(sent to \/login\), customer \(refused \(403\)\)/);

    const orders = byId.get("PAGE-orders");
    assert.deepEqual(orders.fm.attrs.access.roles, ["admin", "customer"]);
    assert.deepEqual(orders.fm.edges.guarded_by, ["ROLE-admin", "ROLE-customer"]);
    assert.ok(!byId.get("PAGE-home").fm.edges.guarded_by, "everyone opens home: no guard");
    assert.deepEqual(byId.get("API-get-api-admin-stats").fm.evidence.runtime, ["called from /admin as admin"]);
    // a page a role is turned away from records none of the login page's traffic as its own
    assert.ok(!(byId.get("PAGE-admin").fm.edges.calls ?? []).includes("API-get-api-orders"));
    // no credential values in the KB or the crawl log
    const all = nodes.map((n) => JSON.stringify(n.fm) + n.body).join("\n") + (await readFile(path.join(root, ".kbx/discovery.runtime/crawl.json"), "utf8"));
    assert.doesNotMatch(all, /KBX_TEST_ADMIN_USER/);
    assert.ok(r.result);
  } finally {
    delete process.env.KBX_TEST_ADMIN_USER;
    delete process.env.KBX_TEST_CUSTOMER_USER;
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
