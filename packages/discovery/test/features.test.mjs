// Feature proposals from a code-only KB: model output (fake) is checked against the KB before anything is proposed.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile, setAutoBlock } from "@kbx/spec";
import { featuresPlugin, homeModule, judge, parseFeatures, partsGraph, runDiscovery } from "../dist/index.js";

const ORDERS_PAGE = `export function OrdersPage() {
  const orders = useOrders("/api/orders");
  return <div><OrderTable rows={orders} /><button onClick={() => download("/api/orders/export/csv")}>Export CSV</button></div>;
}
`;

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-features-"));
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src/OrdersPage.tsx"), ORDERS_PAGE);
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(
    store,
    "discovery.static",
    [
      { id: "MOD-orders", type: "Module", title: "Orders" },
      { id: "MOD-health", type: "Module", title: "Health" },
      { id: "PAGE-orders", type: "Page", title: "Orders Page", attrs: { route: "/orders" }, edges: { part_of: ["MOD-orders"], calls: ["API-get-orders", "API-export-csv"] }, evidence: { code: ["src/OrdersPage.tsx#L1-L4"] } },
      { id: "API-get-orders", type: "Endpoint", title: "GET /api/orders", attrs: { method: "GET", path: "/api/orders" }, edges: { part_of: ["MOD-orders"], reads: ["ENT-order"] } },
      { id: "API-export-csv", type: "Endpoint", title: "GET /api/orders/export/csv", attrs: { method: "GET", path: "/api/orders/export/csv" }, edges: { part_of: ["MOD-orders"], reads: ["ENT-order"] } },
      { id: "API-unused", type: "Endpoint", title: "POST /api/orders/legacy", attrs: { method: "POST", path: "/api/orders/legacy" }, edges: { part_of: ["MOD-orders"] } },
      { id: "ENT-order", type: "Entity", title: "Order", edges: { part_of: ["MOD-orders"] } },
      { id: "API-health", type: "Endpoint", title: "GET /health", attrs: { method: "GET", path: "/health" }, edges: { part_of: ["MOD-health"] } },
    ],
    { today: "2026-12-06" },
  );
  await reconcile(store, "discovery.intake", [{ id: "FEAT-manage-orders-online", type: "Feature", title: "Manage orders online", status: "proposed" }], { today: "2026-12-06" });
  await reconcile(store, "discovery.features", [{ id: "FEAT-old-thing", type: "Feature", title: "Old thing", status: "proposed" }], { today: "2026-12-06" });
  const old = (await store.loadAll()).nodes.find((n) => n.fm.id === "FEAT-old-thing");
  await store.write({ ...old, fm: { ...old.fm, status: "deprecated" } }); // rejected in review earlier
  const api = (await store.loadAll()).nodes.find((n) => n.fm.id === "API-get-orders");
  await store.write({ ...api, fm: { ...api.fm, status: "verified" } });
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

const ORDERS_ANSWER = {
  features: [
    { title: "Export orders to CSV", description: "Managers download the order list as a CSV file.", members: ["PAGE-orders", "API-export-csv"], evidence: ["/api/orders/export/csv", "Export CSV"] },
    { title: "Manage orders", description: "See orders.", members: ["PAGE-orders", "API-get-orders"], evidence: ["/api/orders"], existing: "Manage orders online" },
    { title: "Refund payments", description: "Refund an order.", members: ["PAGE-orders"], evidence: ["refundPayment"] },
    { title: "Ghost feature", description: "x", members: ["API-nope"], evidence: ["/orders"] },
    { title: "Old thing", description: "x", members: ["PAGE-orders"], evidence: ["/orders"] },
    { title: "Track shipments", description: "x", members: ["PAGE-orders"], evidence: ["/orders"] },
    { title: "Order legacy import", description: "x", members: ["PAGE-orders", "API-unused"], evidence: ["/api/orders/legacy"] },
  ],
};

// second round: the unclaimed legacy endpoint is attached to a feature this run found
const COVERAGE_ANSWER = { features: [{ title: "Export orders", existing: "Export orders to CSV", members: ["API-unused"], evidence: ["/api/orders/legacy"] }] };

