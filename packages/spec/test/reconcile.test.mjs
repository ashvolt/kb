// Spec §5 conformance tests for reconcile(). Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile, checkKb, getAutoBlock } from "../dist/index.js";

const P = "discovery.test";
const D = "2026-01-01";

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-spec-"));
  return { store: new KbStore(root), done: () => rm(root, { recursive: true, force: true }) };
}

const api = (over = {}) => ({
  id: "API-get-orders",
  type: "Endpoint",
  title: "GET /orders",
  attrs: { method: "GET", path: "/orders" },
  edges: { reads: ["ENT-order"], part_of: ["MOD-orders"] },
  evidence: { code: ["src/orders.ts#L1-L5"] },
  blocks: { details: { heading: "Details", content: "generated v1" } },
  fingerprint: "fp1",
  ...over,
});

async function edit(store, rel, fn) {
  const f = store.abs(rel);
  await writeFile(f, fn(await readFile(f, "utf8")), "utf8");
}

test("creates nodes with provenance and a committed ledger", async () => {
  const { store, done } = await kb();
  const r = await reconcile(store, P, [api()], { today: D });
  assert.deepEqual(r.created, ["API-get-orders"]);
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.origin, P);
  assert.equal(n.fm.status, "draft");
  assert.match(n.body, /## Summary[\s\S]*## Details[\s\S]*## Notes/);
  const ledger = JSON.parse(await readFile(store.abs(`_meta/ledger/${P}.json`), "utf8"));
  assert.deepEqual(ledger.nodes["API-get-orders"].edges.reads, ["ENT-order"]);
  await done();
});

test("re-running on unchanged input leaves files byte-identical (§5.4)", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  const before = await readFile(store.abs("api/API-get-orders.md"), "utf8");
  const r = await reconcile(store, P, [api()], { today: "2030-01-01" });
  assert.equal(r.unchanged, 1);
  assert.equal(await readFile(store.abs("api/API-get-orders.md"), "utf8"), before);
  await done();
});

test("human content survives regeneration (§5.2)", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  await edit(store, "api/API-get-orders.md", (s) =>
    s
      .replace("title: GET /orders", "title: List orders")
      .replace("  reads:\n", "  guarded_by:\n    - ROLE-admin\n  reads:\n")
      .replace("attrs:\n", "attrs:\n  ownerNote: keep me\n")
      .replace(/<!-- kbx:auto:summary -->[\s\S]*?<!-- \/kbx:auto:summary -->/, "Written by a BA.")
      .replace("Tools never write here. -->", "Tools never write here. -->\nQA note."),
  );
  await reconcile(store, P, [api({ blocks: { details: { heading: "Details", content: "generated v2" } }, attrs: { method: "GET", path: "/orders", v: 2 } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.title, "List orders");
  assert.deepEqual(n.fm.edges.guarded_by, ["ROLE-admin"]);
  assert.equal(n.fm.attrs.ownerNote, "keep me");
  assert.equal(n.fm.attrs.v, 2);
  assert.match(n.body, /Written by a BA\./);
  assert.match(n.body, /QA note\./);
  assert.equal(getAutoBlock(n.body, "details"), "generated v2");
  await done();
});

test("edges the producer stops emitting are removed; human edges stay", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace("  reads:\n", "  satisfies:\n    - REQ-list-orders\n  reads:\n"));
  await reconcile(store, P, [api({ edges: { part_of: ["MOD-orders"] } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.edges.reads, undefined);
  assert.deepEqual(n.fm.edges.satisfies, ["REQ-list-orders"]);
  await done();
});

test("verified -> changed only when the fingerprint changes (§5.3)", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace("status: draft", "status: verified"));
  // code moved down the file: evidence lines differ, meaning (fingerprint) does not
  let r = await reconcile(store, P, [api({ evidence: { code: ["src/orders.ts#L9-L13"] } })], { today: D });
  assert.deepEqual(r.changed, []);
  assert.equal((await store.read("api/API-get-orders.md")).fm.status, "verified");
  r = await reconcile(store, P, [api({ fingerprint: "fp2" })], { today: D });
  assert.deepEqual(r.changed, ["API-get-orders"]);
  assert.equal((await store.read("api/API-get-orders.md")).fm.status, "changed");
  await done();
});

test("vanished nodes become stale, never deleted; revived nodes return to draft", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  let r = await reconcile(store, P, [], { today: D });
  assert.deepEqual(r.stale, ["API-get-orders"]);
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.status, "stale");
  assert.equal(n.fm.edges.reads, undefined, "producer's edges withdrawn");
  r = await reconcile(store, P, [api()], { today: D });
  assert.deepEqual(r.revived, ["API-get-orders"]);
  assert.equal((await store.read("api/API-get-orders.md")).fm.status, "draft");
  await done();
});

