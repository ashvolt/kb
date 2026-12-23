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
import { DataWords, fieldsOf, hasSensitive, isSensitiveName, localBody, maskValue } from "../dist/record/mask.js";
import { seen } from "../dist/journeys/generate.js";
import { gapsOf, mergeWalks, planWalk, buildRecording, buildSession, canonicalJson, journeysPlugin, listSessions, recordSession, runDiscovery, writeSession } from "../dist/index.js";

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
      { kind: "click", t: T0 + 5000, target: { label: "Next", role: "button", tag: "button", within: [{ kind: "part", name: "Project" }, { kind: "step", name: "Name" }, { kind: "bogus", name: "x" }] } },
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
  assert.deepEqual(s.steps[3].calls, [{ method: "GET", path: "/api/projects/check-name", query: ["name"], status: 200, startT: 5080, durationMs: 84 }]);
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

    const run = () => runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: { journeys: { screenshotsInKb: true } } });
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
    // each action keeps its screen and where on it it happened (unknown kinds dropped)
    const next = flow.fm.attrs.steps.find((s) => s.interaction === "ACT-next");
    assert.deepEqual(next.within, [{ kind: "part", name: "Project" }, { kind: "step", name: "Name" }]);
    assert.equal(next.page, "PAGE-new-project");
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
  { id: "PAGE-projects", type: "Page", title: "Projects", attrs: { route: "/projects" }, evidence: { code: ["src/projects.ts#L1-L9"] }, edges: { part_of: ["MOD-projects"], renders: ["CMP-projects"] } },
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
    assert.deepEqual(rep.unreached.map(({ code, ...u }) => (assert.match(code, /^[0-9a-f]{12}$/), u)), [{ path: "/reports/:reportId", why: "needs an id: no earlier page linked to one or listed one; set record.sampleIds", page: "PAGE-report" }]);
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

    // with the first walk in the KB: nothing to walk, no browser, no login
    const known = async () => (await store.loadAll()).nodes;
    const r3 = await autopilot({ ...opts, nodes: await known() });
    assert.deepEqual([r3.sessions.length, r3.plan.length, r3.covered.map((c) => c.route).sort()], [0, 0, ["/projects", "/projects/:id", "/reports", "/reports/:reportId"]]);
    assert.match(r3.covered.find((c) => c.id === "PAGE-report").note, /^needs an id/, "trying again would not find one");

    // the code of one page changes: only that page is walked, and the module's flow keeps the others
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src", "projects.ts"), "changed");
    const r4 = await autopilot({ ...opts, nodes: await known() });
    assert.deepEqual(r4.plan.map((m) => m.pages.map((p) => [p.route, p.how, p.why])), [[["/projects", "all", "its code changed since it was recorded"]]]);
    assert.equal(r4.sessions.length, 1);
    assert.ok(!r4.sessions[0].session.steps.some((s) => s.path === "/projects/:param"));
    await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    const merged = (await known()).find((n) => n.fm.id === "FLOW-walk-projects");
    assert.equal(merged.fm.attrs.parts.length, 2);
    assert.deepEqual([...merged.fm.edges.navigates_to].sort(), ["PAGE-project", "PAGE-projects"], "the page not walked again is still there");
    assert.equal(merged.fm.attrs.steps.filter((s) => s.interaction === "ACT-details").length, 1, "the page walked again is not there twice");
    assert.match(getAutoBlock(merged.body, "journey"), /with 1 earlier walk \(each page as last walked\)/);
    assert.deepEqual((await autopilot({ ...opts, nodes: await known() })).plan, []);
    // the code of the page that needs an id changes: tried once more, kept with the new version, then left alone
    await writeFile(path.join(root, "src", "report.ts"), "v1");
    const withReport = async () => (await known()).map((n) => (n.fm.id === "PAGE-report" ? { ...n, fm: { ...n.fm, evidence: { ...n.fm.evidence, code: ["src/report.ts"] } } } : n));
    const r5 = await autopilot({ ...opts, nodes: await withReport() });
    assert.deepEqual([r5.plan.flatMap((m) => m.pages.map((p) => p.route)), r5.sessions.length], [["/reports/:reportId"], 1]);
    await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.deepEqual((await autopilot({ ...opts, nodes: await withReport() })).plan, []);
    // everything again when asked
    assert.equal((await autopilot({ ...opts, nodes: await known(), full: true, modules: ["MOD-reports"] })).sessions.length, 1);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- values, API data and screen changes

