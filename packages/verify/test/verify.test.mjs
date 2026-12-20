// The discriminator: evidence checks, corroboration, probes, critique, status/confidence rules.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile, setAutoBlock } from "@kbx/spec";
import { criticFacts, parseVerdict, threadChecks, verifyKb } from "../dist/index.js";

const CODE = `import express from "express";
const router = express.Router();
router.get("/", (req, res) => res.json([]));
router.delete("/:id", requireRole("admin"), handler);
export default router;
`;

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-verify-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src/orders.ts"), CODE);
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", [
    { id: "API-get-orders", type: "Endpoint", title: "GET /orders", attrs: { method: "GET", path: "/orders" }, evidence: { code: ["src/orders.ts#L3-L3"] } },
    { id: "API-delete-orders-by-id", type: "Endpoint", title: "DELETE /orders/:param", attrs: { method: "DELETE", path: "/orders/:param" }, evidence: { code: ["src/orders.ts#L4-L4"] } },
    { id: "API-get-gone", type: "Endpoint", title: "GET /gone", attrs: { method: "GET", path: "/gone" }, evidence: { code: ["src/removed.ts#L1-L2"] } },
    { id: "API-get-short", type: "Endpoint", title: "GET /short", attrs: { method: "GET", path: "/short" }, evidence: { code: ["src/orders.ts#L90-L95"] } },
  ]);
  await reconcile(store, "discovery.runtime", [
    { id: "API-get-orders", type: "Endpoint", title: "GET /orders", evidence: { runtime: ["called from /orders"] } },
    { id: "API-get-reports", type: "Endpoint", title: "GET /reports", attrs: { method: "GET", path: "/reports" }, evidence: { runtime: ["called from /reports"] } },
  ]);
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

const get = async (store, id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id);

test("evidence and corroboration set confidence and route problems to review", async () => {
  const { root, store, done } = await setup();
  try {
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), today: "2026-01-01" });
    const res = Object.fromEntries(r.results.map((x) => [x.id, x]));

    assert.equal(res["API-get-orders"].confidence.after, 0.8, "code + runtime");
    assert.equal(res["API-get-orders"].status.after, "draft", "all good: stays draft, only humans verify");
    assert.equal(res["API-delete-orders-by-id"].confidence.after, 0.55, "code only");
    assert.ok(res["API-delete-orders-by-id"].checks.some((c) => c.check === "corroboration" && c.outcome === "info"));

    assert.equal(res["API-get-gone"].status.after, "needs-review");
    assert.equal(res["API-get-gone"].confidence.after, 0.3);
    assert.match(res["API-get-gone"].checks.find((c) => c.outcome === "fail").message, /no longer exists/);
    assert.match(res["API-get-short"].checks.find((c) => c.outcome === "fail").message, /past the end of the file/);
    assert.equal(res["API-get-reports"].status.after, "needs-review", "runtime-only: confirm with a human");
    assert.deepEqual(r.flagged.sort(), ["API-get-gone", "API-get-reports", "API-get-short"]);

    const page = await get(store, "API-get-gone");
    assert.match(getAutoBlock(page.body, "verification"), /\*\*code\*\* \(failed\): `src\/removed\.ts` no longer exists/);

    const again = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), today: "2026-01-02" });
    assert.equal(again.written, 0, "second run changes nothing");
  } finally {
    await done();
  }
});

test("verified pages: kept on warnings, back to review on failures; human pages keep their confidence", async () => {
  const { root, store, done } = await setup();
  try {
    for (const id of ["API-get-reports", "API-get-gone"]) {
      const n = await get(store, id);
      await store.write({ ...n, fm: { ...n.fm, status: "verified", confidence: 1 } });
    }
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx") });
    const res = Object.fromEntries(r.results.map((x) => [x.id, x]));
    assert.equal(res["API-get-reports"].status.after, "verified");
    assert.equal(res["API-get-reports"].confidence.after, 1);
    assert.equal(res["API-get-gone"].status.after, "needs-review");
  } finally {
    await done();
  }
});