function fakeLlm(answers) {
  const prompts = [];
  const provider = {
    name: "fake",
    isLocal: true,
    ping: async () => true,
    complete: async ({ prompt }) => {
      prompts.push(prompt);
      const coverage = prompt.includes("not in any feature yet");
      const a = prompt.startsWith("Module: Orders") ? (coverage ? answers.ordersCoverage : answers.orders) : undefined;
      return "Sure:\n```json\n" + JSON.stringify(a ?? { features: [] }) + "\n```";
    },
  };
  return { prompts, router: { for: (task) => (task === "generate" ? provider : undefined) } };
}

const get = async (store, id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id);

test("parseFeatures tolerates prose, fences and think blocks", () => {
  assert.deepEqual(parseFeatures('<think>{"x":1}</think>ok {"features":[{"title":" A ","members":["P"],"evidence":["e",3]},{"members":[]}]}'), [
    { title: "A", description: "", members: ["P"], evidence: ["e"], existing: undefined },
  ]);
  assert.deepEqual(parseFeatures("no json"), []);
});

test("features plugin: grounded proposals, links to existing features, rejects with reasons, stable reruns", async () => {
  const { root, store, done } = await kb();
  try {
    const answers = { orders: ORDERS_ANSWER, ordersCoverage: COVERAGE_ANSWER };
    const { prompts, router } = fakeLlm(answers);
    const run = () => runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router });

    const [r] = await run();
    assert.deepEqual(r.result.stats, { calls: 4, candidates: 8, proposed: 1, merged: 0, "not-features": 0, links: 4, rejected: 5 });
    // coverage round: only unclaimed parts are asked about, with the features found so far
    const again = prompts.find((p) => p.startsWith("Module: Orders") && p.includes("not in any feature yet"));
    assert.match(again, /- Export orders to CSV/);
    assert.match(again, /\/api\/orders\/legacy/);
    assert.doesNotMatch(again, /\/api\/orders\/export\/csv/);
    assert.deepEqual((await get(store, "API-unused")).fm.edges.implements, ["FEAT-export-orders-to-csv"], "attached to a feature found in this run");
    // the model saw the code, the intake feature, and not its own earlier proposals
    const ordersPrompt = prompts.find((p) => p.startsWith("Module: Orders"));
    assert.match(ordersPrompt, /Export CSV/);
    assert.match(ordersPrompt, /Existing features:\n- Manage orders online/);
    assert.doesNotMatch(ordersPrompt, /Old thing/);

    const feat = await get(store, "FEAT-export-orders-to-csv");
    assert.equal(feat.fm.status, "proposed");
    assert.equal(feat.fm.origin, "discovery.features");
    assert.equal(feat.fm.confidence, 0.6);
    assert.deepEqual(feat.fm.edges.part_of, ["MOD-orders"]);
    assert.match(getAutoBlock(feat.body, "inferred"), /Page \[Orders Page\]\(\.\.\/\.\.\/ux\/pages\/PAGE-orders\.md\)[^]*Evidence: `\/api\/orders\/export\/csv`, `Export CSV`/);

    // links: new feature and the existing intake feature; a verified endpoint stays verified
    assert.deepEqual((await get(store, "PAGE-orders")).fm.edges.implements, ["FEAT-export-orders-to-csv", "FEAT-manage-orders-online"]);
    assert.deepEqual((await get(store, "API-export-csv")).fm.edges.implements, ["FEAT-export-orders-to-csv"]);
    const verified = await get(store, "API-get-orders");
    assert.deepEqual(verified.fm.edges.implements, ["FEAT-manage-orders-online"]);
    assert.equal(verified.fm.status, "verified");
    assert.equal((await get(store, "FEAT-manage-orders")), undefined, "mapped onto the existing feature, not duplicated");
    assert.equal((await get(store, "FEAT-old-thing")).fm.status, "deprecated");

    // the module page explains what was not proposed and why
    const report = getAutoBlock((await get(store, "MOD-orders")).body, "feature-proposals");
    assert.match(report, /\[Export orders to CSV\]\(\.\.\/\.\.\/functional\/features\/FEAT-export-orders-to-csv\.md\)/);
    assert.match(report, /Refund payments: evidence not found/);
    assert.match(report, /Ghost feature: cites no page, component, form or endpoint of this module/);
    assert.match(report, /Old thing: rejected before/);
    assert.match(report, /Track shipments: the title's words do not appear/);
    assert.match(report, /Order legacy import: its parts are not connected/);

    // rerun: same prompts → cached answers, nothing changes
    const calls = prompts.length;
    const [r2] = await run();
    assert.equal(prompts.length, calls);
    assert.deepEqual([r2.report.created.length, r2.report.updated.length, r2.report.stale.length], [0, 0, 0]);
    // a summary written later (enrich) is model text: it changes no prompt, so the answers stay cached
    const page = await get(store, "PAGE-orders");
    await store.write({ ...page, body: setAutoBlock(page.body, "summary", "Shows the orders and lets managers refund them.") });
    assert.match(getAutoBlock((await get(store, "PAGE-orders")).body, "summary"), /refund them/);
    await run();
    assert.equal(prompts.length, calls, "no new model call after enrich");

    // once approved, a feature keeps its links even when the model no longer suggests it
    await store.write({ ...feat, fm: { ...feat.fm, status: "approved", title: "Download orders as CSV" } });
    answers.orders = { features: [] };
    await rm(path.join(root, ".kbx"), { recursive: true, force: true });
    await run();
    const approved = await get(store, "FEAT-export-orders-to-csv");
    assert.equal(approved.fm.status, "approved");
    assert.equal(approved.fm.title, "Download orders as CSV", "reviewed features are not rewritten");
    assert.deepEqual((await get(store, "API-export-csv")).fm.edges.implements, ["FEAT-export-orders-to-csv"]);
    assert.equal((await get(store, "API-get-orders")).fm.edges.implements, undefined, "links to features no longer found are withdrawn");
  } finally {
    await done();
  }
});

