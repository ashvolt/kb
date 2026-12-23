import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../dist/index.js";
import { effectOf } from "../dist/report.js";

const PAGE = `---
id: API-get-orders
type: Endpoint
title: GET /orders
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  method: GET
---

# GET /orders

## Summary
<!-- kbx:auto:summary -->
Lists orders.
<!-- /kbx:auto:summary -->

## Notes
`;

async function setup(opts = {}) {
  const kb = await mkdtemp(path.join(os.tmpdir(), "kbx-studio-"));
  await mkdir(path.join(kb, "api"), { recursive: true });
  await writeFile(path.join(kb, "kb.yaml"), "spec: 0.1.0\nproduct: demo\nview: as-is\ndocs: []\n");
  await writeFile(path.join(kb, "api/API-get-orders.md"), PAGE);
  const { app } = createApp({ kbRoot: kb, ...opts });
  const req = (url, init = {}) => app.request(`http://localhost${url}`, { ...init, headers: { host: "localhost:4321", ...(init.headers ?? {}) } });
  const W = { "content-type": "application/json", "x-kbx": "1" };
  return { kb, req, W };
}

test("lists and reads nodes with a revision", async () => {
  const { req } = await setup();
  const { nodes } = await (await req("/api/nodes")).json();
  assert.deepEqual(nodes.map((n) => n.id), ["API-get-orders"]);
  const d = await (await req("/api/nodes/API-get-orders")).json();
  assert.equal(d.fm.title, "GET /orders");
  assert.match(d.rev, /^[0-9a-f]{12}$/);
});

test("save: human edits persist, generated blocks are protected, stale revisions rejected", async () => {
  const { kb, req, W } = await setup();
  const d = await (await req("/api/nodes/API-get-orders")).json();
  const put = (body) => req("/api/nodes/API-get-orders", { method: "PUT", headers: W, body: JSON.stringify(body) });

  let r = await put({ fm: d.fm, body: d.body.replace("Lists orders.", "Hacked."), rev: d.rev });
  assert.equal(r.status, 422, "editing an auto block without taking ownership");

  r = await put({ fm: { ...d.fm, type: "Page" }, body: d.body, rev: d.rev });
  assert.equal(r.status, 422, "type is immutable");

  r = await put({ fm: { ...d.fm, status: "verified" }, body: d.body.replace("## Notes\n", "## Notes\n\nChecked.\n"), rev: d.rev });
  assert.equal(r.status, 200);
  const file = await readFile(path.join(kb, "api/API-get-orders.md"), "utf8");
  assert.match(file, /status: verified/);
  assert.match(file, /Checked\./);
  assert.match(file, /<!-- kbx:auto:summary -->\nLists orders\./);

  r = await put({ fm: d.fm, body: d.body, rev: d.rev });
  assert.equal(r.status, 409, "old revision after a save");

  // taking ownership = removing the markers; then the text is free to change
  const d2 = await (await req("/api/nodes/API-get-orders")).json();
  const owned = d2.body.replace("<!-- kbx:auto:summary -->\n", "").replace("\n<!-- /kbx:auto:summary -->", "").replace("Lists orders.", "Lists the customer's orders.");
  r = await put({ fm: d2.fm, body: owned, rev: d2.rev });
  assert.equal(r.status, 200);
});

test("create assigns a unique id, proposed status and backlog state for work items", async () => {
  const { kb, req, W } = await setup();
  const mk = (b) => req("/api/nodes", { method: "POST", headers: W, body: JSON.stringify(b) });
  const a = await (await mk({ type: "Story", title: "Cancel an order" })).json();
  const b = await (await mk({ type: "Story", title: "Cancel an order" })).json();
  assert.notEqual(a.id, b.id);
  const file = await readFile(path.join(kb, `delivery/stories/${a.id}.md`), "utf8");
  assert.match(file, /status: proposed/);
  assert.match(file, /state: backlog/);
  assert.equal((await mk({ type: "Nope", title: "x" })).status, 422);
  assert.equal((await mk({ type: "Story", title: "  " })).status, 422);
});

test("security: host check, CSRF header, origin check, asset traversal", async () => {
  const { kb, req, W } = await setup();
  assert.equal((await req("/api/meta", { headers: { host: "evil.example" } })).status, 403, "DNS rebinding");
  assert.equal((await req("/api/assets/a.txt", { method: "PUT", body: "x" })).status, 403, "missing x-kbx");
  assert.equal((await req("/api/assets/a.txt", { method: "PUT", headers: { ...W, origin: "http://evil.example" }, body: "x" })).status, 403, "cross origin");
  assert.equal((await req("/api/assets/..%2F..%2Fpwn.txt", { method: "PUT", headers: W, body: "x" })).status, 400);
  assert.equal(existsSync(path.join(kb, "..", "pwn.txt")), false);

  const ok = await req("/api/assets/diagrams/a.svg", { method: "PUT", headers: W, body: "<svg/>" });
  assert.equal(ok.status, 200);
  const got = await req("/api/assets/diagrams/a.svg");
  assert.match(got.headers.get("content-security-policy") ?? "", /sandbox/);
  assert.equal(await got.text(), "<svg/>");
});

test("team mode requires the token", async () => {
  const { req } = await setup({ host: "0.0.0.0", token: "s3cret" });
  assert.equal((await req("/api/meta")).status, 401);
  assert.equal((await req("/api/meta", { headers: { authorization: "Bearer wrong!" } })).status, 401);
  assert.equal((await req("/api/meta", { headers: { authorization: "Bearer s3cret" } })).status, 200);
  const r = await req("/api/meta?token=s3cret");
  assert.match(r.headers.get("set-cookie") ?? "", /kbx_token=s3cret; HttpOnly/);
});