test("masking: values, the app's own words, field names; passwords never", () => {
  assert.equal(maskValue("Jane Smith"), "J*** S***");
  assert.equal(maskValue("jane.smith@example.com"), "j***@example.com");
  assert.equal(maskValue("2027-01-15"), "####-##-##");
  const w = new DataWords(["Draft documents", "Save"]);
  w.addJson([{ name: "Jane Smith", status: "draft", kind: "Draft documents" }]);
  assert.equal(w.mask("Delete Jane Smith?"), "Delete J*** S***?");
  assert.equal(w.mask("Draft documents"), "Draft documents", "a label the code has is not data");
  assert.equal(w.mask("Save"), "Save");
  assert.equal(w.mask("Acme GmbH", true), "A*** G***", "unknown text of a table row is data");
  assert.deepEqual(fieldsOf({ email: "a@b.c", tags: [], items: [{ id: 1, note: null }, { id: 2, note: "x" }], by: { "a@b.c": 1 } }), ["email: string", "tags[]: empty", "items[].id: number", "items[].note: string?", "by.{key}: number"]);
  assert.deepEqual(localBody({ user: "jane", password: "hunter22", card: { cardNumber: "4111" } }), { user: "jane", password: "(never kept)", card: { cardNumber: "(never kept)" } });
  for (const n of ["password", "newPassword", "confirm_password", "cvv", "cardNumber", "accessToken", "otp"]) assert.ok(isSensitiveName(n), n);
  for (const n of ["description", "spin", "shipping", "passenger", "cardinality", "opinion", "name"]) assert.ok(!isSensitiveName(n), n);
  assert.ok(hasSensitive({ user: { newPassword: "x" } }) && hasSensitive({ cardNumber: "4111" }));
  assert.ok(!hasSensitive({ recipients: [{ token: "abc" }], password: "" }), "an app's own token does not cost the trace");
  assert.equal(seen("Save"), '"Save"');
  const re = seen("O*** (*** ####");
  assert.match("Open (Example 2027", new RegExp(re.slice(1, -1)));
});

test("buildRecording: the session is masked, the details hold the real values; Enter and double-click are one step", () => {
  const at = (s) => T0 + s * 1000;
  const { session: s, details: d } = buildRecording({
    title: "Invite",
    baseUrl: "http://localhost:3000",
    startedAt: T0,
    stoppedAt: at(60),
    events: [
      { kind: "route", t: T0, path: "/people" },
      { kind: "ui", t: at(0.01), ui: { what: "rows", name: "People", to: 2 } },
      { kind: "ui", t: at(0.4), ui: { what: "rows", name: "People", to: 2 } },
      { kind: "dblclick", t: at(2.3), target: { label: "Jane Smith", tag: "td", row: true } },
      { kind: "click", t: at(2), target: { label: "Jane Smith", tag: "td", row: true } },
      { kind: "click", t: at(2.2), target: { label: "Jane Smith", tag: "td", row: true } },
      { kind: "ui", t: at(2.6), ui: { what: "dialog-open", name: "Edit Jane Smith" } },
      { kind: "ui", t: at(2.6), ui: { what: "filled", name: "Name", value: "Jane Smith", valueType: "text" } },
      { kind: "ui", t: at(2.6), ui: { what: "filled", name: "Role", value: "Viewer", valueType: "choice" } },
      { kind: "select", t: at(4), target: { label: "Role", tag: "select" }, value: "Admin", valueType: "choice" },
      { kind: "fill", t: at(6), fid: "a:1", target: { label: "Email", control: "email", tag: "input" } },
      { kind: "value", t: at(6.5), fid: "a:1", value: "bo", valueType: "text" },
      { kind: "value", t: at(7), fid: "a:1", value: "bob@acme.com", valueType: "text" },
      { kind: "fill", t: at(8), fid: "a:2", target: { label: "Password", control: "password", tag: "input", sensitive: true } },
      { kind: "value", t: at(8.5), fid: "a:2", value: "hunter22", valueType: "text" },
      { kind: "press", t: at(10), key: "Enter", target: { label: "Email", tag: "input" } },
      { kind: "click", t: at(10.01), target: { label: "Invite", role: "button" } },
      { kind: "submit", t: at(10.02), target: { label: "Invite", role: "button" } },
      { kind: "ui", t: at(10.1), ui: { what: "disabled", name: "Invite" } },
      { kind: "message", t: at(10.6), text: "Invited bob@acme.com, thanks Jane Smith" },
      { kind: "ui", t: at(10.7), ui: { what: "enabled", name: "Invite" } },
      { kind: "ui", t: at(10.7), ui: { what: "rows", name: "People", from: 2, to: 3 } },
      { kind: "ui", t: at(50), ui: { what: "rows", name: "People", from: 3, to: 9 } },
    ],
    calls: [
      { method: "GET", url: "http://localhost:3000/api/people?page=1", resourceType: "fetch", t: at(0.1), status: 200, response: { items: [{ id: 1, name: "Jane Smith", role: "viewer" }] } },
      { method: "POST", url: "http://localhost:3000/api/invites", resourceType: "fetch", t: at(10.1), durationMs: 400, status: 201, request: { email: "bob@acme.com", password: "hunter22" }, response: { id: 7 } },
    ],
  });
  assert.deepEqual(s.steps.map((x) => [x.kind, x.target?.label, x.value]), [
    ["open", undefined, undefined],
    ["dblclick", "J*** S***", undefined],
    ["select", "Role", "Admin"],
    ["fill", "Email", "b***@acme.com"],
    ["fill", "Password", undefined],
    ["submit", "Invite", undefined],
  ]);
  assert.equal(s.steps[5].key, "Enter");
  assert.deepEqual(s.steps[0].ui, [{ what: "rows", name: "People", to: 2 }]);
  assert.deepEqual(s.steps[1].ui, [{ what: "dialog-open", name: "Edit J*** S***" }, { what: "filled", name: "Name", value: "J*** S***" }, { what: "filled", name: "Role", value: "Viewer" }]);
  assert.deepEqual(s.steps[5].ui, [{ what: "rows", name: "People", from: 2, to: 3 }], "a button off while saving is no change; much later changes are not this step's");
  assert.doesNotMatch(s.steps[5].shows[0], /bob|Jane/);
  assert.deepEqual(s.steps[0].calls[0].query, ["page"]);
  assert.deepEqual(s.steps[0].calls[0].returns, ["items[].id: number", "items[].name: string", "items[].role: string"]);
  assert.deepEqual(s.steps[5].calls[0].sends, ["email: string", "password: string"]);
  assert.doesNotMatch(JSON.stringify(s), /Jane|Smith|bob@|hunter22/);

  assert.equal(d.steps[3].value, "bob@acme.com");
  assert.equal(d.steps[1].label, "Jane Smith");
  assert.deepEqual(d.calls.map((c) => [c.step, c.method, c.url]), [[1, "GET", "/api/people?page=1"], [6, "POST", "/api/invites"]]);
  assert.deepEqual(d.calls[1].request, { email: "bob@acme.com", password: "(never kept)" });
  assert.doesNotMatch(JSON.stringify(d), /hunter22/, "a password is not kept, not even locally");
});

