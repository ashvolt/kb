// Planner: KB diff, spec changes → epic/stories/tasks, idempotent re-planning, context packs.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, autoBlock, getAutoBlock, setAutoBlock } from "@kbx/spec";
import { applyPlan, buildContextPack, describeChange, diffKb, formatValue, narrateStories, planChanges, specChanges } from "../dist/index.js";

const fm = (id, type, title, extra = {}) => ({
  id,
  type,
  title,
  status: "verified",
  confidence: 1,
  origin: "human",
  tags: [],
  attrs: {},
  edges: {},
  evidence: { code: [], runtime: [], sources: [] },
  ...extra,
});
const node = (f, body = "") => ({ fm: f, body: `# ${f.title}\n\n## Summary\n${body}\n\n## Notes\n<!-- free text -->\n`, path: `x/${f.id}.md` });

function baseKb() {
  return [
    node(fm("CAP-orders", "Capability", "Order management")),
    node(fm("FEAT-export", "Feature", "Order export", { edges: { realizes: ["CAP-orders"], satisfies: ["REQ-export-csv"] } }), "Export orders."),
    node(fm("REQ-export-csv", "Requirement", "Export orders as CSV", { attrs: { priority: "should" } }), "Managers export the order list as CSV."),
    node(fm("AC-export-has-header", "AcceptanceCriteria", "CSV has a header row", { edges: { part_of: ["REQ-export-csv"] }, attrs: { given: "orders exist", when: "I export", then: "the first row is a header" } })),
    node(fm("PAGE-orders", "Page", "Orders Page", { attrs: { route: "/orders" }, edges: { implements: ["FEAT-export"] }, evidence: { code: ["src/Orders.tsx#L2-L3"], runtime: [], sources: [] } })),
    node(fm("API-get-export", "Endpoint", "GET /orders/export", { attrs: { method: "GET", path: "/orders/export" }, edges: { satisfies: ["REQ-export-csv"] }, evidence: { code: ["src/api.ts#L1-L1"], runtime: [], sources: [] } })),
    node(fm("TC-export", "TestCase", "export returns csv", { edges: { verifies: ["REQ-export-csv"] } })),
    node(fm("ENT-order", "Entity", "Order", { edges: { part_of: ["MOD-orders"] } })),
    node(fm("MOD-orders", "Module", "Orders")),
    node(fm("TERM-sku", "Term", "SKU"), "Stock keeping unit."),
  ];
}

function headKb() {
  const kb = baseKb().map((n) => structuredClone(n));
  const get = (id) => kb.find((n) => n.fm.id === id);
  // business change: CSV becomes a must, with a new acceptance criterion
  get("REQ-export-csv").fm.attrs.priority = "must";
  get("REQ-export-csv").fm.status = "approved";
  kb.push(node(fm("AC-export-dates-iso", "AcceptanceCriteria", "Dates are ISO 8601", { status: "approved", edges: { part_of: ["REQ-export-csv"] } })));
  // implementation change linked to the requirement
  get("API-get-export").fm.attrs.path = "/api/orders/export";
  // a brand-new feature nothing implements yet
  kb.push(node(fm("FEAT-bulk-cancel", "Feature", "Bulk cancel", { status: "approved", edges: { realizes: ["CAP-orders"] } }), "Cancel many orders at once."));
  // technical change with no business node
  get("ENT-order").fm.attrs.fields = [{ name: "exportedAt" }];
  // documentation only
  get("TERM-sku").body = get("TERM-sku").body.replace("Stock keeping unit.", "Stock keeping unit: one sellable item.");
  // tool output only: must not count as a spec edit
  get("PAGE-orders").body = get("PAGE-orders").body.replace("## Notes", `## Verification\n${autoBlock("verification", "✅ ok")}\n\n## Notes`);
  get("PAGE-orders").fm.confidence = 0.8;
  return kb;
}

