import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { makePin, writePin } from "@kbx/spec";
import { changesMadeMarkdown, criterionId, parseCriteria, planWriteBack, section, testsNaming, withChangesMade } from "../dist/index.js";

const node = (id, type, o = {}) => ({ path: `x/${id}.md`, body: o.body ?? `# ${id}\n`, fm: { id, type, title: o.title ?? id, status: o.status ?? "approved", confidence: 1, origin: "human", tags: [], attrs: o.attrs ?? {}, edges: o.edges ?? {}, evidence: { code: o.code ?? [], runtime: [], sources: [] } } });

test("acceptance criteria lines: key, given/when/then, the ids they check; the section without kbx's comments", () => {
  const body = `# CR\n\n## Asked\n<!-- help -->\nCancel until shipped.\n\n## Acceptance criteria\n<!-- - AC-9: not this one -->\n- AC-1: Given a pending order, when the customer cancels it, then it is cancelled [RULE-a, API-b]\n* **AC-2**. A shipped order is refused.\n- not a criterion\n\n## To be\nx\n`;
  assert.equal(section(body, "Asked"), "Cancel until shipped.");
  const c = parseCriteria(body);
  assert.deepEqual(c, [
    { key: "AC-1", text: "Given a pending order, when the customer cancels it, then it is cancelled", given: "a pending order", when: "the customer cancels it", then: "it is cancelled", targets: ["RULE-a", "API-b"] },
    { key: "AC-2", text: "A shipped order is refused.", then: "A shipped order is refused", targets: [] },
  ]);
  assert.equal(criterionId("CR-cancel-before-ship", "AC-2"), "AC-cancel-before-ship-2");
});

test("tests naming a criterion: its id anywhere; its short key [AC-n] or a range [AC-1..3] only in files the change touched", async () => {
  const repo = mkdtempSync(path.join(tmpdir(), "kbx-wb-"));
  try {
    mkdirSync(path.join(repo, "test"));
    mkdirSync(path.join(repo, "node_modules/x"), { recursive: true });
    writeFileSync(path.join(repo, "test/new.test.ts"), "it('cancels [AC-1]', f);\nit('all three [AC-1..3]', f);\n");
    writeFileSync(path.join(repo, "test/old.test.ts"), "it('an older change [AC-1]', f);\nit('by id AC-cr-x-2', f);\n");
    writeFileSync(path.join(repo, "node_modules/x/a.test.js"), "[AC-1]");
    writeFileSync(path.join(repo, "src.ts"), "// [AC-1]");
    const m = await testsNaming(repo, [{ id: "AC-cr-x-1", key: "AC-1" }, { id: "AC-cr-x-2", key: "AC-2" }, { id: "AC-cr-x-4", key: "AC-4" }], new Set(["test/new.test.ts"]));
    assert.deepEqual(m.get("AC-cr-x-1"), ["test/new.test.ts#L1", "test/new.test.ts#L2"]);
    assert.deepEqual(m.get("AC-cr-x-2"), ["test/new.test.ts#L2", "test/old.test.ts#L2"]);
    assert.deepEqual(m.get("AC-cr-x-4"), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the write-back plan: what is written, what to check, what blocks (code that changed since it was read cannot be forced)", async () => {
  const repo = mkdtempSync(path.join(tmpdir(), "kbx-wb-"));
  const kb = path.join(repo, "kb");
  try {
    mkdirSync(path.join(repo, "src"));
    writeFileSync(path.join(repo, "src/orders.ts"), "post cancel\n");
    const cr = node("CR-x", "CR", { attrs: { state: "done" }, edges: { changes: ["API-cancel", "API-planned", "AC-x-1", "AC-x-2", "ENT-order"] } });
    const head = [
      cr,
      node("FEAT-orders", "Feature"),
      node("API-cancel", "Endpoint", { code: ["src/orders.ts#L1"], edges: { implements: ["FEAT-orders"], writes: ["ENT-order"] } }),
      node("API-delete", "Endpoint", { status: "draft", code: ["src/orders.ts#L1"], edges: { writes: ["ENT-order"] } }),
      node("API-planned", "Endpoint"),
      node("ENT-order", "Entity", { code: ["src/orders.ts#L1"], attrs: { codeDiffers: [{ at: "states[shipped]", person: "shipped", code: "not in the code" }] } }),
      node("AC-x-1", "AcceptanceCriteria", { attrs: { key: "AC-1" }, edges: { verifies: ["FEAT-orders"] } }),
      node("AC-x-2", "AcceptanceCriteria", { attrs: { key: "AC-2" } }),
      node("STORY-x", "Story", { status: "draft", attrs: { state: "in-review" }, edges: { derived_from: ["CR-x"] } }),
      node("TASK-x", "Task", { status: "draft", attrs: { state: "todo" }, edges: { part_of: ["STORY-x"] } }),
    ];
    mkdirSync(path.join(repo, "test"));
    writeFileSync(path.join(repo, "test/c.test.ts"), "it('x [AC-1]')\n");
    const plan = await planWriteBack({ cr, changes: [], head, repo, kbRoot: kb, touchedFiles: ["test/c.test.ts"] });
    assert.deepEqual(plan.blocks.map((b) => [b.id, b.what.split(" (")[0].split(":")[0], b.forceable]), [
      ["API-planned", "the code does not show it yet", true],
      ["ENT-order", "1 value(s) written on the page differ from the code", true],
      ["AC-x-2", "no test names AC-2", true],
    ]);
    assert.deepEqual(plan.anchors, ["FEAT-orders"]);
    assert.deepEqual(plan.work, ["STORY-x", "TASK-x"]);
    assert.deepEqual(plan.tests.get("AC-x-1"), ["test/c.test.ts#L1"]);
    assert.deepEqual(plan.proposed.map((p) => p.id), ["API-delete"]);
    // the code of a page of the change moved since the pin: not forceable
    await writePin(kb, await makePin(head, repo));
    writeFileSync(path.join(repo, "src/orders.ts"), "post cancel, changed\n");
    const again = await planWriteBack({ cr, changes: [], head, repo, kbRoot: kb, touchedFiles: [] });
    const d = again.blocks.find((b) => !b.forceable);
    assert.match(d.what, /changed since it was last read \(src\/orders\.ts\): run kbx map/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("What was asked and changes made: newest first, once per CR, under its own heading", () => {
  const e = [
    { cr: "CR-a", title: "First", at: "2027-01-01", commit: "abcdef1234567890", asked: "Line one\nline two" },
    { cr: "CR-b", title: "Second", at: "2027-02-01" },
  ];
  assert.equal(changesMadeMarkdown(e), "- **Second** (`CR-b`, accepted 2027-02-01)\n- **First** (`CR-a`, accepted 2027-01-01, commit `abcdef1234`)\n  Asked: Line one line two");
  const body = withChangesMade("# F\n\nText.\n\n## Notes\nmine\n", e);
  assert.match(body, /Text\.\n\n## What was asked and changes made\n<!-- kbx:auto:changes-made -->[\s\S]*<!-- \/kbx:auto:changes-made -->\n\n## Notes\nmine/);
  assert.equal(withChangesMade(body, e), body);
});