test("probes: GET only, 404 fails, 401 counts as existing", async () => {
  const { root, store, done } = await setup();
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.writeHead(req.url === "/orders" ? 401 : 404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), probe: { baseUrl: `http://127.0.0.1:${server.address().port}` } });
    const res = Object.fromEntries(r.results.map((x) => [x.id, x]));
    assert.match(res["API-get-orders"].checks.find((c) => c.check === "probe").message, /401 \(exists, needs authorisation\)/);
    assert.equal(res["API-get-orders"].confidence.after, 0.9);
    assert.equal(res["API-get-reports"].checks.find((c) => c.check === "probe").outcome, "fail");
    assert.ok(seen.every((s) => s.startsWith("GET ")), seen.join());
    assert.ok(!seen.some((s) => s.includes(":param")), "parameterised endpoints are not probed");
  } finally {
    server.close();
    await done();
  }
});

test("critique: a second model rejecting a machine summary sends it to review (cached)", async () => {
  const { root, store, done } = await setup();
  try {
    const n = await get(store, "API-delete-orders-by-id");
    await store.write({ ...n, body: setAutoBlock(n.body, "summary", "Deletes an order. Any logged-in user can do this.") });
    const prompts = [];
    const critic = {
      name: "critic",
      isLocal: true,
      ping: async () => true,
      complete: async (req) => (prompts.push(req.prompt), '{"verdict":"unsupported","problems":["The code requires the admin role."]}'),
    };
    const llm = { for: (t) => (t === "critique" ? critic : undefined) };
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), critique: true, llm });
    const res = r.results.find((x) => x.id === "API-delete-orders-by-id");
    assert.equal(res.status.after, "needs-review");
    assert.match(res.checks.find((c) => c.check === "critique").message, /admin role/);
    assert.equal(prompts.length, 1, "only nodes with a machine-written summary are critiqued");
    assert.match(prompts[0], /requireRole\("admin"\)/, "the critic sees the code");

    await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), critique: true, llm });
    assert.equal(prompts.length, 1, "verdict cached");
  } finally {
    await done();
  }
});

test("critique: document sections are checked against their writer's facts and their ask", async () => {
  const { root, store, done } = await setup();
  try {
    const prompts = [];
    const critic = {
      name: "critic",
      isLocal: true,
      ping: async () => true,
      complete: async (req) => {
        prompts.push(req);
        return /Out of scope/.test(req.prompt) ? '{"verdict":"unsupported","problems":["Order lookup is in scope, not out of scope."]}' : '{"verdict":"supported","problems":[]}';
      },
    };
    const sections = [
      { nodeId: "API-get-orders", heading: "Out of scope", ask: "What is excluded.", from: "sources", text: "- Order lookup", facts: "Order lookup ships in phase 1." },
      { nodeId: "API-get-orders", heading: "Problem", ask: "Who is hurt.", from: "sources", text: "Staff re-key orders.", facts: "Staff re-key orders." },
      { nodeId: "NOPE-gone", heading: "Problem", ask: "x", from: "kb", text: "x", facts: "x" },
    ];
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), critique: true, llm: { for: () => critic }, sections, dryRun: true });
    const res = r.results.find((x) => x.id === "API-get-orders");
    const sec = res.checks.filter((c) => c.check === "section");
    assert.equal(sec.length, 2);
    assert.match(sec.find((c) => c.outcome === "fail").message, /section "Out of scope" .*in scope, not out of scope/);
    assert.ok(sec.some((c) => c.outcome === "pass" && /"Problem"/.test(c.message)));
    assert.equal(res.status.after, "needs-review");
    const sp = prompts.filter((p) => /^Section:/.test(p.prompt));
    assert.equal(sp.length, 2, "sections of pages not in the KB are skipped");
    assert.match(sp[0].prompt, /What the section must say: What is excluded\./);
    assert.match(sp[0].system, /does not answer what the section must say/);
  } finally {
    await done();
  }
});