test("import: values masked by default, real or none when asked; screenshots only with real values", async () => {
  const { root, store, done } = await project();
  try {
    const dir = path.join(root, ".kbx", "recordings", "2027-01-15-new");
    await mkdir(path.join(dir, "shots"), { recursive: true });
    await mkdir(path.join(dir, "raw"), { recursive: true });
    await writeFile(path.join(dir, "shots", "001.jpg"), "jpeg");
    const { session, details } = buildRecording({
      title: "New",
      baseUrl: "http://localhost:3000",
      startedAt: T0,
      stoppedAt: T0 + 9000,
      events: [
        { kind: "route", t: T0, path: "/projects/new" },
        { kind: "fill", t: T0 + 1000, fid: "a", target: { label: "Client", tag: "input" } },
        { kind: "value", t: T0 + 1500, fid: "a", value: "Jane Smith", valueType: "text" },
        { kind: "click", t: T0 + 3000, target: { label: "Next", role: "button" } },
        { kind: "ui", t: T0 + 3400, ui: { what: "field-error", name: "Client", text: "Client is taken" } },
        { kind: "click", t: T0 + 6000, target: { label: "Bob Kent", tag: "td", row: true } },
      ],
      calls: [{ method: "GET", url: "http://localhost:3000/api/projects/check-name?name=Jane", resourceType: "fetch", t: T0 + 3050, status: 200, response: { free: false } }],
      shots: new Map([[0, "shots/001.jpg"]]),
    });
    await writeSession(dir, session);
    await writeFile(path.join(dir, "raw", "details.json"), JSON.stringify(details));
    const body = async (options) => {
      await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: { journeys: options } });
      return (await store.loadAll()).nodes.find((n) => n.fm.id === "FLOW-new");
    };
    let n = await body({});
    let b = getAutoBlock(n.body, "journey");
    assert.match(b, /fill “Client”: “J\\\*\\\*\\\* S\\\*\\\*\\\*”/);
    assert.match(b, /click “Next”<br>→ “Client” shows the error “Client is taken”/);
    assert.match(b, /### Data exchanged[\s\S]*\| 3 \| GET \/api\/projects\/check-name \(200\) \| name \|  \| free: boolean \|/);
    assert.doesNotMatch(b, /!\[step/, "screenshots show real data");
    assert.doesNotMatch(JSON.stringify(n), /Jane/);
    n = await body({ valuesInKb: "real" });
    b = getAutoBlock(n.body, "journey");
    assert.match(b, /fill “Client”: “Jane Smith”/);
    assert.match(b, /!\[step 1\]/);
    assert.doesNotMatch(JSON.stringify(n.fm.attrs.steps.map((s) => [s.text, s.shows])), /Jane|Bob/, "what journeys generate sends to the model stays masked");
    n = await body({ valuesInKb: "none" });
    assert.doesNotMatch(getAutoBlock(n.body, "journey"), /Jane|J\\\*/);
  } finally {
    await done();
  }
});