test("change requests: hidden without a flow, routed to it, serialized, local-only actions", async () => {
  const none = await setup();
  assert.equal((await (await none.req("/api/meta")).json()).flow, false);
  assert.equal((await none.req("/api/flow/crs")).status, 404);

  const calls = [];
  let running = 0;
  let overlap = false;
  const flow = {
    status: async () => ({ branch: "main", host: "plain git", reviews: false }),
    list: async () => [{ id: "CR-x", title: "X", status: "proposed", state: "backlog", changes: 0, work: {} }],
    detail: async (id) => ({ id, title: "X", actions: ["submit"] }),
    open: async (o) => (calls.push(["open", o]), { id: "CR-new", message: "ok" }),
    switchTo: async () => ({ message: "" }),
    submit: async (id) => {
      running++;
      if (running > 1) overlap = true;
      await new Promise((r) => setTimeout(r, 20));
      running--;
      calls.push(["submit", id]);
      return { message: "submitted" };
    },
    approve: async (id, by) => (calls.push(["approve", id, by]), { message: "approved" }),
    plan: async () => ({ message: "" }),
    accept: async () => {
      throw new Error("CR-x work is todo, not done");
    },
    sync: async () => ({ message: "" }),
  };
  const { req, W } = await setup({ flow });
  const meta = await (await req("/api/meta")).json();
  assert.equal(meta.flow, true);
  assert.equal(meta.flowWrite, true);
  assert.equal((await (await req("/api/flow/crs")).json()).crs[0].id, "CR-x");
  assert.deepEqual((await (await req("/api/flow/crs/CR-x")).json()).actions, ["submit"]);
  assert.equal((await req("/api/flow/crs/..%2Fetc")).status, 409, "ids are validated");

  assert.equal((await req("/api/flow/crs/CR-x/submit", { method: "POST", body: "{}" })).status, 403, "needs x-kbx");
  await Promise.all([1, 2].map(() => req("/api/flow/crs/CR-x/submit", { method: "POST", headers: W, body: "{}" })));
  assert.equal(overlap, false, "git actions never interleave");
  await req("/api/flow/crs/CR-x/approve", { method: "POST", headers: W, body: JSON.stringify({ by: [" Ann ", 3, ""] }) });
  assert.deepEqual(calls.at(-1), ["approve", "CR-x", ["Ann"]]);
  const acc = await req("/api/flow/crs/CR-x/accept", { method: "POST", headers: W, body: "{}" });
  assert.equal(acc.status, 409);
  assert.match((await acc.json()).error, /not done/);
  assert.equal((await req("/api/flow/crs", { method: "POST", headers: W, body: JSON.stringify({ title: " " }) })).status, 400);
  assert.equal((await (await req("/api/flow/crs", { method: "POST", headers: W, body: JSON.stringify({ title: "New thing" }) })).json()).id, "CR-new");

  // team-server mode: read, but no git actions
  const team = await setup({ flow, host: "0.0.0.0", token: "t" });
  const auth = { authorization: "Bearer t" };
  assert.equal((await (await team.req("/api/meta", { headers: auth })).json()).flowWrite, false);
  assert.equal((await team.req("/api/flow/crs", { headers: auth })).status, 200);
  assert.equal((await team.req("/api/flow/crs/CR-x/submit", { method: "POST", headers: { ...W, ...auth }, body: "{}" })).status, 403);
});

test("interview: hidden without one, validated keys, answers serialized, errors as 409", async () => {
  const none = await setup();
  assert.equal((await (await none.req("/api/meta")).json()).interview, false);
  assert.equal((await none.req("/api/interview")).status, 404);

  const answers = [];
  const interview = {
    state: async () => ({ questions: [{ key: "roles", section: "people", text: "Who uses the product?", help: "", list: true }], answered: 2 }),
    answer: async (key, text) => {
      if (key === "ac:FEAT-gone") throw new Error("this question is no longer open");
      answers.push([key, text]);
      return { created: ["ROLE-customer"], updated: [] };
    },
  };
  const { req, W } = await setup({ interview });
  assert.equal((await (await req("/api/meta")).json()).interview, true);
  assert.equal((await (await req("/api/interview")).json()).questions[0].key, "roles");
  assert.equal((await req("/api/interview", { method: "POST", body: JSON.stringify({ key: "roles", text: "x" }) })).status, 403, "needs x-kbx");
  for (const key of ["../x", "roles:feat", "ROLES", 3]) assert.equal((await req("/api/interview", { method: "POST", headers: W, body: JSON.stringify({ key, text: "x" }) })).status, 400, `bad key ${key}`);
  assert.equal((await req("/api/interview", { method: "POST", headers: W, body: JSON.stringify({ key: "roles" }) })).status, 400, "text required");
  const r = await req("/api/interview", { method: "POST", headers: W, body: JSON.stringify({ key: "roles", text: "Customer" }) });
  assert.deepEqual(await r.json(), { created: ["ROLE-customer"], updated: [] });
  assert.deepEqual(answers, [["roles", "Customer"]]);
  const gone = await req("/api/interview", { method: "POST", headers: W, body: JSON.stringify({ key: "ac:FEAT-gone", text: "x" }) });
  assert.equal(gone.status, 409);
});

test("per-node documents: a capability BRD opens by its path under _docs/", async () => {
  const { kb, req } = await setup();
  await mkdir(path.join(kb, "business/capabilities"), { recursive: true });
  await writeFile(
    path.join(kb, "business/capabilities/CAP-orders.md"),
    "---\nid: CAP-orders\ntype: Capability\ntitle: Order management\nstatus: draft\nconfidence: 0.5\norigin: human\n---\n\n# Order management\n\n## Notes\n",
  );
  const r = await req(`/api/doc?path=${encodeURIComponent("capabilities/CAP-orders/brd")}`);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.path, "_docs/capabilities/CAP-orders/brd.md");
  assert.match(d.title, /Order management/);
  assert.match(d.markdown, /^# Business Requirements: Order management$/m);
  assert.doesNotMatch(d.markdown, /Template error/);
  assert.equal((await req(`/api/doc?path=${encodeURIComponent("capabilities/CAP-nope/brd")}`)).status, 404);

  // listed under their template, for the sidebar
  const list = await (await req("/api/docs")).json();
  assert.equal(list.templates.find((t) => t.name === "brd-capability").each, "Capability");
  assert.deepEqual(list.nodeDocs.filter((x) => x.template === "brd-capability"), [{ template: "brd-capability", label: "Business Requirements", id: "CAP-orders", title: "Order management", name: "capabilities/CAP-orders/brd" }]);
});

test("templates: documents and tree pages are edited as the KB's own copy, and go back to the built-in", async () => {
  const { kb, req, W } = await setup();
  const t = await (await req("/api/template?doc=brd")).json();
  assert.equal(t.path, "_templates/brd.md");
  assert.equal(t.overridden, false);
  assert.equal(t.builtin, true);
  const put = (q, body) => req(`/api/template?${q}`, { method: "PUT", headers: W, body: JSON.stringify(body) });
  assert.equal((await put("doc=brd", { text: "# Our BRD\n", rev: "stale" })).status, 409);
  assert.equal((await put("doc=brd", { text: "---\neach: Nope\n---\n# x\n", rev: t.rev })).status, 422, "front matter is checked");
  assert.equal((await put("doc=brd", { text: "# Our BRD\n\nWritten our way.\n", rev: t.rev })).status, 200);
  assert.equal(await readFile(path.join(kb, "_templates/brd.md"), "utf8"), "# Our BRD\n\nWritten our way.\n");
  assert.match((await (await req("/api/docs/brd")).json()).markdown, /Written our way/);
  assert.equal((await (await req("/api/template?doc=brd")).json()).overridden, true);
  assert.equal((await req("/api/template?doc=brd", { method: "DELETE", headers: W })).status, 200);
  assert.ok(!existsSync(path.join(kb, "_templates/brd.md")));

  // a tree README: its layout source; a README that only shows a document edits that document
  const home = await (await req(`/api/template?layout=sdlc&path=${encodeURIComponent("02-Product/Capability-Catalog/README.md")}`)).json();
  assert.equal(home.path, "_templates/layouts/sdlc/02-Product/Capability-Catalog/README.md");
  assert.match(home.text, /table: Capability/);
  const r = await put(`layout=sdlc&path=${encodeURIComponent("02-Product/Capability-Catalog/README.md")}`, { text: home.text.replace("Every capability", "All our capabilities"), rev: home.rev });
  assert.equal(r.status, 200);
  const page = await (await req(`/api/layouts/sdlc/page?path=${encodeURIComponent("02-Product/Capability-Catalog/README.md")}`)).json();
  assert.match(page.markdown, /All our capabilities/);
  const brd = await (await req(`/api/template?layout=sdlc&path=${encodeURIComponent("04-Analysis/BRD/README.md")}`)).json();
  assert.equal(brd.path, "_templates/brd.md");
  assert.equal((await req(`/api/template?layout=sdlc&path=${encodeURIComponent("../../x/README.md")}`)).status, 404);
  assert.equal((await req("/api/template?doc=..%2Fx")).status, 404);
});

