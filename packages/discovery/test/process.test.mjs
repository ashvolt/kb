// Names in business words for the process diagrams' boxes (kbx book): checked, cached, people's own kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { Graph, loadBookData, processModel } from "@kbx/docs";
import { checkNames, processPlugin, runDiscovery } from "../dist/index.js";

// the same small shop as the process diagram's own tests
const src = readFileSync(new URL("../../docs/test/process.test.mjs", import.meta.url), "utf8");
const fixture = new Function(src.slice(src.indexOf("const n = ("), src.indexOf("const box =")) + "; return kb;")();

async function shop() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-process-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", fixture().map((x) => ({ id: x.fm.id, type: x.fm.type, title: x.fm.title, attrs: x.fm.attrs, edges: x.fm.edges, evidence: { code: x.fm.evidence.code } })));
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

test("names are kept only for boxes the diagram has, short and without code names", () => {
  const boxes = [{ id: "start", kind: "start" }, { id: "A_x", kind: "action" }, { id: "S_y", kind: "screen" }, { id: "E_z", kind: "system" }];
  const r = checkNames('Sure: {"names": {"A_x": "Asks to cancel the order.", "S_y": "The order page shown with all of its lines and the totals below", "E_z": "Calls POST /api/orders", "start": "Begin", "B_new": "Extra step"}}', boxes);
  assert.deepEqual(r.names, { A_x: "Asks to cancel the order" });
  assert.equal(r.refused.length, 4);
  assert.match(r.refused.join("\n"), /S_y: more than 8 words/);
  assert.match(r.refused.join("\n"), /E_z: .*code names/);
  assert.match(r.refused.join("\n"), /start: not a box/);
  assert.match(r.refused.join("\n"), /B_new: not a box/);
  assert.deepEqual(checkNames("no json", boxes), { names: {}, refused: ["the answer is not JSON"] });
});

test("kbx book names each feature's boxes once; the diagram uses them, the technical view keeps the code's", { timeout: 60_000 }, async () => {
  const { root, store, done } = await shop();
  try {
    const prompts = [];
    const answers = [
      '{"names": {"P_ACT_cancel": "Calls cancelOrder()", "E_ACT_cancel_API_cancel": "Records the cancellation"}}',
      '{"names": {"P_ACT_cancel": "Asks to cancel the order"}}',
    ];
    const provider = { name: "fake", isLocal: true, ping: async () => true, complete: async ({ system, prompt }) => (prompts.push({ system, prompt }), answers.shift() ?? '{"names": {}}') };
    const router = { for: (t) => (t === "generate" ? provider : undefined) };
    const run = () => runDiscovery({ plugins: [processPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router });
    await run();
    assert.equal(prompts.length, 2, "a code name: asked once more");
    assert.match(prompts[0].system, /Never write code names/);
    assert.match(prompts[0].prompt, /^Feature: Cancel an order/);
    assert.match(prompts[0].prompt, /- P_ACT_cancel \(action\): Cancel order \| page: Cancel/);
    assert.match(prompts[1].prompt, /refused \(P_ACT_cancel: .*cancelOrder/);
    const names = JSON.parse(await readFile(path.join(store.root, "_process", "names.json"), "utf8"));
    assert.deepEqual(names["FEAT-cancel"].names, { E_ACT_cancel_API_cancel: "Records the cancellation", P_ACT_cancel: "Asks to cancel the order" });
    assert.equal(names["FEAT-batch"], undefined, "no screen, no diagram");

    const { nodes } = await store.loadAll();
    const book = await loadBookData(store.root);
    const m = processModel(new Graph(nodes), "FEAT-cancel", { data: book.process });
    assert.equal(m.boxes.find((b) => b.id === "P_ACT_cancel").label, "Asks to cancel the order");
    const t = processModel(new Graph(nodes), "FEAT-cancel", { data: book.process, view: "technical" });
    assert.equal(t.boxes.find((b) => b.id === "A_ACT_cancel").label, "Clicks “Cancel order”");

    // nothing changed: no model call; without a model the names stay
    prompts.length = 0;
    await run();
    assert.equal(prompts.length, 0);
    await runDiscovery({ plugins: [processPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.equal(JSON.parse(await readFile(path.join(store.root, "_process", "names.json"), "utf8"))["FEAT-cancel"].names.P_ACT_cancel, "Asks to cancel the order");
  } finally {
    await done();
  }
});