test("recordSession: values, API data and screen changes in a real browser; a password drops the trace", { timeout: 120_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const html = `<!doctype html><html><head><title>People</title></head><body><h1>People</h1>
<table><tbody id="rows"></tbody></table><button id="add">Invite person</button>
<div role="dialog" aria-label="Invite person" id="dlg" style="display:none"><form id="f">
<div><label>Email <input name="email" id="email"></label><p class="error-text" id="err"></p></div>
<div><label>Team <input name="team" id="team"></label></div>
<div><label>Role <select name="role"><option>Viewer</option><option>Admin</option></select></label></div>
<div><label><input type="checkbox" name="notify"> Notify</label></div>
<div><label>Your password <input type="password" name="password" id="pw"></label></div>
<button id="send" disabled>Send invite</button></form></div>
<script>
const $ = (x) => document.getElementById(x);
const load = () => fetch("/api/people").then((r) => r.json()).then((d) => { $("rows").innerHTML = d.items.map((p) => "<tr><td>" + p.name + "</td></tr>").join(""); });
load();
$("add").onclick = () => { $("dlg").style.display = "block"; fetch("/api/defaults").then((r) => r.json()).then((d) => { $("team").value = d.team; }); };
$("email").oninput = (e) => { const ok = e.target.value.includes("@"); $("err").textContent = ok ? "" : "Invalid email"; $("send").disabled = !ok; };
$("f").onsubmit = (e) => { e.preventDefault(); fetch("/api/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: $("email").value, role: "admin", password: $("pw").value }) }).then(load).then(() => { $("dlg").style.display = "none"; }); };
</script></body></html>`;
  const people = [{ id: 1, name: "Jane Smith" }];
  const server = http.createServer((req, res) => {
    const json = (v) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.url === "/api/people") return json({ items: people });
    if (req.url === "/api/defaults") return json({ team: "Acme Sales" });
    if (req.url === "/api/invites") return people.push({ id: 2, name: "Bob Jones" }), json({ id: 2 });
    res.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = await mkdtemp(path.join(tmpdir(), "kbx-rec-values-"));
  try {
    const run = (title, password) =>
      recordSession({
        title,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        path: "/people",
        repo: root,
        dir: path.join(root, "recordings"),
        browser,
        headless: true,
        video: false,
        settleMs: 800,
        async drive(c) {
          const { page } = c;
          await page.waitForSelector("td");
          await c.start();
          await page.waitForTimeout(700);
          await page.click("td");
          await page.click("#add");
          await page.waitForTimeout(700);
          await page.locator("#email").pressSequentially("bob", { delay: 20 });
          await page.waitForTimeout(700);
          await page.locator("#email").pressSequentially("@acme.com", { delay: 20 });
          await page.waitForTimeout(700);
          await page.selectOption("select", { label: "Admin" });
          await page.check("[name=notify]");
          if (password) await page.fill("#pw", "hunter22");
          await page.focus("#email");
          await page.keyboard.press("Enter");
          await page.waitForSelector("#dlg", { state: "hidden" });
          await page.waitForTimeout(700);
          await c.settle();
        },
      });
    const r = await run("Invite", false);
    const s = r.session;
    const seenJson = JSON.stringify(s, null, 1);
    const step = (kind, label) => s.steps.find((x) => x.kind === kind && x.target?.label === label);
    assert.deepEqual(s.steps.map((x) => x.kind), ["open", "click", "click", "fill", "select", "check", "submit"], seenJson);
    assert.deepEqual(s.steps[0].ui.filter((u) => u.what === "rows"), [{ what: "rows", name: "People", to: 1 }], seenJson);
    assert.equal(s.steps[1].target.label, "J*** S***", "a customer's name in a row");
    const open = step("click", "Invite person");
    assert.ok(open.ui.some((u) => u.what === "dialog-open" && u.name === "Invite person"), seenJson);
    assert.ok(open.ui.some((u) => u.what === "filled" && u.name === "Team" && u.value === "A*** S***"), seenJson);
    assert.deepEqual(open.calls[0].returns, ["team: string"]);
    const email = step("fill", "Email");
    assert.equal(email.value, "b***@acme.com");
    assert.ok(email.ui.some((u) => u.what === "field-error" && u.name === "Email" && u.text === "Invalid email"), seenJson);
    assert.ok(email.ui.some((u) => u.what === "enabled" && u.name === "Send invite"), seenJson);
    assert.ok(!email.ui.some((u) => u.what === "filled"), "what the person types is not the app's doing");
    assert.equal(s.steps[4].value, "Admin");
    assert.equal(s.steps[5].value, "ticked");
    // where on the screen each step happened: the dialog (named by the app), then its form
    assert.deepEqual(email.target.within, [{ kind: "dialog", name: "Invite person" }, { kind: "form" }], seenJson);
    assert.equal(open.target.within, undefined, "a button on the screen itself has no surroundings");
    const sub = s.steps[6];
    assert.equal(sub.key, "Enter");
    assert.deepEqual(sub.calls[0].sends, ["email: string", "role: string", "password: string"]);
    assert.ok(sub.ui.some((u) => u.what === "dialog-close"), seenJson);
    assert.ok(sub.ui.some((u) => u.what === "rows" && u.from === 1 && u.to === 2), seenJson);
    assert.doesNotMatch(await readFile(r.file, "utf8"), /Jane|Smith|bob@|Acme Sales/);
    const d = JSON.parse(await readFile(r.raw.details, "utf8"));
    assert.equal(d.steps[3].value, "bob@acme.com");
    assert.equal(d.steps[1].label, "Jane Smith");
    assert.deepEqual(d.calls.find((c) => c.method === "POST").response, { id: 2 });
    assert.ok(existsSync(r.raw.trace));

    const p = await run("Invite with password", true);
    assert.ok(p.secretUsed);
    assert.ok(!p.raw.trace && !p.raw.har && !existsSync(path.join(p.dir, "raw", "trace.zip")) && !existsSync(path.join(p.dir, "raw", "session.har")));
    assert.doesNotMatch((await readFile(p.file, "utf8")) + (await readFile(p.raw.details, "utf8")), /hunter22/);
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- browser tabs

test("tabs: opened, switched and closed; calls and changes on the step of their own tab; actions matched on that tab's page", async () => {
  const at = (s) => T0 + s * 1000;
  const { root, store, done } = await project();
  try {
    const s = buildSession({
      title: "Two tabs",
      baseUrl: base,
      startedAt: T0,
      stoppedAt: at(60),
      events: [
        { kind: "route", t: T0, tab: 4, path: "/projects/new" },
        { kind: "click", t: at(2), tab: 4, target: { label: "Help", role: "link" } },
        { kind: "route", t: at(2.5), tab: 6, path: "/help/42", opened: true },
        { kind: "click", t: at(5), tab: 6, target: { label: "Use this", role: "button" } },
        { kind: "ui", t: at(5.2), tab: 4, ui: { what: "filled", name: "Client", value: "x", valueType: "text" } },
        { kind: "route", t: at(6), tab: 4, path: "/projects/new", switched: true, closed: 6 },
        { kind: "click", t: at(8), tab: 4, target: { label: "Next", role: "button" } },
        { kind: "route", t: at(10), tab: 9, site: "pay.example.com", opened: true },
      ],
      calls: [
        { method: "GET", url: "http://localhost:3000/api/late", resourceType: "fetch", t: at(2.9), tab: 4, status: 200 },
        { method: "GET", url: "http://localhost:3000/api/help", resourceType: "fetch", t: at(2.4), tab: 6, status: 200 },
        { method: "GET", url: "http://localhost:3000/api/article", resourceType: "fetch", t: at(2.8), tab: 6, status: 200 },
      ],
    });
    assert.deepEqual(s.steps.map((x) => [x.kind, x.tab, x.path ?? x.site ?? x.target.label]), [
      ["open", 1, "/projects/new"],
      ["click", 1, "Help"],
      ["see", 2, "/help/:param"],
      ["click", 2, "Use this"],
      ["see", 1, "/projects/new"],
      ["click", 1, "Next"],
      ["see", 3, "pay.example.com"],
    ]);
    assert.deepEqual(s.steps[1].calls.map((c) => c.path), ["/api/late"], "the first tab's late answer stays with its click");
    assert.deepEqual(s.steps[2].calls.map((c) => c.path), ["/api/help", "/api/article"], "what the new tab loads is its own");
    assert.deepEqual(s.steps[3].ui, [{ what: "filled", name: "Client", value: "x***", tab: 1 }], "a picker window fills the first tab");
    assert.equal(s.steps[4].closed, 2);

    await writeSession(path.join(root, ".kbx", "recordings", "2027-01-15-tabs"), s);
    await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    const n = (await store.loadAll()).nodes.find((x) => x.fm.id === "FLOW-two-tabs");
    const b = getAutoBlock(n.body, "journey");
    assert.match(b, /3 browser tabs/);
    assert.match(b, /open \/help\/:param in a new tab \(tab 2\)/);
    assert.match(b, /_tab 2:_ click “Use this”.*in tab 1, “Client” is filled in/);
    assert.match(b, /close tab 2, back to tab 1: \/projects\/new/);
    assert.match(b, /_tab 1:_ click “Next”.*\[Next\]/, "matched on the first tab's page again");
    assert.match(b, /open pay\.example\.com \(another site, not recorded\) in a new tab \(tab 3\)/);
    assert.match(b, /-\.->\|"close tab 2, back to tab 1"\|/);
  } finally {
    await done();
  }
});

test("recordSession: a workflow over several tabs in a real browser", { timeout: 120_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const html = {
    "/orders": `<title>Orders</title><h1>Orders</h1><a href="/invoice" target="_blank">Invoice</a> <a href="/notes">Notes</a> <label>Client <input id="client"></label>
<button id="pick" onclick="window.open('/pick')">Pick client</button><button onclick="fetch('/api/save',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})">Save</button>`,
    "/invoice": `<title>Invoice</title><h1>Invoice</h1><script>fetch('/api/invoice')</script><button onclick="fetch('/api/sent',{method:'POST'})">Send</button>`,
    "/notes": `<title>Notes</title><h1>Notes</h1>`,
    "/pick": `<title>Pick</title><h1>Pick</h1><button onclick="opener.document.getElementById('client').value='Acme';setTimeout(()=>window.close(),300)">Choose first</button>`,
  };
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/")) return res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html><body>${html[req.url] ?? ""}</body></html>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = await mkdtemp(path.join(tmpdir(), "kbx-rec-tabs-"));
  try {
    const r = await recordSession({
      title: "Tabs",
      baseUrl: `http://127.0.0.1:${server.address().port}`,
      path: "/orders",
      repo: root,
      dir: path.join(root, "recordings"),
      browser,
      headless: true,
      video: false,
      settleMs: 800,
      async drive(c) {
        const { page, context } = c;
        await c.start();
        const opens = async (act) => {
          const [p] = await Promise.all([context.waitForEvent("page"), act()]);
          await p.waitForSelector("h1");
          await p.waitForTimeout(900);
          return p;
        };
        const invoice = await opens(() => page.click("text=Invoice"));
        await invoice.click("text=Send");
        await invoice.waitForTimeout(400);
        // the person goes back to the first tab: only the mouse tells
        await page.mouse.move(300, 300);
        await page.waitForTimeout(1100);
        await page.click("text=Save");
        await page.waitForTimeout(500);
        // a tab behind this one: the person stays
        await opens(() => page.click("text=Notes", { modifiers: ["Control"] }));
        const picker = await opens(() => page.click("#pick"));
        await Promise.all([picker.waitForEvent("close"), picker.click("text=Choose first")]);
        await page.waitForTimeout(1200);
        await c.settle();
      },
    });
    const s = r.session;
    const dump = JSON.stringify(s.steps, null, 1);
    assert.deepEqual(
      s.steps.map((x) => `${x.tab} ${x.kind} ${x.path ?? x.target.label}${x.opened ? " opened" : ""}${x.switched ? " switched" : ""}${x.closed ? ` closed ${x.closed}` : ""}`),
      ["1 open /orders", "1 click Invoice", "2 see /invoice opened", "2 click Send", "1 see /orders switched", "1 click Save", "1 click Notes", "3 see /notes opened", "1 click Pick client", "4 see /pick opened", "4 click Choose first", "1 see /orders switched closed 4"],
      dump,
    );
    assert.deepEqual(s.steps[3].calls.map((c) => c.path), ["/api/sent"]);
    assert.deepEqual(s.steps[5].calls.map((c) => c.path), ["/api/save"]);
    assert.ok(s.steps.some((x) => (x.ui ?? []).some((u) => u.what === "filled" && u.name === "Client")), dump);
    assert.ok(s.steps[2].shot && s.steps[4].shot && s.steps[2].shot !== s.steps[4].shot, "each tab has its own screenshots");
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("recordSession: another site is a step by name only; a password typed there still drops the trace", { timeout: 120_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const server = http.createServer((_q, res) => res.writeHead(200, { "content-type": "text/html" }).end('<h1>Cart</h1><a href="https://pay.example.com/secret-path" target="_blank">Pay</a>'));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = await mkdtemp(path.join(tmpdir(), "kbx-rec-site-"));
  try {
    const run = (appOrigins) =>
      recordSession({
        title: "Pay",
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        repo: root,
        dir: path.join(root, "recordings"),
        browser,
        headless: true,
        video: false,
        settleMs: 500,
        appOrigins,
        async drive({ page, context, start, settle }) {
          // answered here: no request leaves the machine
          await context.route("https://pay.example.com/**", (r) => r.fulfill({ contentType: "text/html", body: '<h1>Account of Jane</h1><label>Name <input id="n"></label><input type="password" id="p">' }));
          await start();
          const [pay] = await Promise.all([context.waitForEvent("page"), page.click("text=Pay")]);
          await pay.waitForSelector("h1");
          await pay.waitForTimeout(900);
          await pay.fill("#n", "Jane Smith");
          if (!appOrigins) await pay.fill("#p", "hunter22");
          await pay.waitForTimeout(600);
          await settle();
        },
      });
    const r = await run(undefined);
    assert.deepEqual(r.session.steps.map((s) => [s.kind, s.site ?? s.target?.label ?? s.path]), [["open", "/"], ["click", "Pay"], ["see", "pay.example.com"]]);
    assert.ok(!r.session.steps[2].shot, "no screenshot of another site");
    assert.doesNotMatch((await readFile(r.file, "utf8")) + (await readFile(r.raw.details, "utf8")), /Jane|secret-path|hunter22/);
    assert.ok(r.secretUsed && !r.raw.trace && !r.raw.har);
    const own = await run(["https://pay.example.com"]);
    assert.deepEqual(own.session.steps.map((s) => [s.kind, s.path ?? s.target?.label]), [["open", "/"], ["click", "Pay"], ["see", "/secret-path"], ["fill", "Name"]], "a site the app owns is recorded");
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- walking only what is missing

test("gapsOf: who recorded it does not matter; role, code version, failures and untried actions do", async () => {
  const { root, nodes } = await autopilotKb();
  try {
    const plan = planWalk(nodes, { only: ["projects"] });
    const prints = { "PAGE-projects": "a1", "PAGE-project": "b1" };
    const flow = (id, attrs, steps) => ({ path: "", body: "", fm: { id, type: "UserFlow", title: id, status: "draft", edges: {}, evidence: {}, attrs: { source: "recording", mode: "manual", role: "admin", recordedAt: "2027-01-15T10:00:00Z", code: prints, steps, ...attrs } } });
    const visit = [
      { n: 1, kind: "open", text: "open /projects", page: "PAGE-projects" },
      { n: 2, kind: "click", text: "click “Details”", interaction: "ACT-details" },
      { n: 3, kind: "see", text: "arrive at /projects/:param", page: "PAGE-project" },
      { n: 4, kind: "call", text: "GET /api/projects/:param (200)", status: 200, causedBy: 3 },
    ];
    const gaps = (flows, o = {}) => {
      const g = gapsOf(plan, [...nodes, ...flows], { prints, role: "admin", ...o });
      return [...g.todo.flatMap((m) => m.pages.map((p) => `${p.route}: ${p.why}`)), ...g.covered.map((c) => `${c.route} by ${c.by}`)];
    };
    assert.deepEqual(gaps([]), ["/projects: never recorded", "/projects/:id: never recorded"]);
    assert.deepEqual(gaps([flow("FLOW-a", {}, visit)]), ["/projects by person", "/projects/:id by person"], "a person's recording counts");
    assert.deepEqual(gaps([flow("FLOW-a", { role: "viewer" }, visit)]), ["/projects: never recorded", "/projects/:id: never recorded"], "another role may see something else");
    assert.deepEqual(gaps([flow("FLOW-a", { role: undefined }, visit)], { soleRole: true }), ["/projects by person", "/projects/:id by person"]);
    assert.deepEqual(gaps([flow("FLOW-a", { code: { "PAGE-projects": "a0", "PAGE-project": "b1" } }, visit)]), ["/projects: its code changed since it was recorded", "/projects/:id by person"]);
    assert.deepEqual(gaps([flow("FLOW-a", { code: undefined }, visit)]), ["/projects: recorded without a code version", "/projects/:id: recorded without a code version"]);
    assert.deepEqual(gaps([flow("FLOW-a", {}, visit.filter((s) => s.n !== 2))]), ["/projects: 1 action not tried yet", "/projects/:id by person"]);
    assert.deepEqual(gaps([flow("FLOW-a", {}, visit.map((s) => (s.n === 4 ? { ...s, status: 500 } : s)))]), ["/projects/:id: a call failed on it last time", "/projects by person"]);
    // walks: an action looked for and not there is settled; a walk whose files are elsewhere cannot be added to
    const walked = flow("FLOW-w", { mode: "auto", file: "x/w.json", walk: { "PAGE-projects": { clicked: [], absent: ["ACT-details"] } }, unreached: [{ path: "/projects/:id", why: "HTTP 500", page: "PAGE-project" }] }, visit.slice(0, 1));
    assert.deepEqual(gaps([walked]), ["/projects/:id: not reached last time (HTTP 500)", "/projects by walk"]);
    const unnamed = flow("FLOW-w", { mode: "auto", file: "x/w.json", walk: { "PAGE-projects": { clicked: ["ACT-details"], absent: [] }, "PAGE-project": { clicked: [], absent: [] } } }, [{ n: 1, kind: "see", text: "arrive at /:param", unmatched: true }]);
    assert.deepEqual(gaps([unnamed]), ["/projects by walk", "/projects/:id by walk"], "steps that name no page: the walk's own list counts");
    assert.deepEqual(gaps([walked], { hasSession: () => false }), ["/projects: never recorded", "/projects/:id: never recorded"]);
    assert.deepEqual(gaps([walked, flow("FLOW-a", { recordedAt: "2027-01-16T10:00:00Z" }, visit)]), ["/projects by person", "/projects/:id by person"], "a person got there since");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("mergeWalks: each page as last walked; extra actions are added; a page not reached or left halfway keeps what was known", () => {
  const w = (page, how, from, more = {}) => ({ page, how, from, done: true, clicked: [], absent: [], ...more });
  const see = (p, t, n) => ({ kind: n === 1 ? "open" : "see", path: p, t, n, shot: "shots/1.jpg" });
  const click = (label, t, n) => ({ kind: "click", target: { label }, t, n });
  const walk = (day, steps, pages, more = {}) => ({
    title: "Walk: X", file: `${day}/x.kbx-session.json`, source: "recording", test: false, steps,
    session: { dir: `/rec/${day}`, mode: "auto", recordedAt: `2027-01-${day}T10:00:00Z`, durationMs: 1000, background: [], walk: pages, code: { A: day, B: day }, raw: {}, ...more },
  });
  const first = walk("01", [see("/", 0, 1), see("/a", 100, 2), click("old", 200, 3), see("/b", 500, 4)], [w("A", "all", 100), w("B", "all", 500)]);
  const again = walk("02", [see("/", 0, 1), see("/a", 50, 2), click("new", 90, 3), see("/b", 600, 4)], [w("A", "all", 50), w("B", "miss", 600)], { unreached: [{ path: "/b", why: "HTTP 500", page: "B" }] });
  const rest = walk("03", [see("/", 0, 1), see("/a", 10, 2), click("more", 20, 3), see("/b", 300, 4)], [w("A", "rest", 10), w("B", "all", 300, { done: false })]);
  const told = (m) => m.steps.map((s) => `${s.path ?? s.target.label}@${s.t}`);
  const m2 = mergeWalks([again, first]);
  assert.deepEqual(told(m2), ["/@0", "/a@100", "new@140", "/b@650"]);
  assert.deepEqual(m2.session.unreached.map((u) => u.path), ["/b"]);
  assert.deepEqual(m2.session.code, { A: "02", B: "01" });
  assert.deepEqual(m2.steps.map((s) => [s.part, s.n]), [[0, 1], [1, 2], [1, 3], [0, 4]]);
  assert.match(m2.steps[1].shot.replace(/\\/g, "/"), /\/rec\/02\/shots\/1\.jpg$/);
  const m3 = mergeWalks([first, again, rest]);
  assert.deepEqual(told(m3).map((x) => x.split("@")[0]), ["/", "/a", "new", "/a", "more", "/b"]);
  assert.equal(m3.steps.filter((s) => s.kind === "open").length, 1);
  const old = walk("00", [see("/a", 0, 1)], undefined, { unreached: [{ path: "/a", why: "HTTP 500" }] });
  assert.deepEqual(mergeWalks([old, first]).session.unreached, [], "a walk of the older format says nothing beside a new one");
  assert.deepEqual(told(mergeWalks([first, again], (p) => p !== "B")).at(-1), "new@140", "a page the KB no longer has is left out");
});