test("documentation trees: live READMEs, why a page is empty, editable templates and new pages", async () => {
  const { kb, req, W } = await setup();
  const { layouts } = await (await req("/api/layouts")).json();
  assert.ok(layouts.some((l) => l.name === "sdlc" && l.dir === "_sdlc"));

  const { files } = await (await req("/api/layouts/sdlc/files")).json();
  const kind = (p) => files.find((f) => f.path === p)?.kind;
  assert.equal(kind("03-Discovery/Personas/README.md"), "generated");
  assert.equal(kind("01-Business/Business-Case/README.md"), "people");
  assert.equal(kind("01-Business/Business-Case/Templates/template.md"), "template");
  assert.equal(kind("01-Business/Business-Case/Samples/sample.md"), "sample");

  // rendered live from the KB, without kbx docs having written kb/_sdlc
  const personas = await (await req(`/api/layouts/sdlc/page?path=${encodeURIComponent("03-Discovery/Personas/README.md")}`)).json();
  assert.equal(personas.editable, false);
  assert.match(personas.markdown, /No personas described yet/);
  assert.ok(personas.needs.some((n) => n.type === "Persona" && /interview/.test(n.how)), "says which pages are missing and how to get them");
  assert.ok(!existsSync(path.join(kb, "_sdlc")), "viewing writes nothing");

  // generated pages cannot be saved
  let r = await req(`/api/layouts/sdlc/page?path=${encodeURIComponent("03-Discovery/Personas/README.md")}`, { method: "PUT", headers: W, body: JSON.stringify({ markdown: "x", rev: personas.rev }) });
  assert.equal(r.status, 422);
  // nor paths outside the tree
  r = await req(`/api/layouts/sdlc/page?path=${encodeURIComponent("../api/API-get-orders.md")}`);
  assert.equal(r.status, 400);

  // templates are people's: saving writes kb/_sdlc/…, a stale revision is refused
  const tplPath = "01-Business/Business-Case/Templates/template.md";
  const tpl = await (await req(`/api/layouts/sdlc/page?path=${encodeURIComponent(tplPath)}`)).json();
  assert.equal(tpl.editable, true);
  r = await req(`/api/layouts/sdlc/page?path=${encodeURIComponent(tplPath)}`, { method: "PUT", headers: W, body: JSON.stringify({ markdown: "# Our business case template\n", rev: tpl.rev }) });
  assert.equal(r.status, 200);
  assert.equal(await readFile(path.join(kb, "_sdlc", tplPath), "utf8"), "# Our business case template\n");
  r = await req(`/api/layouts/sdlc/page?path=${encodeURIComponent(tplPath)}`, { method: "PUT", headers: W, body: JSON.stringify({ markdown: "again", rev: tpl.rev }) });
  assert.equal(r.status, 409);

  // a new page starts from the folder's template and is listed in the folder README
  r = await req("/api/layouts/sdlc/pages", { method: "POST", headers: W, body: JSON.stringify({ folder: "01-Business/Business-Case", title: "Move to the cloud" }) });
  const { path: added } = await r.json();
  assert.equal(added, "01-Business/Business-Case/move-to-the-cloud.md");
  assert.equal(await readFile(path.join(kb, "_sdlc", added), "utf8"), "# Move to the cloud\n");
  const after = await (await req("/api/layouts/sdlc/files")).json();
  assert.equal(after.files.find((f) => f.path === added)?.kind, "page");
  const folder = await (await req(`/api/layouts/sdlc/page?path=${encodeURIComponent("01-Business/Business-Case/README.md")}`)).json();
  assert.match(folder.markdown, /\[Move to the cloud\]\(move-to-the-cloud\.md\)/);

  r = await req("/api/layouts/sdlc/pages", { method: "POST", headers: W, body: JSON.stringify({ folder: "../x", title: "t" }) });
  assert.equal(r.status, 422);
});

test("runtime: test runs with their outcome, sessions and walks; Playwright's report served from its folder only", async () => {
  const report = await mkdtemp(path.join(os.tmpdir(), "kbx-report-"));
  await writeFile(path.join(report, "index.html"), "<html>report</html>");
  const { kb, req } = await setup({ reportDir: report });
  await mkdir(path.join(kb, "functional/flows"), { recursive: true });
  const flow = (id, title, attrs) => `---\nid: ${id}\ntype: UserFlow\ntitle: '${title}'\nstatus: draft\nconfidence: 0.5\norigin: discovery.journeys\nattrs:\n${attrs}\nedges:\n  navigates_to: [PAGE-a, PAGE-b]\n---\n\n# ${title}\n`;
  await writeFile(path.join(kb, "functional/flows/FLOW-test-run-x.md"), flow("FLOW-test-run-x", "Test run: Send › x", "  source: trace\n  file: .kbx/test-results/x/trace.zip\n  outcome: { status: failed, error: 'Error: boom', durationMs: 1200, ranAt: '2026-12-20T10:00:00Z' }\n  steps:\n    - { kind: click, text: click }\n    - { kind: call, text: POST /a (500), status: 500 }"));
  await writeFile(path.join(kb, "functional/flows/FLOW-walk.md"), flow("FLOW-walk", "Walk: Home", "  source: recording\n  mode: auto\n  recordedAt: '2026-12-19T10:00:00Z'\n  steps: []"));
  const r = await (await req("/api/runtime")).json();
  assert.equal(r.report, true);
  assert.deepEqual(r.runs.map((x) => [x.id, x.kind, x.outcome, x.steps, x.calls, x.failedCalls, x.pages]), [
    ["FLOW-test-run-x", "test", "failed", 1, 1, 1, 2],
    ["FLOW-walk", "autopilot", undefined, 0, 0, 0, 2],
  ]);
  assert.equal(await (await req("/report/index.html")).text(), "<html>report</html>");
  assert.equal((await req("/report/..%5ckb.yaml")).status, 404, "nothing outside the report folder");
  assert.doesNotMatch(await (await req("/report/../kb.yaml")).text(), /product: demo/);
});