test("critique: complaints that the summary leaves something out do not count", async () => {
  const { root, store, done } = await setup();
  try {
    const n = await get(store, "API-delete-orders-by-id");
    await store.write({ ...n, body: setAutoBlock(n.body, "summary", "Deletes an order. Only admins can do this.") });
    const critic = {
      name: "critic",
      isLocal: true,
      ping: async () => true,
      complete: async () => '{"verdict":"partly","problems":["The summary does not mention the 204 response.","It omits the route path."]}',
    };
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), critique: true, llm: { for: () => critic } });
    const c = r.results.find((x) => x.id === "API-delete-orders-by-id").checks.find((x) => x.check === "critique");
    assert.equal(c.outcome, "pass");
  } finally {
    await done();
  }
});

test("critique: 'partly' is an advisory note by default, a review flag with the strict gate; echoed facts are not problems", async () => {
  const { root, store, done } = await setup();
  try {
    const n = await get(store, "API-delete-orders-by-id");
    await store.write({ ...n, body: setAutoBlock(n.body, "summary", "Deletes an order. Only admins can do this.") });
    const prompts = [];
    const answer = { v: '{"verdict":"partly","problems":["It answers 200 instead of 204."]}' };
    const critic = { name: "critic", isLocal: true, ping: async () => true, complete: async (req) => (prompts.push(req.prompt), answer.v) };
    const run = (gate, dir) => verifyKb({ kb: store, repo: root, workDir: path.join(root, dir), critique: true, critiqueGate: gate, llm: { for: () => critic }, dryRun: true });
    const check = (r) => r.results.find((x) => x.id === "API-delete-orders-by-id").checks.find((x) => x.check === "critique");

    const soft = check(await run(undefined, ".kbx1"));
    assert.equal(soft.outcome, "info");
    assert.match(soft.message, /advisory.*200 instead of 204/);
    assert.equal(check(await run("partly", ".kbx2")).outcome, "warn");
    answer.v = '{"verdict":"partly","problems":["Reads: Order"]}';
    assert.equal(check(await run("partly", ".kbx3")).outcome, "pass", "a problem that only repeats a fact is dropped");
  } finally {
    await done();
  }
});

test("criticFacts: relations in both directions, by page name", () => {
  const node = (id, title, edges = {}) => ({ fm: { id, type: "Endpoint", title, attrs: {}, edges } });
  const api = node("API-get-users", "GET /users", { part_of: ["MOD-users"] });
  const all = [api, node("MOD-users", "Users"), node("CMP-users-page", "UsersPage", { calls: ["API-get-users"] })];
  const facts = JSON.parse(criticFacts(api, all));
  const names = Object.values(facts.relationships).flat();
  assert.ok(names.includes("Users"), JSON.stringify(facts.relationships));
  assert.ok(names.includes("UsersPage"), "incoming: who uses it");
  assert.ok(!JSON.stringify(facts).includes("MOD-users"));
});

test("parseVerdict is lenient", () => {
  assert.deepEqual(parseVerdict('ok: {"verdict":"Supported","problems":[]}'), { verdict: "supported", problems: [] });
  assert.deepEqual(parseVerdict("nope"), { verdict: "", problems: [] });
});