test("flow statuses, human origin and other producers' claims prevent staleness", async () => {
  const { store, done } = await kb();
  const a = api();
  const b = api({ id: "API-post-orders", title: "POST /orders" });
  const c = api({ id: "API-del-orders", title: "DELETE /orders" });
  await reconcile(store, P, [a, b, c], { today: D });
  await reconcile(store, "discovery.other", [c], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace("status: draft", "status: proposed"));
  await edit(store, "api/API-post-orders.md", (s) => s.replace("origin: discovery.test", "origin: human"));
  const r = await reconcile(store, P, [], { today: D });
  assert.deepEqual(r.stale, []);
  assert.equal((await store.read("api/API-get-orders.md")).fm.status, "proposed");
  assert.equal((await store.read("api/API-del-orders.md")).fm.status, "draft");
  await done();
});

test("a block a human took over is not re-added; new blocks go above Notes", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api()], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace(/<!-- \/?kbx:auto:details -->\n?/g, ""));
  await reconcile(store, P, [api({ blocks: { details: { heading: "Details", content: "v2" }, runtime: { heading: "Runtime", content: "seen in crawl" } } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.equal(getAutoBlock(n.body, "details"), undefined);
  assert.match(n.body, /generated v1/, "human-owned text kept");
  assert.ok(n.body.indexOf("## Runtime") < n.body.indexOf("## Notes"));
  await done();
});

test("checkKb reports prefix mismatch, dangling edges and misplaced work-item state", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api(), { id: "STORY-x", type: "Story", title: "x", attrs: { state: "doing" } }, { id: "API-y", type: "Endpoint", title: "y", attrs: { state: "todo" } }, { id: "API-z", type: "Story", title: "z" }], { today: D });
  const { nodes, issues } = await store.loadAll();
  const msgs = checkKb(nodes, issues).map((i) => `${i.id}: ${i.message}`);
  assert.ok(msgs.some((m) => m.includes("API-get-orders") && m.includes("ENT-order: no such node")));
  assert.ok(msgs.some((m) => m.includes("STORY-x") && m.includes('"doing"')));
  assert.ok(msgs.some((m) => m.includes("API-y") && m.includes("only for work items")));
  assert.ok(msgs.some((m) => m.includes("API-z") && m.includes("prefix should be STORY-")));
  await done();
});