test("lenses: capabilities → features with the runs that show them; services and modules with what they hold", async () => {
  const { kb, req } = await setup();
  const page = (dir, id, type, title, fm = "", status = "draft") =>
    mkdir(path.join(kb, dir), { recursive: true }).then(() => writeFile(path.join(kb, dir, `${id}.md`), `---\nid: ${id}\ntype: ${type}\ntitle: '${title}'\nstatus: ${status}\nconfidence: 0.5\norigin: discovery.static\n${fm}---\n\n# ${title}\n`));
  await page("business", "PRD-shop", "Product", "Shop");
  await page("business", "CAP-ordering", "Capability", "Ordering", "edges:\n  part_of: [PRD-shop]\n");
  await page("business", "MOD-orders", "Module", "Orders", "edges:\n  part_of: [PRD-shop]\n");
  await page("business", "MOD-cart", "Module", "Cart", "edges:\n  part_of: [MOD-orders]\n");
  await page("arch", "SVC-web", "Service", "web", "attrs:\n  repoPath: apps/web\nedges:\n  depends_on: [SVC-db]\n");
  await page("arch", "SVC-db", "Service", "db");
  await page("functional", "FEAT-place", "Feature", "Place an order", "attrs:\n  kind: workflow\nedges:\n  part_of: [MOD-orders]\n  realizes: [CAP-ordering]\n", "proposed");
  await page("functional", "FEAT-list", "Feature", "List orders", "edges:\n  part_of: [MOD-orders]\n", "proposed");
  await page("functional", "FEAT-old", "Feature", "Old idea", "edges:\n  realizes: [CAP-ordering]\n", "stale");
  await page("api2", "API-post-orders", "Endpoint", "POST /orders", "edges:\n  part_of: [MOD-orders]\n  implements: [FEAT-place]\n");
  await page("ux", "PAGE-orders", "Page", "Orders page", "edges:\n  part_of: [MOD-orders]\n  implements: [FEAT-list]\n");
  await page("quality", "TC-place-ok", "TestCase", "Place › ok", "edges:\n  verifies: [FEAT-place]\n");
  await page("flows", "FLOW-test-run-place-ok", "UserFlow", "Test run: Place › ok", "attrs:\n  source: trace\n  outcome: { status: passed }\nedges:\n  navigates_to: [PAGE-orders]\n");
  await page("flows", "FLOW-walk", "UserFlow", "Walk", "attrs:\n  source: recording\n  mode: auto\nedges:\n  navigates_to: [PAGE-orders]\n");

  const b = await (await req("/api/lens/business")).json();
  assert.deepEqual(b.capabilities.map((c) => [c.title, c.features.map((f) => [f.title, f.coverage, f.tests, f.module?.id, f.flows.map((x) => x.id)])]), [
    ["Ordering", [["Place an order", "test-passed", { passed: 1, failed: 0 }, "MOD-orders", ["FLOW-test-run-place-ok"]]]],
  ]);
  // opening a screen is not enough to show a feature: every flow passes the list
  assert.deepEqual(b.unassigned.map((f) => [f.title, f.coverage]), [["List orders", "none"]]);
  assert.equal(b.stale, 1);

  const t = await (await req("/api/lens/technical")).json();
  assert.deepEqual(t.services.map((s) => [s.title, s.path, s.dependsOn.map((d) => d.id)]), [["db", undefined, []], ["web", "apps/web", ["SVC-db"]]]);
  assert.deepEqual(t.modules.map((m) => [m.title, m.areas.map((a) => a.title), m.pages.length, m.endpoints.length, m.features.map((f) => f.id)]), [
    ["Orders", ["Cart"], 1, 1, ["FEAT-list", "FEAT-place"]],
  ]);
  assert.equal((await req("/api/lens/other")).status, 404);
});