test("thread: each link from the screen to the table; broken links warn, gaps are notes", async () => {
  const node = (id, type, title, attrs = {}, edges = {}) => ({ fm: { id, type, title, attrs, edges } });
  const orders = { table: "orders", fields: [{ name: "id", key: "primary", required: true }, { name: "email", required: true }, { name: "qty", required: true }, { name: "status", required: true, default: "'new'" }] };
  const nodes = [
    node("ACT-save", "Interaction", "Form: “Save” (submit)", { validations: [{ field: "email", rule: "required" }, { field: "qty", rule: "min" }], reactions: [{ kind: "navigate", text: "/orders", branch: "success" }] }, { calls: ["API-post-orders"] }),
    node("ACT-ok", "Interaction", "List: “Delete” (click)", { reactions: [{ kind: "message", text: "Failed", branch: "error" }] }, { calls: ["API-delete-orders"] }),
    node("ACT-broken", "Interaction", "List: “Export” (click)", { unresolvedCalls: ["GET /api/export"] }),
    node("ACT-local", "Interaction", "List: “Toggle” (click)"),
    node("API-post-orders", "Endpoint", "POST /orders", { method: "POST", handler: "create", validation: [{ field: "email", rule: "email", source: "zod" }], dataAccess: [{ entity: "orders", op: "write", call: "db.query (SQL INSERT)", columns: ["email", "colour"] }] }, { writes: ["ENT-order"] }),
    node("API-delete-orders", "Endpoint", "DELETE /orders/:param", { method: "DELETE", handler: "remove" }, { writes: ["ENT-order"] }),
    node("API-put-legacy", "Endpoint", "PUT /legacy", { method: "PUT", handler: "legacy" }, { reads: ["ENT-audit"] }),
    node("ENT-order", "Entity", "Order", orders),
    node("ENT-audit", "Entity", "Audit", { table: "audit", fields: [], declared: false }),
    node("ENT-unused", "Entity", "Unused", { fields: [] }),
    node("INT-pg", "Integration", "PostgreSQL database", { kind: "database" }),
  ];
  const r = threadChecks(nodes);
  const msgs = (id, outcome) => (r.get(id) ?? []).filter((c) => c.outcome === outcome).map((c) => c.message);

  assert.match(msgs("ACT-save", "info").join("\n"), /checked in the form but not by POST \/orders: qty/);
  assert.match(msgs("ACT-save", "info").join("\n"), /shows the user nothing when the API call fails/);
  assert.match(msgs("ACT-save", "pass")[0], /thread complete: Form: “Save” \(submit\) → POST \/orders → Order/);
  assert.deepEqual(msgs("ACT-ok", "info"), []);
  assert.deepEqual(msgs("ACT-ok", "warn"), [], "no UI rules: nothing to compare with the server");
  assert.match(msgs("ACT-broken", "warn")[0], /calls `GET \/api\/export`, but no endpoint/);
  assert.match(msgs("ACT-local", "info")[0], /calls no API and shows no visible result/);

  const post = msgs("API-post-orders", "warn").join("\n");
  assert.match(post, /writes colour, which Order \(orders\) does not declare/);
  assert.match(post, /inserts into orders without qty, which is required and has no default/);
  assert.doesNotMatch(post, /without .*status/, "a default fills it");
  assert.match(msgs("API-put-legacy", "info").join("\n"), /no data write was found/);
  assert.match(msgs("API-put-legacy", "warn")[0], /table audit, which no schema or migration/);
  assert.match(msgs("API-put-legacy", "info").join("\n"), /no screen or action in the scanned UI calls it/);
  assert.match(msgs("ENT-unused", "info")[0], /no endpoint reads or writes it/);
  assert.match(msgs("INT-pg", "info")[0], /no entity is stored in it/);
});

