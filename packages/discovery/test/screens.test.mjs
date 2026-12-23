// Names in business words for the screens and their parts (kbx book): checked, cached, people's own kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { Graph, loadBookData, screenModel } from "@kbx/docs";
import { checkScreenNames, screensPlugin, runDiscovery } from "../dist/index.js";

// the same dashboard as the screen model's own tests
const src = readFileSync(new URL("../../docs/test/screen.test.mjs", import.meta.url), "utf8");
const fixture = new Function(src.slice(src.indexOf("const n = ("), src.indexOf("const g = new Graph")) + "; return NODES;")();

async function app() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-screens-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", fixture.map((x) => ({ id: x.fm.id, type: x.fm.type, title: x.fm.title, attrs: x.fm.attrs, edges: x.fm.edges, evidence: { code: x.fm.evidence.code } })));
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

test("names are kept only for parts the screen has, short, and without code names or ids", () => {
  const m = screenModel(new Graph(fixture), "PAGE-dashboard");
  const r = checkScreenNames(
    'Here: {"screen": "Home.", "names": {"PAGE-dashboard#usage-card": "Usage this month", "PAGE-dashboard#waiting-card": "The documents that are waiting for you to sign them", "PAGE-dashboard#doc-table": "DocTable rows", "PAGE-x#y": "Extra"}}',
    m,
  );
  assert.deepEqual(r.names, { screen: "Home", "PAGE-dashboard#usage-card": "Usage this month" });
  assert.match(r.refused.join("\n"), /waiting-card: more than 6 words/);
  assert.match(r.refused.join("\n"), /doc-table: a code name/);
  assert.match(r.refused.join("\n"), /PAGE-x#y: not a part of this screen/);
  assert.deepEqual(checkScreenNames("nothing", m), { names: {}, refused: ["the answer is not JSON"] });
});

test("kbx book names each screen once; the model's names show, a person's rename wins", { timeout: 60_000 }, async () => {
  const { root, store, done } = await app();
  try {
    const prompts = [];
    const provider = {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async ({ system, prompt }) => {
        prompts.push({ system, prompt });
        if (!prompt.startsWith("Screen: Dashboard")) return '{"names": {}}';
        return prompts.filter((p) => p.prompt.startsWith("Screen: Dashboard")).length === 1
          ? '{"screen": "Home", "names": {"PAGE-dashboard#usage-card": "UsageCard"}}'
          : '{"names": {"PAGE-dashboard#usage-card": "Usage this month"}}';
      },
    };
    const router = { for: (t) => (t === "generate" ? provider : undefined) };
    const run = () => runDiscovery({ plugins: [screensPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router });
    await run();
    const dash = prompts.filter((p) => p.prompt.startsWith("Screen: Dashboard"));
    assert.equal(dash.length, 2, "a code name: asked once more");
    assert.match(dash[0].system, /business readers/);
    assert.match(dash[0].prompt, /- PAGE-dashboard#usage-card: Usage card \| built as: card, chart \| actions: Export CSV \(download\), Upgrade \(button\)/);
    assert.match(dash[1].prompt, /refused \(PAGE-dashboard#usage-card: a code name/);
    assert.equal(prompts.some((p) => p.prompt.startsWith("Screen: Menu")), false, "the menu is not named");
    const names = JSON.parse(await readFile(path.join(store.root, "_screens", "names.json"), "utf8"));
    assert.deepEqual(names["PAGE-dashboard"].names, { screen: "Home", "PAGE-dashboard#usage-card": "Usage this month" });

    // a person's rename wins over the model's
    await writeFile(path.join(store.root, "_screens", "PAGE-dashboard.json"), JSON.stringify({ rename: { "PAGE-dashboard#usage-card": "Plan usage" } }));
    const { nodes } = await store.loadAll();
    const book = await loadBookData(store.root);
    const m = screenModel(new Graph(nodes), "PAGE-dashboard", { data: book.screens });
    assert.equal(m.name, "Home");
    assert.equal(m.regions[0].regions.find((r) => r.id === "PAGE-dashboard#usage-card").name, "Plan usage");

    // nothing changed: no model call
    prompts.length = 0;
    await run();
    assert.equal(prompts.length, 0);
  } finally {
    await done();
  }
});