test("workflow report: masked from the KB; real values, API data and screenshots from this machine's recording, never in a shared studio", async () => {
  const rec = await mkdtemp(path.join(os.tmpdir(), "kbx-rec-"));
  const dir = path.join(rec, "2027-01-15-invite");
  await mkdir(path.join(dir, "raw"), { recursive: true });
  await mkdir(path.join(dir, "shots"));
  await writeFile(path.join(dir, "shots/001.jpg"), "jpeg");
  const at = "2027-01-15T10:00:00.000Z";
  const rows = [{ what: "rows", name: "People", from: 1, to: 2 }];
  await writeFile(
    path.join(dir, "invite.kbx-session.json"),
    JSON.stringify({
      kbxSession: 1,
      startedAt: at,
      steps: [
        { n: 1, kind: "open", shot: "shots/001.jpg" },
        { n: 2, kind: "fill", value: "b***@acme.com", target: { control: "email", label: "Email" } },
        { n: 3, kind: "fill" },
        { n: 4, kind: "submit", ui: rows, shot: "../../secret.jpg" },
      ],
    }),
  );
  await writeFile(
    path.join(dir, "raw/details.json"),
    JSON.stringify({
      kbxDetails: 1,
      steps: [{ n: 1, heading: "People" }, { n: 2, label: "Email", value: "bob@acme.com" }, { n: 3, label: "Password" }, { n: 4, label: "Invite", shows: ["Invited bob@acme.com"], ui: rows }],
      calls: [{ step: 4, method: "POST", url: "/api/teams/7/invites", request: { email: "bob@acme.com" }, response: { id: 7 } }],
    }),
  );
  const steps = [
    { n: 1, kind: "open", text: "open /people", unmatched: true, screen: "People", t: 0 },
    { n: 2, kind: "fill", text: "fill “Email”", value: "b***@acme.com", t: 1000 },
    { n: 3, kind: "fill", text: "fill “Password”", t: 2000 },
    { n: 4, kind: "submit", text: "submit “Invite”", mark: "Send the invite", shows: ["Invited b***@acme.com"], ui: rows, t: 3000 },
    { n: 5, kind: "call", text: "POST /api/teams/:param/invites (201)", endpoint: "API-get-orders", status: 201, ms: 40, causedBy: 4, sends: ["email: string"], returns: ["id: number"] },
    { n: 6, kind: "call", text: "GET /api/users/me (200)", status: 200, causedBy: 4 },
  ];
  const first = { source: "recording", file: ".kbx/recordings/2027-01-15-invite/invite.kbx-session.json", recordedAt: at, durationMs: 4000, role: "admin", steps };
  const open = async (opts, attrs = first) => {
    const s = await setup(opts);
    await mkdir(path.join(s.kb, "functional/flows"), { recursive: true });
    await writeFile(path.join(s.kb, "functional/flows/FLOW-invite.md"), `---\nid: FLOW-invite\ntype: UserFlow\ntitle: Invite\nstatus: draft\nconfidence: 0.5\norigin: discovery.journeys\nattrs: ${JSON.stringify(attrs)}\n---\n\n# Invite\n`);
    return s.req;
  };
  const req = await open({ recordingsDir: rec });
  const real = await (await req("/api/report/FLOW-invite?values=real")).json();
  assert.deepEqual([real.values, real.realAvailable, real.start, real.end], ["real", true, "People", "People, last message “Invited bob@acme.com”"]);
  assert.deepEqual(real.parts.map((p) => [p.title, p.by, p.steps.map((s) => s.action)]), [
    ["People", "auto", ["Starts on People", "Enters “bob@acme.com” in “Email”", "Fills in “Password”"]],
    ["Send the invite", "mark", ["Submits with “Invite”"]],
  ]);
  const submit = real.parts[1].steps[0];
  assert.deepEqual(submit.effects, ["“People” goes from 1 to 2 rows"]);
  assert.deepEqual(submit.calls[0].request, { email: "bob@acme.com" });
  assert.deepEqual([submit.calls[0].way, submit.calls[0].about, submit.calls[0].endpoint.summary], ["send", "team invites", "Lists orders."]);
  assert.deepEqual(real.entered.map((e) => [e.field, e.value]), [["Email", "bob@acme.com"], ["Password", "(not kept)"]]);
  assert.equal(real.parts[0].steps[1].target.control, "email");
  assert.equal(effectOf({ what: "filled", name: "signers.0.email", value: "x" }), "The app fills “signers 1 email” with “x”", "a field known by its code name");
  assert.equal(effectOf({ what: "enabled", name: "Sign-up now" }), "“Sign-up now” becomes available");
  assert.equal(await (await req(real.parts[0].steps[0].shot)).text(), "jpeg");
  assert.equal(submit.shot, undefined, "a path out of the recording is not a screenshot");
  assert.equal((await req("/api/report/FLOW-invite/shot/4")).status, 404);

  assert.deepEqual(real.data, [{ way: "send", about: "team invites", times: 1, failed: 0 }], "who is signed in is routine, not the workflow's data");

  const masked = await (await req("/api/report/FLOW-invite")).text();
  assert.doesNotMatch(masked, /bob@|"shot"|"request"|"url"/);
  assert.match(masked, /b\*\*\*@acme\.com/);
  assert.equal((await req("/api/report/API-get-orders")).status, 404);

  // merged walks: each step's values and screenshot come from the recording it is from
  const dir2 = path.join(rec, "2027-01-16-invite");
  await mkdir(path.join(dir2, "raw"), { recursive: true });
  await mkdir(path.join(dir2, "shots"));
  await writeFile(path.join(dir2, "shots/001.jpg"), "second");
  await writeFile(path.join(dir2, "invite.kbx-session.json"), JSON.stringify({ kbxSession: 1, startedAt: "2027-01-16T10:00:00.000Z", steps: [{ n: 1, kind: "open", shot: "shots/001.jpg" }] }));
  await writeFile(path.join(dir2, "raw/details.json"), JSON.stringify({ kbxDetails: 1, steps: [{ n: 1, heading: "Teams" }], calls: [] }));
  const parts = [{ file: first.file, recordedAt: at }, { file: first.file.replace("01-15", "01-16"), recordedAt: "2027-01-16T10:00:00.000Z" }];
  const mergedSteps = [
    { n: 1, kind: "open", text: "open /teams", screen: "Teams", t: 0, from: { part: 1, n: 1 } },
    { n: 2, kind: "fill", text: "fill “Email”", value: "b***@acme.com", t: 1000, from: { part: 0, n: 2 } },
  ];
  const walks = await open({ recordingsDir: rec }, { ...first, parts, steps: mergedSteps });
  const m = await (await walks("/api/report/FLOW-invite?values=real")).json();
  assert.deepEqual(m.entered.map((e) => [e.field, e.value]), [["Email", "bob@acme.com"]]);
  assert.equal(await (await walks("/api/report/FLOW-invite/shot/1")).text(), "second");
  const lost = await open({ recordingsDir: rec }, { ...first, parts: [parts[0], { ...parts[1], recordedAt: at }], steps: mergedSteps });
  assert.equal((await (await lost("/api/report/FLOW-invite?values=real")).json()).realAvailable, false, "one of the recordings is not the one merged");

  // shared with others: the machine's own files are out of reach, whatever is asked
  const shared = await open({ recordingsDir: rec, host: "0.0.0.0" });
  const s = await (await shared("/api/report/FLOW-invite?values=real")).json();
  assert.deepEqual([s.values, s.realAvailable], ["masked", false]);
  assert.doesNotMatch(JSON.stringify(s), /bob@/);
  assert.equal((await shared("/api/report/FLOW-invite/shot/1")).status, 404);
});