test("diffKb separates spec edits from tool output and status changes", () => {
  const diff = diffKb(baseKb(), headKb());
  const by = Object.fromEntries(diff.changes.map((c) => [c.id, c]));
  assert.equal(by["PAGE-orders"].generatedOnly, true, "auto block + confidence only");
  assert.deepEqual(by["REQ-export-csv"].fields, [{ path: "attrs.priority", before: "should", after: "must" }]);
  assert.deepEqual(describeChange(by["REQ-export-csv"]), ["status: verified → approved", "priority: should → must"]);
  assert.equal(by["FEAT-bulk-cancel"].kind, "added");
  assert.deepEqual(describeChange(by["TERM-sku"]), ["text changed in “Summary”"]);
  // list fields: item-wise, named items matched by name
  const listChange = (path, before, after) => ({ id: "ENT-x", type: "Entity", title: "X", kind: "modified", status: {}, fields: [{ path, before, after }], sections: [], generatedOnly: false, statusOnly: false });
  assert.deepEqual(
    describeChange(listChange("attrs.fields", [{ name: "a", type: "String" }, { name: "b", type: "Number" }], [{ name: "a", type: "Date" }, { name: "reference", type: "String" }])),
    ["fields: + reference (String); − b (Number); ~ a (String) → a (Date)"],
  );
  assert.deepEqual(describeChange(listChange("attrs.tags", ["x", "y"], ["y", "x"])), ["tags: order changed"]);
  // attribute values for people (context packs): lists item by item, never JSON
  assert.equal(formatValue([{ name: "total", type: "Number" }, { name: "note", type: "String", required: true }]), "total (Number), note (String, required true)");
  assert.equal(formatValue(["a", "b"]), "a, b");
  assert.equal(formatValue([]), "—");
  assert.equal(formatValue("GET"), "GET");
  const spec = specChanges(diff).map((c) => c.id);
  assert.ok(!spec.includes("PAGE-orders"));
  assert.deepEqual(spec.sort(), ["AC-export-dates-iso", "API-get-export", "ENT-order", "FEAT-bulk-cancel", "REQ-export-csv", "TERM-sku"]);

  const statusOnly = baseKb();
  statusOnly[2].fm.status = "approved";
  assert.equal(specChanges(diffKb(baseKb(), statusOnly)).length, 0, "status-only changes are not spec edits");
});

test("planChanges: stories for business changes, tasks through the graph, tests last", () => {
  const head = headKb();
  const plan = planChanges({ nodes: head, changes: specChanges(diffKb(baseKb(), head)), key: "csv-must", title: "CSV export is a must" });
  assert.equal(plan.producer, "planner.csv-must");
  assert.deepEqual(plan.stories.map((s) => s.id), ["STORY-csv-must-feat-bulk-cancel", "STORY-csv-must-mod-orders", "STORY-csv-must-req-export-csv"]);

  const req = plan.stories.find((s) => s.id === "STORY-csv-must-req-export-csv");
  assert.equal(req.title, "Update “Export orders as CSV”");
  assert.deepEqual(req.edges.satisfies, ["REQ-export-csv"]);
  assert.deepEqual(req.edges.changes.sort(), ["AC-export-dates-iso", "API-get-export", "REQ-export-csv"]);
  assert.match(req.blocks.acceptance.content, /Given\*\* orders exist/);
  assert.match(req.blocks.acceptance.content, /Dates are ISO 8601/);
  assert.match(req.blocks["spec-changes"].content, /priority: should → must/);

  const tasks = plan.tasks.filter((t) => t.edges.part_of[0] === req.id);
  assert.deepEqual(
    tasks.map((t) => t.title),
    ["Update Endpoint “GET /orders/export”", "Adapt Page “Orders Page”", "Test “Export orders as CSV”"],
    "changed endpoint, page found via Feature → Requirement, then tests",
  );
  assert.match(tasks[0].blocks.summary.content, /path: \/orders\/export → \/api\/orders\/export/);
  assert.match(tasks[1].blocks.summary.content, /`src\/Orders\.tsx#L2-L3`/);
  assert.deepEqual(tasks[2].edges.depends_on, [tasks[0].id, tasks[1].id]);
  assert.deepEqual(tasks[2].edges.changes, ["AC-export-dates-iso", "AC-export-has-header", "TC-export"]);

  const bulk = plan.tasks.filter((t) => t.edges.part_of[0] === "STORY-csv-must-feat-bulk-cancel").map((t) => t.title);
  assert.deepEqual(bulk, ["Implement “Bulk cancel”", "Test “Bulk cancel”"]);
  assert.match(plan.warnings.join("\n"), /no acceptance criteria in the KB for FEAT-bulk-cancel/);
  assert.equal(plan.stories.find((s) => s.id === "STORY-csv-must-mod-orders").title, "Technical changes: Orders");
  assert.deepEqual(plan.docOnly.map((c) => c.id), ["TERM-sku"]);
  assert.deepEqual(plan.epic.edges.part_of, ["CAP-orders"]);
});

