// Figma import against a fake API (shape of GET /v1/files/:key and /v1/images/:key). No network.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile } from "@kbx/spec";
import { figmaKey, figmaPlugin, runDiscovery } from "../dist/index.js";

const FILE = {
  name: "Shop redesign",
  lastModified: "2026-12-01T10:00:00Z",
  version: "123",
  document: {
    id: "0:0",
    name: "Document",
    type: "DOCUMENT",
    children: [
      {
        id: "1:0",
        name: "Web",
        type: "CANVAS",
        children: [
          {
            id: "1:1",
            name: "Screens / Orders",
            type: "FRAME",
            absoluteBoundingBox: { width: 1440, height: 900 },
            children: [
              { id: "1:2", name: "Title", type: "TEXT", characters: "Your orders" },
              { id: "1:3", name: "Table", type: "INSTANCE", componentId: "9:1" },
              { id: "1:4", name: "Export", type: "INSTANCE", componentId: "9:3", interactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: "1:10", navigation: "NAVIGATE" }] }], children: [{ id: "1:5", name: "Label", type: "TEXT", characters: "Export  CSV" }] },
              { id: "1:6", name: "Hidden", type: "TEXT", characters: "draft note", visible: false },
            ],
          },
          {
            id: "1:9",
            name: "Checkout",
            type: "SECTION",
            children: [{ id: "1:10", name: "Order detail", type: "FRAME", transitionNodeID: "1:1", children: [{ id: "1:11", name: "Cancel", type: "INSTANCE", componentId: "9:2" }] }],
          },
        ],
      },
      { id: "2:0", name: "Components", type: "CANVAS", children: [{ id: "2:1", name: "Should not be a page", type: "FRAME", children: [] }] },
    ],
  },
  components: {
    "9:1": { name: "Order table", description: "Lists orders with status." },
    "9:2": { name: "Kind=Primary", componentSetId: "9:0" },
    "9:3": { name: "Kind=Secondary", componentSetId: "9:0" },
  },
  componentSets: { "9:0": { name: "Button", description: "" } },
};

function fakeFigma() {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, token: init.headers?.["X-Figma-Token"] });
    const json = (v) => ({ ok: true, status: 200, json: async () => v, text: async () => JSON.stringify(v), arrayBuffer: async () => new ArrayBuffer(0) });
    if (url === "https://api.figma.com/v1/files/AbC123") return json(FILE);
    if (url.startsWith("https://api.figma.com/v1/images/AbC123?")) return json({ images: { "1:1": "https://s3.example/orders.png", "1:10": null } });
    if (url === "https://s3.example/orders.png") return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer, json: async () => ({}), text: async () => "" };
    return { ok: false, status: 404, text: async () => "not found", json: async () => ({}) };
  };
  return { calls, fetch };
}

test("figma keys from URLs", () => {
  assert.equal(figmaKey("https://www.figma.com/design/AbC123/Shop-redesign?node-id=1-1"), "AbC123");
  assert.equal(figmaKey("https://www.figma.com/file/XyZ/Old"), "XyZ");
  assert.equal(figmaKey(" AbC123 "), "AbC123");
});

test("figma: screens, components, renders and navigation; code nodes linked, not duplicated", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-figma-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    // a component found in the code, verified: the design attaches to it
    await reconcile(store, "discovery.static", [{ id: "CMP-order-table", type: "Component", title: "OrderTable", status: "verified" }]);
    const cmp = (await store.loadAll()).nodes[0];
    await store.write({ ...cmp, fm: { ...cmp.fm, status: "verified" } });

    const { calls, fetch } = fakeFigma();
    const options = { figma: { files: "https://www.figma.com/design/AbC123/Shop", images: true, fetch, env: { FIGMA_TOKEN: "tok" } } };
    const run = () => runDiscovery({ plugins: [figmaPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options });
    const [r] = await run();
    assert.deepEqual(r.result.stats, { files: 1, screens: 2, components: 2, images: 1 });

    const byId = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    assert.deepEqual([...byId.keys()].sort(), ["CMP-button", "CMP-order-table", "PAGE-order-detail", "PAGE-orders", "SRC-figma-shop-redesign"]);
    const orders = byId.get("PAGE-orders");
    assert.equal(orders.fm.status, "proposed");
    assert.equal(orders.fm.attrs.figma, "https://www.figma.com/design/AbC123?node-id=1-1");
    assert.deepEqual(orders.fm.edges, { navigates_to: ["PAGE-order-detail"], renders: ["CMP-button", "CMP-order-table"], sourced_from: ["SRC-figma-shop-redesign"] });
    const design = getAutoBlock(orders.body, "design");
    assert.match(design, /In Figma: \[Web\]\(https:\/\/www\.figma\.com\/design\/AbC123\?node-id=1-1\) · 1440×900/);
    assert.match(design, /!\[Orders\]\(\.\.\/\.\.\/_assets\/discovery\.figma\/AbC123\/PAGE-orders\.png\)/);
    assert.match(design, /\*\*Components:\*\* \[Button\]\(\.\.\/\.\.\/ux\/components\/CMP-button\.md\), \[OrderTable\]\(\.\.\/\.\.\/ux\/components\/CMP-order-table\.md\)/);
    assert.match(design, /- Your orders\n- Export CSV$/);
    assert.doesNotMatch(design, /draft note/);
    assert.deepEqual(byId.get("PAGE-order-detail").fm.edges.navigates_to, ["PAGE-orders"], "prototype link (transitionNodeID)");

    // the code's component: linked to its design, still verified, title kept
    const table = byId.get("CMP-order-table");
    assert.equal(table.fm.status, "verified");
    assert.equal(table.fm.title, "OrderTable");
    assert.deepEqual(table.fm.edges.sourced_from, ["SRC-figma-shop-redesign"]);
    assert.match(getAutoBlock(table.body, "design"), /node-id=9-1/);
    assert.equal(getAutoBlock(byId.get("CMP-button").body, "design"), "In Figma: [Button](https://www.figma.com/design/AbC123?node-id=9-0)");

    // the screenshot is in the KB; the token went to Figma only, never to the image host
    assert.deepEqual([...(await readFile(store.abs("_assets/discovery.figma/AbC123/PAGE-orders.png")))], [137, 80, 78, 71]);
    assert.deepEqual(calls.map((c) => [new URL(c.url).host, c.token]), [["api.figma.com", "tok"], ["api.figma.com", "tok"], ["s3.example", undefined]]);

    // rerun on the same file: nothing changes
    const [r2] = await run();
    assert.deepEqual([r2.report.created.length, r2.report.updated.length], [0, 0]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("figma: clear errors without a file or token", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-figma-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    const go = (figma) => runDiscovery({ plugins: [figmaPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: { figma } });
    await assert.rejects(go({ env: {} }), /discovery\.options\.figma\.files/);
    await assert.rejects(go({ files: "AbC123", env: {} }), /FIGMA_TOKEN/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