test("reports: findings with decisions; the full security report only in local mode, counts when shared", async () => {
  const sec = await mkdtemp(path.join(os.tmpdir(), "kbx-studio-sec-"));
  await writeFile(path.join(sec, "security.json"), JSON.stringify({ generatedAt: "2026-12-22T00:00:00Z", findings: [{ id: "SEC-0000beef", level: "high", measured: "high", title: "AWS access key in src/a.ts:3", where: ["src/a.ts:3"], status: "open", seen: true }] }));
  const setupReports = async (opts) => {
    const s = await setup({ securityDir: sec, ...opts });
    await mkdir(path.join(s.kb, "_reports"), { recursive: true });
    await writeFile(path.join(s.kb, "_reports", "sla.json"), JSON.stringify({ generatedAt: "2026-12-22T00:00:00Z", findings: [{ id: "SLA-0000aaaa", level: "high", measured: "high", title: "GET /api/orders takes 4 s", status: "open", seen: true }, { id: "SLA-0000bbbb", level: "low", measured: "low", title: "old", status: "fixed", seen: true }] }));
    await writeFile(path.join(s.kb, "_reports", "security-summary.json"), JSON.stringify({ generatedAt: "2026-12-22T00:00:00Z", counts: { critical: 0, high: 1, medium: 0, low: 0 } }));
    return s;
  };
  const { kb, req, W } = await setupReports();
  const all = (await (await req("/api/reports")).json()).reports;
  assert.deepEqual(all.map((r) => [r.name, r.exists, r.source]), [["sla", true, "kb"], ["debt", false, "kb"], ["security", true, "local"]]);
  assert.deepEqual(all[0].counts, { critical: 0, high: 1, medium: 0, low: 0 }, "fixed findings are not counted");
  assert.equal((await req("/api/reports/nope")).status, 404);

  const local = await (await req("/api/reports/security")).json();
  assert.equal(local.findings[0].title, "AWS access key in src/a.ts:3");

  // a decision: kept by id in kb/_reports/decisions.json, shown at once
  const r = await req("/api/reports/sla/decisions", { method: "POST", headers: W, body: JSON.stringify({ ids: ["SLA-0000aaaa"], status: "accepted", level: "medium", note: "cache planned" }) });
  assert.equal(r.status, 200);
  const after = await r.json();
  assert.deepEqual([after.findings[0].status, after.findings[0].level, after.findings[0].note], ["accepted", "medium", "cache planned"]);
  const saved = JSON.parse(await readFile(path.join(kb, "_reports", "decisions.json"), "utf8"));
  assert.deepEqual([saved.sla["SLA-0000aaaa"].status, saved.sla["SLA-0000aaaa"].level], ["accepted", "medium"]);
  const back = await (await req("/api/reports/sla/decisions", { method: "POST", headers: W, body: JSON.stringify({ ids: ["SLA-0000aaaa"], level: null }) })).json();
  assert.equal(back.findings[0].level, "high", "the measured level comes back");
  assert.equal((await req("/api/reports/sla/decisions", { method: "POST", headers: W, body: JSON.stringify({ ids: ["SLA-0000aaaa"], status: "done" }) })).status, 400);
  assert.equal((await req("/api/reports/sla/decisions", { method: "POST", headers: W, body: JSON.stringify({ ids: ["../x"], status: "open" }) })).status, 400);

  // a shared studio never serves where the signs of risk are
  const team = await setupReports({ host: "0.0.0.0", token: "s3cret" });
  const shared = await (await team.req("/api/reports/security", { headers: { authorization: "Bearer s3cret" } })).json();
  assert.equal(shared.source, "summary");
  assert.deepEqual(shared.findings, []);
  assert.equal(shared.counts.high, 1);
  assert.match(shared.note, /stays on the machine that ran kbx security/);
});

test("graph: features and capabilities carry what shows them working", async () => {
  const { kb, req } = await setup();
  await mkdir(path.join(kb, "business/capabilities"), { recursive: true });
  await mkdir(path.join(kb, "functional/features"), { recursive: true });
  const page = (id, type, extra = "") => `---\nid: ${id}\ntype: ${type}\ntitle: ${id}\nstatus: approved\n${extra}---\n\n# ${id}\n`;
  await writeFile(path.join(kb, "business/capabilities/CAP-orders.md"), page("CAP-orders", "Capability"));
  await writeFile(path.join(kb, "functional/features/FEAT-list.md"), page("FEAT-list", "Feature", "edges:\n  realizes:\n    - CAP-orders\n"));
  const g = await (await req("/api/graph")).json();
  const by = new Map(g.nodes.map((n) => [n.id, n]));
  assert.equal(by.get("FEAT-list").coverage, "none");
  assert.equal(by.get("CAP-orders").coverage, "none");
  assert.equal(by.get("API-get-orders").coverage, undefined);
});

test("downloads: documents, a workflow report's business view (masked) and the speed and debt reports; never security, never real values", async () => {
  const asked = [];
  const exporter = async (doc, format) => {
    asked.push({ doc, format });
    return new TextEncoder().encode(`${format}:${doc.title}`);
  };
  // without the writer: no buttons, no route
  const bare = await setup();
  assert.equal((await (await bare.req("/api/meta")).json()).exports, false);
  assert.equal((await bare.req("/api/export/doc?name=index&format=pdf")).status, 404);

  const rec = await mkdtemp(path.join(os.tmpdir(), "kbx-rec-"));
  const dir = path.join(rec, "2027-01-15-invite");
  await mkdir(path.join(dir, "raw"), { recursive: true });
  await writeFile(path.join(dir, "invite.kbx-session.json"), JSON.stringify({ kbxSession: 1, startedAt: "2027-01-15T10:00:00.000Z", steps: [{ n: 1, kind: "fill", value: "b***@acme.com", target: { control: "email", label: "Email" } }] }));
  await writeFile(path.join(dir, "raw/details.json"), JSON.stringify({ kbxDetails: 1, steps: [{ n: 1, label: "Email", value: "bob@acme.com" }], calls: [] }));
  const { kb, req } = await setup({ exporter, recordingsDir: rec });
  await mkdir(path.join(kb, "functional/flows"), { recursive: true });
  const steps = [{ n: 1, kind: "fill", text: "fill “Email”", value: "b***@acme.com", t: 0 }];
  const attrs = { source: "recording", file: ".kbx/recordings/2027-01-15-invite/invite.kbx-session.json", recordedAt: "2027-01-15T10:00:00.000Z", steps };
  await writeFile(path.join(kb, "functional/flows/FLOW-invite.md"), `---\nid: FLOW-invite\ntype: UserFlow\ntitle: Invite\nstatus: draft\nconfidence: 0.5\norigin: discovery.journeys\nattrs: ${JSON.stringify(attrs)}\n---\n\n# Invite\n`);
  assert.equal((await (await req("/api/meta")).json()).exports, true);

  // a document, as the studio shows it
  const pdf = await req("/api/export/doc?name=index&format=pdf");
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /^attachment; filename="[\w.-]+-\d{4}-\d{2}-\d{2}\.pdf"$/);
  assert.equal(asked[0].format, "pdf");
  assert.equal(asked[0].doc.sources[0].rel, "index.md");
  assert.match(asked[0].doc.subtitle, /From the knowledge base of demo/);
  const word = await req("/api/export/doc?name=index&format=docx");
  assert.equal(word.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal((await req("/api/export/doc?name=nope&format=pdf")).status, 404);
  assert.equal((await req("/api/export/doc?name=index&format=html")).status, 400);

  // a workflow report: the masked values, even here where the real ones are on disk
  const r = await req("/api/export/report?name=FLOW-invite&format=pdf");
  assert.equal(r.status, 200);
  const md = asked.at(-1).doc.sources[0].md;
  assert.match(md, /b\*\*\*@acme\.com|b\\\*\\\*\\\*@acme\.com/);
  assert.doesNotMatch(md, /bob@acme\.com/);
  assert.match(asked.at(-1).doc.subtitle, /^Workflow report of demo/);

  // speed and debt: their Markdown from kb/_reports; security: never
  assert.equal((await req("/api/export/sla?format=pdf")).status, 404);
  await mkdir(path.join(kb, "_reports"), { recursive: true });
  await writeFile(path.join(kb, "_reports/sla.md"), "# Speed\n\nAll fast.\n");
  assert.equal((await req("/api/export/sla?format=docx")).status, 200);
  assert.equal(asked.at(-1).doc.title, "Speed report");
  assert.equal((await req("/api/export/security?format=pdf")).status, 403);
  assert.equal((await req("/api/export/nodes?format=pdf")).status, 404);

  // a writer that fails says why
  const broken = await setup({ exporter: async () => { throw new Error("no browser"); } });
  const b = await broken.req("/api/export/doc?name=index&format=pdf");
  assert.equal(b.status, 500);
  assert.match((await b.json()).error, /no browser/);
});