test("applyPlan: idempotent, new items start in backlog, board moves survive re-planning", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-planner-"));
  try {
    const store = new KbStore(root);
    const head = headKb();
    for (const n of head) await store.write({ fm: n.fm, body: n.body });
    const nodes = (await store.loadAll()).nodes;
    const mk = () => planChanges({ nodes, changes: specChanges(diffKb(baseKb(), head)), key: "csv-must", title: "CSV export is a must" });
    const r1 = await applyPlan(store, mk(), { today: "2026-12-01" });
    assert.equal(r1.created.length, 1 + 3 + 7, "epic, 3 stories, 3+2+2 tasks");
    let all = (await store.loadAll()).nodes;
    const story = all.find((n) => n.fm.id === "STORY-csv-must-req-export-csv");
    assert.equal(story.fm.attrs.state, "backlog");
    assert.equal(story.path, "delivery/stories/STORY-csv-must-req-export-csv.md");
    assert.match(getAutoBlock(story.body, "summary"), /\[Export orders as CSV\]\(\.\.\/\.\.\/requirements\/REQ-export-csv\.md\)/);

    await store.write({ ...story, fm: { ...story.fm, title: "CSV export (must)", attrs: { ...story.fm.attrs, state: "in-progress" } } });
    const r2 = await applyPlan(store, mk(), { today: "2026-12-02" });
    assert.equal(r2.created.length + r2.updated.length, 0, JSON.stringify(r2));
    all = (await store.loadAll()).nodes;
    const again = all.find((n) => n.fm.id === "STORY-csv-must-req-export-csv");
    assert.equal(again.fm.attrs.state, "in-progress");
    assert.equal(again.fm.title, "CSV export (must)");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("context pack: work item, parents, spec with what changed, neighbours, code", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-pack-"));
  try {
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src/api.ts"), "router.get('/orders/export', exportCsv);\nexport default router;\n");
    await writeFile(path.join(root, "src/Orders.tsx"), "import x from 'y';\nexport function Orders() {\n  return <button>Export CSV</button>;\n}\n");
    const head = headKb();
    const plan = planChanges({ nodes: head, changes: specChanges(diffKb(baseKb(), head)), key: "csv-must", title: "CSV export is a must" });
    const store = new KbStore(path.join(root, "kb"));
    for (const n of head) await store.write({ fm: n.fm, body: n.body, path: n.path });
    await applyPlan(store, plan);
    const nodes = (await store.loadAll()).nodes;

    const pack = await buildContextPack({ nodes, id: "TASK-csv-must-req-export-csv-api-get-export", repo: root, base: baseKb() });
    assert.deepEqual(pack.spec, ["API-get-export", "REQ-export-csv"]);
    assert.match(pack.markdown, /## Why \(parents\)\n\n### Story `STORY-csv-must-req-export-csv`/);
    assert.match(pack.markdown, /### Epic `EPIC-csv-must`/);
    assert.match(pack.markdown, /\*\*What changed:\*\* path: \/orders\/export → \/api\/orders\/export/);
    assert.match(pack.markdown, /\*\*What changed:\*\* status: verified → approved; priority: should → must/);
    assert.match(pack.markdown, /```ts\n1  router\.get\('\/orders\/export', exportCsv\);/);
    assert.ok(pack.related.includes("FEAT-export") && pack.related.includes("TC-export"));
    assert.ok(!pack.related.some((x) => x.startsWith("STORY-") || x.startsWith("TASK-")), "work items are not 'related'");
    assert.ok(!pack.markdown.includes("kbx:auto"), "markers stripped");
    assert.deepEqual(pack.files, ["src/api.ts"], "only the spec and its direct neighbours");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("narrateStories: grounded narrative block, stale-only rewrites, human edits kept", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-narrate-"));
  try {
    const store = new KbStore(root);
    const head = headKb();
    for (const n of head) await store.write({ fm: n.fm, body: n.body });
    const nodes = (await store.loadAll()).nodes;
    const mk = () => planChanges({ nodes, changes: specChanges(diffKb(baseKb(), head)), key: "csv-must", title: "CSV export is a must" });
    await applyPlan(store, mk(), { today: "2026-12-01" });

    const prompts = [];
    let reply = "Sure! Here is the story:\n\n```\nAs a manager, I want to export orders as CSV, so that I can report monthly.\n\nThe export is now required.\n```";
    const llm = { name: "fake", complete: async (r) => (prompts.push(r.prompt), reply) };
    const get = async (id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id);
    const S = "STORY-csv-must-req-export-csv";

    // 1. business stories narrated, technical one skipped; block comes first, preamble and fences stripped
    const r1 = await narrateStories({ store, llm });
    assert.deepEqual(r1.written.sort(), ["STORY-csv-must-feat-bulk-cancel", S]);
    assert.deepEqual(r1.kept.map((k) => k.id), ["STORY-csv-must-mod-orders"]);
    const story = await get(S);
    assert.ok(story.body.indexOf("## Story") < story.body.indexOf("## Summary"));
    assert.match(getAutoBlock(story.body, "narrative"), /^<!-- kbx:narrative inputs=[0-9a-f]+ out=[0-9a-f]+ -->\nAs a manager, I want to export orders as CSV, so that I can report monthly\.\n\nThe export is now required\.$/);
    const p = prompts.find((x) => x.includes("Story title: Update “Export orders as CSV”"));
    assert.match(p, /Acceptance criteria:\n[^]*- CSV has a header row: Given orders exist when I export then the first row is a header/);
    assert.doesNotMatch(p, /kbx verify|\*\*/, "tool boilerplate and emphasis are not facts");
    assert.doesNotMatch(p, /\]\(|<!--/, "links and markers stripped from the facts");

    // 2. nothing changed: no calls; re-planning keeps the narrative
    const calls = prompts.length;
    assert.deepEqual((await narrateStories({ store, llm })).current.length, 2);
    assert.equal(prompts.length, calls);
    const r2 = await applyPlan(store, mk(), { today: "2026-12-02" });
    assert.equal(r2.updated.length, 0);
    assert.match((await get(S)).body, /kbx:narrative inputs=/);

    // 3. inputs changed (as a re-plan would): only that story is rewritten
    const s3 = await get(S);
    await store.write({ ...s3, body: setAutoBlock(s3.body, "acceptance", "- Dates are ISO 8601") });
    reply = "As a manager, I want ISO dates in the export, so that tools can read them.";
    const r3 = await narrateStories({ store, llm });
    assert.deepEqual(r3.written, [S]);
    assert.match(getAutoBlock((await get(S)).body, "narrative"), /ISO dates/);

    // 4. a human edit inside the block is never overwritten, even with force
    const s4 = await get(S);
    await store.write({ ...s4, body: s4.body.replace("ISO dates in the export", "ISO 8601 dates in every export") });
    const r4 = await narrateStories({ store, llm, only: [S], force: true });
    assert.deepEqual(r4.kept, [{ id: S, why: "edited by hand" }]);
    assert.match((await get(S)).body, /ISO 8601 dates in every export/);

    // 5. unusable output fails that story only
    reply = "I cannot help with that.";
    const r5 = await narrateStories({ store, llm, only: ["EPIC-csv-must"], force: true });
    assert.deepEqual(r5.failed.map((f) => f.id), ["STORY-csv-must-feat-bulk-cancel"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
