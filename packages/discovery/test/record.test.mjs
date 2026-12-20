// kbx record: scrubbed sessions (correlation, background calls, determinism), their import as UserFlow
// pages (step table, diagrams, screenshots), and a real browser session (skipped without a browser).
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile } from "@kbx/spec";
import { buildSession, canonicalJson, journeysPlugin, listSessions, recordSession, runDiscovery, writeSession } from "../dist/index.js";

const T0 = 1_800_000_000_000;
const base = "http://localhost:4200";

function sample() {
  return buildSession({
    title: "Create project",
    role: "admin",
    baseUrl: base,
    apiOrigins: ["http://localhost:3000"],
    startedAt: T0,
    stoppedAt: T0 + 40_000,
    events: [
      { kind: "route", t: T0, path: "/projects/new", title: "New project" },
      { kind: "route", t: T0 + 20, path: "/projects/new", title: "New project", heading: "Create a project" },
      { kind: "fill", t: T0 + 2000, target: { label: "Project name", control: "name", tag: "input", value: "SECRET-VALUE" } },
      { kind: "fill", t: T0 + 2500, target: { label: "Project name", control: "name", tag: "input" } },
      { kind: "fill", t: T0 + 3000, target: { label: "Password", tag: "input", sensitive: true } },
      { kind: "click", t: T0 + 5000, target: { label: "Next", role: "button", tag: "button" } },
      { kind: "route", t: T0 + 5300, path: "/projects/new/details", title: "Details" },
      { kind: "click", t: T0 + 30_000, target: { label: "Create project", role: "button", tag: "button" } },
      { kind: "submit", t: T0 + 30_050, target: { label: "Create project", role: "button", tag: "button" } },
      { kind: "route", t: T0 + 31_000, path: "/projects/4f1c2a9e-8b7d-4c3a-9e1f-2a3b4c5d6e7f", title: "Project" },
    ],
    calls: [
      { method: "GET", url: `${base}/main.js`, resourceType: "script", t: T0 + 10 },
      { method: "GET", url: "http://localhost:3000/api/projects/check-name?name=SECRET-VALUE", resourceType: "fetch", t: T0 + 5080, durationMs: 84, status: 200 },
      { method: "POST", url: "http://localhost:3000/api/projects", resourceType: "xhr", t: T0 + 30_090, durationMs: 412.6, status: 201 },
      { method: "GET", url: "http://localhost:3000/api/projects/4f1c2a9e-8b7d-4c3a-9e1f-2a3b4c5d6e7f", resourceType: "fetch", t: T0 + 31_050, durationMs: 40, status: 200 },
      { method: "GET", url: "http://localhost:3000/api/notifications", resourceType: "fetch", t: T0 + 12_000, durationMs: 50, status: 200 },
      { method: "GET", url: "http://localhost:3000/api/notifications", resourceType: "fetch", t: T0 + 22_000, durationMs: 61, status: 200 },
      { method: "GET", url: "https://tracker.example.com/collect", resourceType: "fetch", t: T0 + 5100, status: 204 },
    ],
    marks: [{ t: T0 + 4900, label: "Step 2: details" }],
    shots: new Map([[0, "shots/001.jpg"], [5, "shots/002.jpg"], [8, "shots/003.jpg"]]),
  });
}