test("process: a feature's business process, and people's edits kept in kb/_process", async () => {
  const { kb, req, W } = await setup({ user: "Business analyst" });
  const page = (id, type, title, extra) => `---\nid: ${id}\ntype: ${type}\ntitle: ${title}\nstatus: draft\nconfidence: 0.5\norigin: discovery.static\n${extra}---\n\n# ${title}\n`;
  for (const d of ["functional/features", "ux/pages", "_parts/interactions", "api", "data/entities"]) await mkdir(path.join(kb, d), { recursive: true });
  await writeFile(path.join(kb, "functional/features/FEAT-cancel.md"), page("FEAT-cancel", "Feature", "Cancel an order", ""));
  await writeFile(path.join(kb, "ux/pages/PAGE-detail.md"), page("PAGE-detail", "Page", "Order details", "edges:\n  implements: [FEAT-cancel]\n"));
  await writeFile(path.join(kb, "_parts/interactions/ACT-cancel.md"), page("ACT-cancel", "Interaction", "Cancel", "edges:\n  part_of: [PAGE-detail]\n  calls: [API-cancel]\nattrs:\n  element: { label: Cancel order }\n  event: click\n"));
  await writeFile(path.join(kb, "api/API-cancel.md"), page("API-cancel", "Endpoint", "POST /api/orders/:id/cancel", "edges:\n  writes: [ENT-order]\nattrs:\n  method: POST\n  path: /api/orders/:id/cancel\n"));
  await writeFile(path.join(kb, "data/entities/ENT-order.md"), page("ENT-order", "Entity", "Order", ""));
  const p = await (await req("/api/process/FEAT-cancel")).json();
  assert.equal(p.model.title, "Cancel an order");
  assert.ok(p.model.boxes.some((b) => b.id === "P_ACT_cancel" && b.label === "Cancel order"));
  assert.match(p.mermaid, /^flowchart LR/);
  assert.equal((await req("/api/process/nope")).status, 400);
  assert.equal((await req("/api/process/FEAT-none")).status, 404);

  const post = (body) => req("/api/process/FEAT-cancel", { method: "POST", headers: W, body: JSON.stringify(body) });
  let r = await (await post({ op: "rename", box: "P_ACT_cancel", label: "Asks to cancel the order" })).json();
  assert.equal(r.model.boxes.find((b) => b.id === "P_ACT_cancel").label, "Asks to cancel the order");
  r = await (await post({ op: "confirm", box: "E_ACT_cancel_API_cancel" })).json();
  assert.deepEqual(r.edits.confirmed.E_ACT_cancel_API_cancel.by, "Business analyst");
  assert.equal(r.model.boxes.find((b) => b.id === "E_ACT_cancel_API_cancel").state, "confirmed");
  r = await (await post({ op: "add", box: "E_ACT_cancel_API_cancel", label: "Emails the customer" })).json();
  assert.ok(r.model.boxes.some((b) => b.id === "U_emails_the_customer" && b.state === "edited"));
  r = await (await post({ op: "hide", box: "O_E_ACT_cancel_API_cancel_ENT_order" })).json();
  assert.ok(!r.model.boxes.some((b) => b.id === "O_E_ACT_cancel_API_cancel_ENT_order"));
  const saved = JSON.parse(await readFile(path.join(kb, "_process/FEAT-cancel.json"), "utf8"));
  assert.deepEqual(Object.keys(saved).sort(), ["add", "confirmed", "hide", "rename"]);
  assert.equal((await post({ op: "drop", box: "x" })).status, 400);
  assert.equal((await post({ op: "rename", box: "../../x" })).status, 400);
  assert.equal((await req("/api/process/FEAT-cancel", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 403, "the x-kbx header is required");
});

test("screen: a screen's parts, actions and ways in", async () => {
  const { kb, req } = await setup();
  const page = (id, type, title, extra) => `---\nid: ${id}\ntype: ${type}\ntitle: ${title}\nstatus: draft\nconfidence: 0.5\norigin: discovery.static\n${extra}---\n\n# ${title}\n`;
  for (const d of ["ux/pages", "ux/components", "_parts/interactions"]) await mkdir(path.join(kb, d), { recursive: true });
  await writeFile(path.join(kb, "ux/pages/PAGE-orders.md"), page("PAGE-orders", "Page", "Orders", "attrs:\n  route: /orders\nedges:\n  renders: [CMP-orders-page]\n"));
  await writeFile(path.join(kb, "ux/components/CMP-orders-page.md"), page("CMP-orders-page", "Component", "OrdersPage", "attrs:\n  uses: [DataGrid]\n"));
  await writeFile(path.join(kb, "_parts/interactions/ACT-export.md"), page("ACT-export", "Interaction", "Export CSV (click)", "attrs:\n  element: { tag: button, label: Export CSV }\n  event: click\n  condition: user.isManager\nedges:\n  part_of: [CMP-orders-page]\n"));
  await mkdir(path.join(kb, "business/capabilities"), { recursive: true });
  await writeFile(path.join(kb, "business/capabilities/CAP-sales.md"), page("CAP-sales", "Capability", "Sales", ""));
  const m = await (await req("/api/screen/PAGE-orders")).json();
  assert.equal(m.route, "/orders");
  assert.equal(m.regions[0].name, "Orders");
  assert.deepEqual(m.regions[0].patterns.map((p) => p.key), ["table"]);
  assert.deepEqual(m.regions[0].actions.map((a) => [a.label, a.kind, a.condition]), [["Export CSV", "download", "user.isManager"]]);
  assert.equal((await req("/api/screen/CMP-orders-page")).status, 400);
  assert.equal((await req("/api/screen/PAGE-none")).status, 404);

  // people rename a part, set its owner and confirm it; kept in kb/_screens/<screen>.json
  const post = (body) => req("/api/screen/PAGE-orders", { method: "POST", headers: { "content-type": "application/json", "x-kbx": "1" }, body: JSON.stringify(body) });
  const part = m.regions[0].id;
  const first = await post({ op: "rename", part, name: "  Your   orders " });
  let r = await first.json();
  assert.equal(first.status, 200, JSON.stringify(r));
  assert.deepEqual([r.regions[0].name, r.regions[0].named], ["Your orders", "person"]);
  const ow = await post({ op: "owner", part, owner: "CAP-sales" });
  r = await ow.json();
  assert.equal(ow.status, 200, JSON.stringify(r));
  assert.deepEqual(r.regions[0].owner, { kind: "capability", ids: ["CAP-sales"], titles: ["Sales"], source: "person" });
  r = await (await post({ op: "confirm", part })).json();
  assert.ok(r.regions[0].confirmed.at);
  r = await (await post({ op: "rename", part: "screen", name: "Orders list" })).json();
  assert.equal(r.name, "Orders list");
  const saved = JSON.parse(await readFile(path.join(kb, "_screens/PAGE-orders.json"), "utf8"));
  assert.deepEqual(Object.keys(saved).sort(), ["confirmed", "owner", "rename"]);
  assert.equal((await post({ op: "owner", part, owner: "PAGE-orders" })).status, 400, "an owner is a capability or feature");
  assert.equal((await post({ op: "rename", part: "../x", name: "x" })).status, 400);
  assert.equal((await post({ op: "drop", part })).status, 400);
});

test("decisions: the findings register, a decision kept, the impact of a change", async () => {
  const { kb, req } = await setup();
  const page = (id, type, title, extra) => `---\nid: ${id}\ntype: ${type}\ntitle: ${title}\nstatus: draft\nconfidence: 0.5\norigin: discovery.static\n${extra}---\n\n# ${title}\n`;
  for (const d of ["ux/pages", "ux/components", "_parts/interactions", "api"]) await mkdir(path.join(kb, d), { recursive: true });
  await writeFile(path.join(kb, "ux/pages/PAGE-order.md"), page("PAGE-order", "Page", "Order", "attrs:\n  route: /orders/:id\nedges:\n  renders: [CMP-order]\n"));
  await writeFile(path.join(kb, "ux/components/CMP-order.md"), page("CMP-order", "Component", "OrderPage", ""));
  await writeFile(path.join(kb, "api/API-cancel.md"), page("API-cancel", "Endpoint", "DELETE /api/orders/{id}", "attrs:\n  method: DELETE\n  rawPath: /api/orders/:id\n  dataAccess:\n    - { entity: Order, op: write, call: Order.findByIdAndDelete }\n"));
  await writeFile(path.join(kb, "_parts/interactions/ACT-cancel.md"), page("ACT-cancel", "Interaction", "Cancel order (click)", "attrs:\n  element: { tag: button, label: Cancel order }\n  event: click\nedges:\n  part_of: [CMP-order]\n  calls: [API-cancel]\n"));
  const d = await (await req("/api/findings")).json();
  assert.deepEqual(d.findings.map((f) => f.id).sort(), ["FND-cancel-order-no-access-check", "FND-cancel-order-removes-order"]);
  assert.ok(d.queue.some((q) => q.id === "FND-cancel-order-removes-order"));
  const post = (id, body) => req(`/api/findings/${id}`, { method: "POST", headers: { "content-type": "application/json", "x-kbx": "1" }, body: JSON.stringify(body) });
  const ok = await post("FND-cancel-order-removes-order", { status: "accepted", note: "for now" });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).finding.status, "accepted");
  assert.ok(!(await (await req("/api/findings")).json()).queue.some((q) => q.id === "FND-cancel-order-removes-order"));
  assert.equal(JSON.parse(await readFile(path.join(kb, "_findings/decisions.json"), "utf8"))["FND-cancel-order-removes-order"].note, "for now");
  assert.equal((await post("FND-cancel-order-removes-order", { status: "done" })).status, 400);
  assert.equal((await post("../x", { status: "fixed" })).status, 404);
  assert.equal((await post("FND-x", { status: "fixed" })).status, 400);
  const im = await (await req(`/api/impact?q=${encodeURIComponent("DELETE /api/orders/:id")}`)).json();
  assert.deepEqual(im.impact.screens.map((s) => s.id), ["PAGE-order"]);
  assert.match(im.business, /\*\*Actions:\*\* “Cancel order”\./);
  assert.match(im.pr, /FND-cancel-order-removes-order/);
  assert.equal((await req("/api/impact?q=")).status, 400);
});