test("thread: a field the form checks and the server does not check at all sends the action to review", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-verify-thread-"));
  try {
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src/a.ts"), "x\ny\n");
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", [
      { id: "API-post-users", type: "Endpoint", title: "POST /users", attrs: { method: "POST", path: "/users", handler: "create" }, evidence: { code: ["src/a.ts#L1-L1"] } },
      { id: "ACT-signup", type: "Interaction", title: "Signup: “Join” (submit)", attrs: { validations: [{ field: "email", rule: "email" }] }, edges: { calls: ["API-post-users"] }, evidence: { code: ["src/a.ts#L2-L2"] } },
    ]);
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), today: "2026-01-01" });
    const act = r.results.find((x) => x.id === "ACT-signup");
    assert.match(act.checks.find((c) => c.check === "thread" && c.outcome === "warn").message, /the form checks email before sending, but POST \/users shows no server-side check/);
    assert.equal(act.status.after, "needs-review");
    const off = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), dryRun: true, thread: false });
    assert.ok(!off.results.some((x) => x.checks.some((c) => c.check === "thread")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recordings: missed actions and calls, errors, slow calls against NFR targets, a different API than the code says", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-verify-rec-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", [
      { id: "PAGE-new", type: "Page", title: "New project", attrs: { route: "/projects/new" } },
      { id: "API-check", type: "Endpoint", title: "GET /api/check", attrs: { method: "GET", path: "/api/check" } },
      { id: "API-create", type: "Endpoint", title: "POST /api/projects", attrs: { method: "POST", path: "/api/projects" } },
      { id: "API-other", type: "Endpoint", title: "POST /api/drafts", attrs: { method: "POST", path: "/api/drafts" } },
      { id: "ACT-next", type: "Interaction", title: "Next", attrs: { event: "click" }, edges: { part_of: ["PAGE-new"], calls: ["API-check"] } },
      { id: "ACT-create", type: "Interaction", title: "Create", attrs: { event: "click" }, edges: { part_of: ["PAGE-new"], calls: ["API-other"] } },
    ]);
    await reconcile(store, "discovery.intake", [{ id: "NFR-fast-create", type: "NFR", title: "Create is fast", attrs: { metric: "response time", target: "p95 < 300 ms" }, edges: { depends_on: ["API-create"] } }]);
    const steps = [
      { n: 1, kind: "open", text: "open /projects/new", page: "PAGE-new", t: 0 },
      { n: 2, kind: "click", text: "click “Next”", interaction: "ACT-next", t: 1000 },
      { n: 3, kind: "call", text: "GET /api/check (200)", endpoint: "API-check", status: 200, ms: 1500, causedBy: 2 },
      { n: 4, kind: "click", text: "click “Create”", interaction: "ACT-create", t: 3000 },
      { n: 5, kind: "call", text: "POST /api/projects (500)", endpoint: "API-create", status: 500, ms: 420, causedBy: 4 },
      { n: 6, kind: "click", text: "click “Help”", unmatched: true, t: 4000 },
      { n: 7, kind: "call", text: "GET /api/help (200)", unmatched: true, status: 200, ms: 10, causedBy: 6 },
      { n: 8, kind: "call", text: "POST /api/track", unmatched: true, failed: "net::ERR_BLOCKED_BY_CLIENT", causedBy: 6 },
    ];
    await reconcile(store, "discovery.journeys", [
      { id: "FLOW-create-project", type: "UserFlow", title: "Create project", attrs: { source: "recording", file: "x.kbx-session.json", steps }, evidence: { runtime: ["recorded in x"] } },
    ]);
    const r = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), dryRun: true, slowMs: 1000 });
    const of = (id) => r.results.find((x) => x.id === id).checks.filter((c) => c.check === "recording");
    const flow = of("FLOW-create-project");
    assert.ok(flow.some((c) => c.outcome === "warn" && /1 recorded action\(s\) match no action.*click “Help”/.test(c.message)));
    assert.ok(flow.some((c) => c.outcome === "warn" && /2 recorded call\(s\) match no endpoint.*GET \/api\/help, POST \/api\/track/.test(c.message)));
    assert.ok(flow.some((c) => c.outcome === "warn" && c.message === "POST /api/projects answered 500 during the recording"));
    assert.ok(!flow.some((c) => /track failed/.test(c.message)), "calls the autopilot blocked are not failures");
    assert.ok(flow.some((c) => c.outcome === "info" && /GET \/api\/check took 1500 ms in a recording \(target 1000 ms, record\.slowMs\)/.test(c.message)));
    assert.ok(flow.some((c) => /POST \/api\/projects took 420 ms in a recording \(target 300 ms from NFR-fast-create\)/.test(c.message)));
    assert.ok(of("API-create").some((c) => c.outcome === "warn" && /420 ms in FLOW-create-project \(target 300 ms from NFR-fast-create\)/.test(c.message)));
    assert.ok(of("ACT-create").some((c) => c.outcome === "warn" && c.message === "the code says it calls POST /api/drafts, but in FLOW-create-project it called POST /api/projects"));
    assert.ok(of("ACT-next").some((c) => c.outcome === "pass"));
    assert.ok(of("PAGE-new").some((c) => c.outcome === "pass" && /reached in the recorded flow/.test(c.message)));
    assert.equal(r.results.find((x) => x.id === "FLOW-create-project").status.after, "needs-review");
    const off = await verifyKb({ kb: store, repo: root, workDir: path.join(root, ".kbx"), dryRun: true, recordings: false });
    assert.equal(off.results.flatMap((x) => x.checks).filter((c) => c.check === "recording").length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