test("buildSession: steps, calls on the step that caused them, background calls, nothing typed or foreign", () => {
  const s = sample();
  assert.deepEqual(
    s.steps.map((x) => `${x.n} ${x.kind} ${x.path ?? x.target?.label}`),
    ["1 open /projects/new", "2 fill Project name", "3 fill Password", "4 click Next", "5 see /projects/new/details", "6 submit Create project", "7 see /projects/:param"],
  );
  assert.equal(s.steps[0].heading, "Create a project", "a second report of the same screen fills in its heading");
  assert.equal(s.steps[0].shot, "shots/001.jpg");
  assert.deepEqual(s.steps[3].calls, [{ method: "GET", path: "/api/projects/check-name", status: 200, startT: 5080, durationMs: 84 }]);
  assert.deepEqual(s.steps[5].calls, [{ method: "POST", path: "/api/projects", status: 201, startT: 30090, durationMs: 413 }]);
  assert.equal(s.steps[6].calls[0].path, "/api/projects/:param");
  assert.deepEqual(s.background, [{ method: "GET", path: "/api/notifications", status: 200, count: 2, p95Ms: 61 }]);
  assert.deepEqual(s.marks, [{ atStep: 4, label: "Step 2: details" }]);
  assert.equal(s.steps[2].target.sensitive, true);
  const json = JSON.stringify(s);
  assert.doesNotMatch(json, /SECRET-VALUE|tracker\.example|main\.js|4f1c2a9e|\?name=/);
  assert.equal(s.baseUrl, "http://localhost:4200");
  assert.equal(buildSession({ title: "x", baseUrl: "https://app.example.com", startedAt: T0, stoppedAt: T0 + 1, events: [], calls: [] }).baseUrl, undefined, "a non-local origin is not kept");
  assert.equal(canonicalJson(sample()), canonicalJson(sample()), "the same capture gives the same bytes");
});

// ---------------------------------------------------------------- import

async function project() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-record-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", [
    { id: "PAGE-new-project", type: "Page", title: "New project", attrs: { route: "/projects/new" } },
    { id: "PAGE-project-details", type: "Page", title: "Project details", attrs: { route: "/projects/new/details" } },
    { id: "PAGE-project", type: "Page", title: "Project", attrs: { route: "/projects/:id" } },
    { id: "API-get-check-name", type: "Endpoint", title: "GET /api/projects/check-name", attrs: { method: "GET", path: "/api/projects/check-name" } },
    { id: "API-post-projects", type: "Endpoint", title: "POST /api/projects", attrs: { method: "POST", path: "/api/projects" } },
    { id: "ACT-next", type: "Interaction", title: "Next", attrs: { event: "click", element: { label: "Next" } }, edges: { part_of: ["PAGE-new-project"], calls: ["API-get-check-name"] } },
    { id: "ACT-create", type: "Interaction", title: "Create project", attrs: { event: "ngSubmit", element: { label: "Create project" } }, edges: { part_of: ["PAGE-project-details"], calls: ["API-post-projects"] } },
  ]);
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

test("buildSession: messages the app showed go to the step they answered, scrubbed", () => {
  const T0 = Date.parse("2027-01-15T10:00:00Z");
  const s = buildSession({
    title: "Save",
    baseUrl: "http://localhost:3000",
    startedAt: T0,
    stoppedAt: T0 + 20000,
    events: [
      { kind: "route", t: T0, path: "/settings" },
      { kind: "click", t: T0 + 1000, target: { label: "Save", role: "button" } },
      { kind: "message", t: T0 + 1400, text: "Saved jane@example.com as 123456" },
      { kind: "message", t: T0 + 1500, text: "Saved jane@example.com as 123456" },
      { kind: "message", t: T0 + 15000, text: "Session expires soon" },
    ],
    calls: [],
  });
  assert.deepEqual(s.steps[1].shows, ["Saved <email> as #"]);
  assert.equal(s.steps.length, 2);
});

