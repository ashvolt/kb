// The discriminator: evidence checks, corroboration, probes, critique, status/confidence rules.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile, setAutoBlock } from "@kbx/spec";
import { criticFacts, parseVerdict, verifyKb } from "../dist/index.js";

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
    assert.match(getAutoBlock(page.body, "verification"), /❌ \*\*code\*\*: `src\/removed\.ts` no longer exists/);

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