test("parts (interactions, forms) live in kb/_parts; one at its old place moves there on the next run", async () => {
  const { mkdir } = await import("node:fs/promises");
  const { existsSync } = await import("node:fs");
  const root = await mkdtemp(path.join(tmpdir(), "kbx-parts-"));
  try {
    const store = new KbStore(root);
    const act = { id: "ACT-save", type: "Interaction", title: "Save", attrs: { event: "click" }, edges: { part_of: ["CMP-form"] } };
    await reconcile(store, "discovery.static", [{ id: "CMP-form", type: "Component", title: "Form" }, act]);
    assert.ok(existsSync(path.join(root, "_parts/interactions/ACT-save.md")));
    // a KB written before spec 0.1.4
    await mkdir(path.join(root, "ux/interactions"), { recursive: true });
    await writeFile(path.join(root, "ux/interactions/ACT-old.md"), "---\nid: ACT-old\ntype: Interaction\ntitle: Old\nstatus: draft\norigin: discovery.static\n---\n\n# Old\n\n## Notes\nmine\n");
    const { nodes } = await store.loadAll();
    assert.deepEqual(nodes.map((n) => n.path).sort(), ["_parts/interactions/ACT-save.md", "ux/components/CMP-form.md", "ux/interactions/ACT-old.md"]);
    await reconcile(store, "discovery.static", [{ id: "CMP-form", type: "Component", title: "Form" }, act, { id: "ACT-old", type: "Interaction", title: "Old" }]);
    assert.ok(!existsSync(path.join(root, "ux/interactions")), "the emptied folder goes too");
    assert.match(await readFile(path.join(root, "_parts/interactions/ACT-old.md"), "utf8"), /## Notes\nmine/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a tool's unreviewed guess (proposed, inferred) is withdrawn when the tool stops making it, and comes back to review if made again", async () => {
  const { store, done } = await kb();
  try {
    const guess = { id: "FEAT-x", type: "Feature", title: "X", status: "proposed", tags: ["inferred"] };
    const spec = { id: "FEAT-y", type: "Feature", title: "Y", status: "proposed" };
    await reconcile(store, P, [guess, spec], D);
    const r = await reconcile(store, P, [], D);
    assert.deepEqual(r.stale, ["FEAT-x"], "a spec-first proposal (not inferred) is left alone");
    const status = async (id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id).fm.status;
    assert.equal(await status("FEAT-y"), "proposed");
    await reconcile(store, P, [guess], D);
    assert.equal(await status("FEAT-x"), "proposed");
  } finally {
    await done();
  }
});

test("an unreviewed guess's confidence follows the producer; a reviewed node's does not", async () => {
  const { store, done } = await kb();
  try {
    const g = (confidence, status = "proposed") => ({ id: "FEAT-g", type: "Feature", title: "G", status, confidence, tags: ["inferred"] });
    await reconcile(store, P, [g(0.4)], D);
    await reconcile(store, P, [g(0.7)], D);
    const node = async () => (await store.loadAll()).nodes.find((n) => n.fm.id === "FEAT-g");
    assert.equal((await node()).fm.confidence, 0.7);
    const n = await node();
    await store.write({ ...n, fm: { ...n.fm, status: "approved" } });
    await reconcile(store, P, [g(0.2)], D);
    assert.equal((await node()).fm.confidence, 0.7);
  } finally {
    await done();
  }
});

test("a block the producer stopped writing is removed with its heading; a block a human took over stays", async () => {
  const { store, done } = await kb();
  try {
    const d = (blocks) => ({ id: "FEAT-b", type: "Feature", title: "B", blocks });
    await reconcile(store, P, [d({ summary: { heading: "Summary", content: "s" }, merged: { heading: "Merged from", content: "m" } })], D);
    await reconcile(store, P, [d({ summary: { heading: "Summary", content: "s" } })], D);
    const body = (await store.loadAll()).nodes.find((n) => n.fm.id === "FEAT-b").body;
    assert.equal(getAutoBlock(body, "merged"), undefined);
    assert.doesNotMatch(body, /## Merged from/);
    assert.equal(getAutoBlock(body, "summary"), "s");
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// A person's values survive a re-read of the code (panel 3, build 1: the order lifecycle a person approved was wiped)

const ent = (attrs) => ({
  id: "ENT-order",
  type: "Entity",
  title: "Order",
  attrs,
  evidence: { code: ["src/order.ts#L1-L9"] },
});
const codeStates = (transitions = []) => [{ field: "status", values: ["pending", "paid", "shipped", "cancelled"], transitions }];
const asked = [
  { from: "pending", to: "paid" },
  { from: "paid", to: "shipped" },
  { from: "pending", to: "cancelled" },
  { from: "paid", to: "cancelled" },
];

async function setStates(store, transitions) {
  const n = await store.read("data/entities/ENT-order.md");
  n.fm.attrs.states[0].transitions = transitions;
  await store.write(n);
}

test("a lifecycle a person wrote is not wiped when the code shows none", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [ent({ states: codeStates() })], { today: D });
  await setStates(store, asked);
  await reconcile(store, P, [ent({ states: codeStates() })], { today: D });
  const n = await store.read("data/entities/ENT-order.md");
  assert.deepEqual(n.fm.attrs.states[0].transitions, asked);
  // the code shows none of them: listed, so the findings register can ask
  const at = (n.fm.attrs.codeDiffers ?? []).map((c) => c.at);
  assert.ok(at.some((a) => a.startsWith("states[status].transitions")), JSON.stringify(n.fm.attrs.codeDiffers));
  // a second run changes nothing
  const r = await reconcile(store, P, [ent({ states: codeStates() })], { today: D });
  assert.equal(r.unchanged, 1);
  await done();
});

test("the same wipe under a ledger from before values were kept", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [ent({ states: codeStates() })], { today: D });
  // an older kbx wrote the ledger without values
  const lf = store.abs(`_meta/ledger/${P}.json`);
  const l = JSON.parse(await readFile(lf, "utf8"));
  for (const e of Object.values(l.nodes)) delete e.vals;
  await writeFile(lf, JSON.stringify(l), "utf8");
  await setStates(store, asked);
  await reconcile(store, P, [ent({ states: codeStates() })], { today: D });
  const n = await store.read("data/entities/ENT-order.md");
  assert.deepEqual(n.fm.attrs.states[0].transitions, asked);
  await done();
});

test("new facts from the code still arrive next to a person's values, and what nobody touched follows the code", async () => {
  const { store, done } = await kb();
  const fields = [{ name: "total", type: "Number" }, { name: "note", type: "String" }];
  await reconcile(store, P, [ent({ fields, states: codeStates(), framework: "mongoose" })], { today: D });
  await setStates(store, asked);
  // the code adds a field, drops one, finds one move and changes the framework
  const fields2 = [{ name: "total", type: "Number" }, { name: "cancelledAt", type: "Date" }];
  await reconcile(store, P, [ent({ fields: fields2, states: codeStates([{ from: "pending", to: "cancelled" }]), framework: "mongoose 8" })], { today: D });
  const n = await store.read("data/entities/ENT-order.md");
  assert.deepEqual(n.fm.attrs.fields, fields2); // nobody edited fields: the code's list, "note" gone
  assert.equal(n.fm.attrs.framework, "mongoose 8");
  assert.deepEqual(n.fm.attrs.states[0].transitions, asked); // the move the code found is one of the person's
  const at = n.fm.attrs.codeDiffers.map((c) => c.at);
  assert.ok(at.includes("states[status].transitions[pending->paid]"));
  assert.ok(!at.includes("states[status].transitions[pending->cancelled]"));
  await done();
});

test("what a person added to a list stays next to what the code added, and is listed; when the person drops it, the listing goes", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", auth: ["admin"] } })], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace("- admin", "- manager"));
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", auth: ["owner"] } })], { today: D });
  let n = await store.read("api/API-get-orders.md");
  assert.deepEqual(n.fm.attrs.auth, ["manager", "owner"]);
  assert.deepEqual(n.fm.attrs.codeDiffers.map((c) => [c.at, c.person, c.code]), [["auth", "[\"manager\",\"owner\"]", "[\"owner\"]"]]);
  // the person takes the code's list
  await edit(store, "api/API-get-orders.md", (s) => s.replace("    - manager\n", ""));
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", auth: ["owner"] } })], { today: D });
  n = await store.read("api/API-get-orders.md");
  assert.deepEqual(n.fm.attrs.auth, ["owner"]);
  assert.equal(n.fm.attrs.codeDiffers, undefined);
  await done();
});

test("a page a person wrote before the code existed keeps its values when the code arrives (a planned API)", async () => {
  const { store, done } = await kb();
  await store.write({
    fm: { id: "API-get-orders", type: "Endpoint", title: "GET /orders", status: "proposed", confidence: 1, origin: "human", tags: [], attrs: { method: "GET", path: "/orders", responses: [{ status: 200 }, { status: 404 }] }, edges: {}, evidence: { code: [], runtime: [], sources: [] }, updated: D },
    body: "# GET /orders\n",
  });
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", responses: [{ status: 200 }] } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.deepEqual(n.fm.attrs.responses, [{ status: 200 }, { status: 404 }]);
  assert.deepEqual(n.fm.attrs.codeDiffers.map((c) => c.at), ["responses[404]"]);
  await done();
});

test("a key another producer writes on the same page is still theirs", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", seen: 1 } })], { today: D });
  await reconcile(store, "discovery.other", [{ id: "API-get-orders", type: "Endpoint", title: "GET /orders", attrs: { seen: 5 } }], { today: D });
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", seen: 2 } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.attrs.seen, 2);
  assert.equal(n.fm.attrs.codeDiffers, undefined);
  await done();
});

test("a single value a person changed stays when the code changes it too, and the difference is listed", async () => {
  const { store, done } = await kb();
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", summary: "v1" } })], { today: D });
  await edit(store, "api/API-get-orders.md", (s) => s.replace("summary: v1", "summary: written by a person"));
  await reconcile(store, P, [api({ attrs: { method: "GET", path: "/orders", summary: "v2" } })], { today: D });
  const n = await store.read("api/API-get-orders.md");
  assert.equal(n.fm.attrs.summary, "written by a person");
  assert.deepEqual(n.fm.attrs.codeDiffers, [{ at: "summary", person: "written by a person", code: "v2", producer: P }]);
  await done();
});