test("sign-offs: one layer signed, kept with its facts, shown again in the impact of a change", async () => {
  const { kb, req } = await setup();
  const page = (id, type, title, extra) => `---\nid: ${id}\ntype: ${type}\ntitle: ${title}\nstatus: draft\nconfidence: 0.5\norigin: discovery.static\n${extra}---\n\n# ${title}\n`;
  for (const d of ["ux/pages", "ux/components", "_parts/interactions", "api"]) await mkdir(path.join(kb, d), { recursive: true });
  await writeFile(path.join(kb, "ux/pages/PAGE-order.md"), page("PAGE-order", "Page", "Order", "attrs:\n  route: /orders/:id\nedges:\n  renders: [CMP-order]\n"));
  await writeFile(path.join(kb, "ux/components/CMP-order.md"), page("CMP-order", "Component", "OrderPage", ""));
  await writeFile(path.join(kb, "api/API-cancel.md"), page("API-cancel", "Endpoint", "DELETE /api/orders/{id}", "attrs:\n  method: DELETE\n  rawPath: /api/orders/:id\n"));
  await writeFile(path.join(kb, "_parts/interactions/ACT-cancel.md"), page("ACT-cancel", "Interaction", "Cancel order (click)", "attrs:\n  element: { tag: button, label: Cancel order }\n  event: click\nedges:\n  part_of: [CMP-order]\n  calls: [API-cancel]\n"));
  const W = { "content-type": "application/json", "x-kbx": "1" };
  const list = await (await req("/api/signoffs")).json();
  assert.deepEqual(list.signoffs, []);
  assert.ok(list.signable.some((x) => x.id === "PAGE-order"));
  const r = await req("/api/signoff", { method: "POST", headers: W, body: JSON.stringify({ id: "PAGE-order", layer: "business", note: "checked" }) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).row.state, "signed");
  const saved = JSON.parse(await readFile(path.join(kb, "_signoffs/signoffs.json"), "utf8"));
  assert.ok(saved["PAGE-order"].business.facts.some((f) => f.startsWith("action Cancel order")));
  assert.equal((await req("/api/signoff", { method: "POST", headers: W, body: JSON.stringify({ id: "PAGE-order", layer: "ux" }) })).status, 400);
  assert.equal((await req("/api/signoff", { method: "POST", headers: W, body: JSON.stringify({ id: "../x", layer: "code" }) })).status, 400);
  const im = await (await req(`/api/impact?q=${encodeURIComponent("DELETE /api/orders/:id")}`)).json();
  assert.match(im.pr, /To check again: PAGE-order \(business\)/);
  const back = await req("/api/signoff", { method: "POST", headers: W, body: JSON.stringify({ id: "PAGE-order", layer: "business", remove: true }) });
  assert.equal((await back.json()).removed, true);
  assert.deepEqual((await (await req("/api/signoffs")).json()).signoffs, []);
});