test("import: a session becomes a UserFlow with a step table, sequence and screen flow, screenshots as assets", async () => {
  const { root, store, done } = await project();
  try {
    const rec = path.join(root, ".kbx", "recordings");
    const dir = path.join(rec, "2027-01-15-create-project");
    await mkdir(path.join(dir, "shots"), { recursive: true });
    await mkdir(path.join(dir, "raw"), { recursive: true });
    for (const f of ["001", "002", "003"]) await writeFile(path.join(dir, "shots", `${f}.jpg`), Buffer.from(`jpeg-${f}`));
    await writeFile(path.join(dir, "raw", "trace.zip"), "x");
    await writeSession(dir, sample());
    // an older recording of the same workflow: the newest one is the flow
    const old = path.join(rec, "2027-01-01-create-project");
    await writeSession(old, { ...sample(), startedAt: "2020-01-01T00:00:00.000Z", steps: sample().steps.slice(0, 2) });

    const run = () => runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    const [r] = await run();
    assert.equal(r.result.stats.sessions, 2);
    const flows = (await store.loadAll()).nodes.filter((n) => n.fm.type === "UserFlow");
    assert.equal(flows.length, 1);
    const flow = flows[0];
    assert.equal(flow.fm.id, "FLOW-create-project");
    assert.deepEqual(flow.fm.edges.navigates_to.sort(), ["PAGE-new-project", "PAGE-project", "PAGE-project-details"]);
    assert.deepEqual(flow.fm.edges.performs.sort(), ["ACT-create", "ACT-next"]);
    assert.deepEqual(flow.fm.edges.calls.sort(), ["API-get-check-name", "API-post-projects"]);
    assert.equal(flow.fm.attrs.mode, "manual");
    assert.equal(flow.fm.attrs.durationMs, 40000);
    assert.equal(flow.fm.confidence, 0.7);
    assert.match(flow.fm.evidence.runtime[0], /recorded in \.kbx\/recordings\/2027-01-15-create-project\/create-project\.kbx-session\.json/);

    const body = getAutoBlock(flow.body, "journey");
    assert.match(body, /\| # \| When \| Step \| Screen \| Action \| API \| Status \| ms \| Shot \|/);
    assert.match(body, /\| 4 \| 0:05 \| \*\*Step 2: details\*\*<br>click “Next” \|.*\[Next\].*GET \/api\/projects\/check-name → \[GET \/api\/projects\/check-name\].*\| 200 \| 84 \| !\[step 4\]/);
    assert.match(body, /\| 6 \| 0:30 \| submit “Create project” .*\| 201 \| 413 \|/);
    assert.match(body, /```mermaid\nsequenceDiagram/);
    assert.match(body, /P1->>API: POST \/api\/projects|P\d->>API: POST \/api\/projects/);
    assert.match(body, /API-->>P\d: 201, 413 ms/);
    assert.match(body, /Note over U: Step 2: details/);
    assert.match(body, /```mermaid\nflowchart LR/);
    assert.match(body, /S1 -->\|"[^"|]*Next[^"|]*"\| S2/, "edge labels are quoted: a label with ( ) parses");
    assert.match(body, /Background calls \(2\)/);
    assert.match(body, /kbx record --open 2027-01-15-create-project/);
    assert.doesNotMatch(flow.body, /SECRET-VALUE/);
    const assetDir = store.abs("_assets/discovery.journeys/flows/FLOW-create-project");
    assert.deepEqual((await readdir(assetDir)).sort(), ["001.jpg", "004.jpg", "006.jpg"]);
    assert.match(body, /\]\(\.\.\/\.\.\/_assets\/discovery\.journeys\/flows\/FLOW-create-project\/004\.jpg\)/);

    // importing again changes nothing
    const before = await readFile(flow.path ? store.abs(flow.path) : "", "utf8");
    const [r2] = await run();
    assert.equal(r2.report.updated.length + r2.report.created.length, 0, `nothing changes: ${JSON.stringify(r2.report)}`);
    assert.equal(await readFile(store.abs(flow.path), "utf8"), before);
    assert.equal((await listSessions(rec)).length, 2);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------- a real browser

async function app() {
  const page = `<!doctype html><html><head><title>Projects</title><style>button{color:rgb(1,2,3)}</style></head><body>
<h1>Projects</h1>
<form id="f"><label>Project name <input name="name" id="name"></label>
<button type="button" data-testid="check">Check name</button>
<button type="submit">Create project</button></form>
<a href="#" id="go">Details</a>
<script>
document.querySelector("[data-testid=check]").addEventListener("click", () => fetch("/api/projects/check-name?name=" + document.getElementById("name").value));
document.getElementById("f").addEventListener("submit", (e) => { e.preventDefault(); fetch("/api/projects", { method: "POST", body: "{}" }).then(() => { history.pushState({}, "", "/projects/42"); document.querySelector("h1").textContent = "Project 42"; }); });
setInterval(() => fetch("/api/ping"), 700);
</script></body></html>`;
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/")) {
      const wait = req.url.startsWith("/api/projects") && req.method === "POST" ? 120 : 5;
      return setTimeout(() => res.writeHead(req.method === "POST" ? 201 : 200, { "content-type": "application/json" }).end("{}"), wait);
    }
    res.writeHead(200, { "content-type": "text/html" }).end(page);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

async function browserAvailable() {
  try {
    const { chromium } = await import("playwright-core");
    for (const channel of [undefined, "msedge", "chrome"]) {
      try {
        const b = await chromium.launch({ channel });
        await b.close();
        return channel ?? "chromium";
      } catch {}
    }
  } catch {}
  return undefined;
}

test("recordSession: a driven session in a real browser; values never captured, panel clicks ignored, app styles untouched", { timeout: 120_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const { server, base: url } = await app();
  const root = await mkdtemp(path.join(tmpdir(), "kbx-rec-live-"));
  try {
    const r = await recordSession({
      title: "Create project",
      baseUrl: url,
      path: "/projects/new",
      repo: root,
      dir: path.join(root, "recordings"),
      browser,
      headless: true,
      video: false,
      settleMs: 800,
      async drive(c) {
        const color = await c.page.evaluate(() => getComputedStyle(document.querySelector("button")).color);
        assert.equal(color, "rgb(1, 2, 3)", "the panel does not restyle the app");
        // a click inside the panel (its title line) is not a step
        const box = await c.page.locator("kbx-recorder").evaluate(() => null).then(() => c.page.evaluate(() => ({ w: innerWidth, h: innerHeight })));
        await c.page.waitForTimeout(1600); // the app polls before Start too
        await c.start();
        await c.page.mouse.click(box.w - 140, box.h - 110);
        await c.page.fill("#name", "SECRET-VALUE");
        c.mark("Step 2: create");
        await c.page.click("[data-testid=check]");
        await c.settle();
        await c.page.click("text=Create project");
        await c.page.waitForURL("**/projects/42");
        await c.page.waitForTimeout(600);
        await c.settle();
      },
    });
    const s = r.session;
    const kinds = s.steps.map((x) => `${x.kind}:${x.path ?? x.target?.testId ?? x.target?.label ?? ""}`);
    assert.deepEqual(kinds, ["open:/projects/new", "fill:Project name", "click:check", "submit:Create project", "see:/projects/:param"], JSON.stringify(s.steps, null, 1));
    assert.equal(s.steps[1].target.control, "name");
    assert.deepEqual(s.steps[2].calls.map((c) => `${c.method} ${c.path} ${c.status}`), ["GET /api/projects/check-name 200"]);
    const post = s.steps[3].calls.find((c) => c.method === "POST");
    assert.equal(post.status, 201);
    assert.ok(post.durationMs >= 100, `timed: ${post.durationMs}`);
    assert.ok(s.background.some((b) => b.path === "/api/ping" && b.count >= 1), "polling is background");
    assert.deepEqual(s.marks, [{ atStep: 3, label: "Step 2: create" }]);
    assert.ok(s.steps[0].shot && existsSync(path.join(r.dir, s.steps[0].shot)), "screenshots are taken");
    assert.ok(r.raw.trace && existsSync(r.raw.trace), "raw trace kept");
    assert.doesNotMatch(await readFile(r.file, "utf8"), /SECRET-VALUE|127\.0\.0\.1:\d+\/api|\?name/);
    assert.equal(s.baseUrl, url);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- autopilot

const AUTOPILOT_KB = [
  { id: "MOD-projects", type: "Module", title: "Projects" },
  { id: "MOD-reports", type: "Module", title: "Reports" },
  { id: "PAGE-projects", type: "Page", title: "Projects", attrs: { route: "/projects" }, edges: { part_of: ["MOD-projects"], renders: ["CMP-projects"] } },
  { id: "PAGE-project", type: "Page", title: "Project", attrs: { route: "/projects/:id" }, edges: { part_of: ["MOD-projects"] } },
  { id: "PAGE-reports", type: "Page", title: "Reports", attrs: { route: "/reports" }, edges: { part_of: ["MOD-reports"] } },
  { id: "PAGE-report", type: "Page", title: "Report", attrs: { route: "/reports/:reportId" }, edges: { part_of: ["MOD-reports"] } },
  { id: "CMP-projects", type: "Component", title: "ProjectsComponent" },
  { id: "API-delete", type: "Endpoint", title: "DELETE /api/projects/:id", attrs: { method: "DELETE", path: "/api/projects/:id" } },
  { id: "API-details", type: "Endpoint", title: "GET /api/details", attrs: { method: "GET", path: "/api/details" } },
  { id: "ACT-details", type: "Interaction", title: "Details", attrs: { event: "click", element: { label: "Details" } }, edges: { part_of: ["CMP-projects"], calls: ["API-details"] } },
  { id: "ACT-remove", type: "Interaction", title: "Remove", attrs: { event: "click", element: { label: "Archive it" } }, edges: { part_of: ["CMP-projects"], calls: ["API-delete"] } },
  { id: "ACT-save", type: "Interaction", title: "Save", attrs: { event: "ngSubmit", element: { label: "Save" } }, edges: { part_of: ["CMP-projects"] } },
  { id: "ACT-logout", type: "Interaction", title: "Log out", attrs: { event: "click", element: { label: "Log out" } }, edges: { part_of: ["CMP-projects"] } },
];

async function autopilotKb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-auto-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", AUTOPILOT_KB);
  return { root, store, nodes: (await store.loadAll()).nodes };
}

test("planWalk: modules, pages without ids first, only actions that open or show something", async () => {
  const { root, nodes } = await autopilotKb();
  try {
    const { planWalk } = await import("../dist/index.js");
    const plan = planWalk(nodes);
    assert.deepEqual(plan.map((m) => `${m.id}: ${m.pages.map((p) => p.route).join(" ")}`), ["MOD-projects: /projects /projects/:id", "MOD-reports: /reports /reports/:reportId"]);
    assert.deepEqual(plan[0].pages[0].actions.map((a) => a.label), ["Details"], "changing calls, submits and log out are never clicked");
    assert.deepEqual(planWalk(nodes, { only: ["reports"] }).map((m) => m.id), ["MOD-reports"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function lockedApp() {
  const seen = [];
  const layout = (body, script = "") => `<!doctype html><html><head><title>App</title></head><body>${body}<script>fetch("/api/track", { method: "POST", body: "{}" }).catch(() => {});${script}</script></body></html>`;
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const authed = /sid=1/.test(req.headers.cookie ?? "");
    const html = (b) => res.writeHead(200, { "content-type": "text/html" }).end(b);
    if (req.url === "/login" && req.method === "GET") return html(`<!doctype html><form method="post" action="/login"><input name="user"><input type="password" name="pw"><button>Sign in</button></form>`);
    if (req.url === "/login" && req.method === "POST") return res.writeHead(302, { location: "/projects", "set-cookie": "sid=1; Path=/" }).end();
    if (req.url.startsWith("/api/")) return res.writeHead(authed ? 200 : 401, { "content-type": "application/json" }).end("{}");
    if (!authed) return res.writeHead(302, { location: "/login" }).end();
    if (req.url === "/" || req.url === "/projects")
      return html(layout(`<h1>Projects</h1><a href="/projects/42">Alpha</a> <a href="/projects/43">Beta</a>
<button type="button" id="d">Details</button><div id="panel" hidden>more</div>
<button type="button" onclick="fetch('/api/projects/42', { method: 'DELETE' })">Archive it</button>
<form onsubmit="event.preventDefault(); fetch('/api/projects', { method: 'POST' })"><input name="n"><button>Save</button></form>
<div style="height:3000px"></div>`, `document.getElementById("d").onclick = () => { document.getElementById("panel").hidden = false; fetch("/api/details"); };`));
    if (/^\/projects\/\d+$/.test(req.url)) return html(layout(`<h1>Project</h1>`, `fetch("/api/projects/42");`));
    if (req.url === "/reports") return html(layout(`<h1>Reports</h1>`));
    res.writeHead(404).end("no");
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` })));
}

test("ids for routes from the app's own JSON lists", async () => {
  const { idsOfList, routeFromLists } = await import("../dist/index.js");
  assert.deepEqual(idsOfList([{ id: 7, title: "a" }, { id: 9 }]), ["7", "9"]);
  assert.deepEqual(idsOfList({ data: [{ uuid: "u-1" }] }), ["u-1"]);
  assert.deepEqual(idsOfList({ id: 3 }), []);
  const lists = new Map([["/api/documents", ["7", "9"]], ["/api/users/me", []]]);
  assert.equal(routeFromLists("/documents/:id", lists), "/documents/7");
  assert.equal(routeFromLists("/documents/:id/sign", lists), "/documents/7/sign");
  assert.equal(routeFromLists("/projects/:id", lists), undefined);
  assert.equal(routeFromLists("/documents/:id/fields/:fieldId", lists), undefined);
});

test("autopilot: pauses for login, then walks each module; ids from links; nothing changed; a saved login is reused", { timeout: 180_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const { autopilot } = await import("../dist/index.js");
  const { server, seen, base: url } = await lockedApp();
  const { root, store, nodes } = await autopilotKb();
  try {
    let logins = 0;
    const opts = {
      nodes,
      baseUrl: url,
      repo: root,
      dir: path.join(root, ".kbx", "recordings"),
      role: { name: "admin" },
      browser,
      headless: true,
      video: false,
      har: false,
      settleMs: 600,
      loginTimeoutMs: 20_000,
      async onLogin(page) {
        logins++;
        await page.fill("input[name=user]", "SECRET-USER");
        await page.fill("input[type=password]", "SECRET-PW");
        await page.click("text=Sign in");
      },
    };
    const r = await autopilot(opts);
    assert.equal(logins, 1, "the login wall was found and waited for");
    assert.ok(existsSync(path.join(root, ".kbx", "auth", "admin.json")), "login saved for the next run");
    assert.deepEqual(r.sessions.map((s) => `${s.session.module} ${s.session.mode}`), ["MOD-projects auto", "MOD-reports auto"]);
    const proj = r.sessions[0].session;
    const kinds = proj.steps.map((s) => `${s.kind}:${s.path ?? s.target?.label}`);
    assert.ok(kinds.includes("click:Details"), kinds.join(", "));
    assert.ok(kinds.includes("see:/projects/:param"), "the id came from a link on the list page");
    assert.ok(proj.steps.find((s) => s.target?.label === "Details").calls.some((c) => c.path === "/api/details"));
    assert.ok(!kinds.some((k) => /Archive|Save|Sign in/.test(k)), "changing actions and submits are never clicked");
    const rep = r.sessions[1].session;
    assert.deepEqual(rep.unreached, [{ path: "/reports/:reportId", why: "needs an id: no earlier page linked to one or listed one; set record.sampleIds" }]);
    const mutations = seen.filter((s) => !/^(GET|HEAD|OPTIONS) /.test(s) && s !== "POST /login");
    assert.deepEqual(mutations, [], "no changing request reached the app");
    for (const s of r.sessions) assert.doesNotMatch(await readFile(s.file, "utf8"), /SECRET-/);

    // the walk imports like any session
    const [imp] = await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.equal(imp.result.stats.sessions, 2);
    const flow = (await store.loadAll()).nodes.find((n) => n.fm.id === "FLOW-walk-projects");
    assert.ok(flow?.fm.tags.includes("autopilot"));
    assert.match(getAutoBlock(flow.body, "journey"), /^Autopilot walk/);
    assert.match(getAutoBlock((await store.loadAll()).nodes.find((n) => n.fm.id === "FLOW-walk-reports").body, "journey"), /\*\*Not reached:\*\*\n\n- `\/reports\/:reportId`/);

    // a second run: the saved login still works, no prompt
    const r2 = await autopilot({ ...opts, modules: ["MOD-reports"] });
    assert.equal(logins, 1);
    assert.equal(r2.sessions.length, 1);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