test("features plugin without a model fails with a clear message", async () => {
  const { root, store, done } = await kb();
  try {
    await assert.rejects(runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") }), /llm\.routes\.generate/);
  } finally {
    await done();
  }
});

test("judge: a controller's endpoints hang together; the HTTP method grounds the title's verb", () => {
  const ep = (id, method, p) => ({
    fm: { id, type: "Endpoint", title: `${method} ${p}`, status: "draft", attrs: { method, path: p }, edges: {}, evidence: { code: ["src/profile.controller.ts#L1-L9"], runtime: [], sources: [] } },
  });
  const nodes = [ep("API-follow", "POST", "/profiles/:param/follow"), ep("API-unfollow", "DELETE", "/profiles/:param/follow"), ep("API-register", "POST", "/users")];
  nodes[2].fm.evidence.code = ["src/auth.controller.ts#L1-L5"];
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const facts = new Map(nodes.map((n) => [n.fm.id, `[${n.fm.id}] Endpoint "${n.fm.title}"\n  path: ${n.fm.attrs.path}`]));
  const all = new Set(byId.keys());
  const graph = partsGraph(nodes);

  const follow = judge({ title: "Follow a profile", description: "", members: ["API-follow", "API-unfollow"], evidence: ["/profiles/:param/follow"] }, all, byId, facts, graph);
  assert.deepEqual(follow.members, ["API-follow", "API-unfollow"], "same file: connected");
  const register = judge({ title: "Create a user account", description: "", members: ["API-register"], evidence: ["/users"] }, all, byId, facts, graph);
  assert.ok("members" in register, "POST grounds 'create'");
  const wrong = judge({ title: "Delete accounts", description: "", members: ["API-register"], evidence: ["/users"] }, all, byId, facts, graph);
  assert.match(wrong.why, /title's words/, "POST does not ground 'delete'");
  const apart = judge({ title: "Follow users", description: "", members: ["API-follow", "API-register"], evidence: ["/users"] }, all, byId, facts, graph);
  assert.deepEqual(apart, { why: "its parts are not connected in the graph (API-follow, API-register)" });
});

test("judge: a page and the page one route segment below it hang together; the root page does not tie everything", () => {
  const pg = (id, route) => ({ fm: { id, type: "Page", title: id, status: "draft", attrs: { route }, edges: {}, evidence: { code: [`pages${route}.tsx#L1-L5`], runtime: [], sources: [] } } });
  const nodes = [pg("PAGE-reset", "/auth/reset"), pg("PAGE-reset-token", "/auth/reset/:param"), pg("PAGE-home", "/"), pg("PAGE-login", "/login")];
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const facts = new Map(nodes.map((n) => [n.fm.id, `[${n.fm.id}] Page reset password ${n.fm.attrs.route}`]));
  const all = new Set(byId.keys());
  const graph = partsGraph(nodes);
  const reset = judge({ title: "Reset password", description: "", members: ["PAGE-reset", "PAGE-reset-token"], evidence: ["/auth/reset"] }, all, byId, facts, graph);
  assert.deepEqual(reset.members, ["PAGE-reset", "PAGE-reset-token"]);
  const apart = judge({ title: "Reset password", description: "", members: ["PAGE-home", "PAGE-login"], evidence: ["reset"] }, all, byId, facts, graph);
  assert.match(apart.why, /not connected/);
});

test("features split across model instances: same KB as one at a time, calls really overlap", async () => {
  const { InstrumentedProvider } = await import("@kbx/llm");
  const modules = ["Billing", "Catalog", "Orders", "Users"];
  const build = async () => {
    const root = await mkdtemp(path.join(tmpdir(), "kbx-features-jobs-"));
    const store = new KbStore(path.join(root, "kb"));
    const drafts = [];
    for (const m of modules) {
      const s = m.toLowerCase();
      drafts.push(
        { id: `MOD-${s}`, type: "Module", title: m },
        { id: `PAGE-${s}`, type: "Page", title: `${m} Page`, attrs: { route: `/${s}` }, edges: { part_of: [`MOD-${s}`], calls: [`API-list-${s}`, `API-export-${s}`] } },
        { id: `API-list-${s}`, type: "Endpoint", title: `GET /api/${s}`, attrs: { method: "GET", path: `/api/${s}` }, edges: { part_of: [`MOD-${s}`] } },
        { id: `API-export-${s}`, type: "Endpoint", title: `GET /api/${s}/export/csv`, attrs: { method: "GET", path: `/api/${s}/export/csv` }, edges: { part_of: [`MOD-${s}`] } },
      );
    }
    await reconcile(store, "discovery.static", drafts, { today: "2026-12-09" });
    return { root, store };
  };
  const run = async (jobs) => {
    const { root, store } = await build();
    let now = 0;
    let most = 0;
    const provider = {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async ({ prompt }) => {
        now++;
        most = Math.max(most, now);
        // later modules answer faster, so with several at once they finish out of order
        const m = modules.find((x) => prompt.startsWith(`Module: ${x}`));
        await new Promise((r) => setTimeout(r, 40 - modules.indexOf(m) * 10));
        now--;
        if (prompt.includes("not in any feature yet")) return '{"features":[]}';
        const s = m.toLowerCase();
        return JSON.stringify({ features: [{ title: `Export ${s} to CSV`, description: `Download ${s} as CSV.`, members: [`PAGE-${s}`, `API-export-${s}`], evidence: [`/api/${s}/export/csv`] }] });
      },
    };
    const llm = new InstrumentedProvider(provider, "generate", jobs);
    await runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: { for: (t) => (t === "generate" ? llm : undefined) } });
    const { nodes } = await store.loadAll();
    const snapshot = nodes.map((n) => JSON.stringify({ fm: { ...n.fm, created: undefined, updated: undefined }, body: n.body })).sort();
    await rm(root, { recursive: true, force: true });
    return { snapshot, most };
  };
  const one = await run(1);
  const three = await run(3);
  assert.equal(one.most, 1);
  assert.equal(three.most, 3, "three calls ran at the same time");
  assert.deepEqual(three.snapshot, one.snapshot, "the KB is the same whatever the number of instances");
  assert.ok(one.snapshot.some((s) => s.includes("FEAT-export-users-to-csv")));
});

test("a feature lives in the module most of its parts declare; the batch module breaks ties", () => {
  assert.equal(homeModule(["MOD-users"], "MOD-stripe"), "MOD-users", "the one declared part wins over the nearest module of a screen");
  assert.equal(homeModule(["MOD-users", "MOD-stripe"], "MOD-stripe"), "MOD-stripe", "a tie keeps the batch module");
  assert.equal(homeModule(["MOD-b", "MOD-a"], "MOD-c"), "MOD-a", "a tie without it: first by name");
  assert.equal(homeModule([], "MOD-stripe"), "MOD-stripe");
});
