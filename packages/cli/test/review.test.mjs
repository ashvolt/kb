// Review queue in the terminal and next-step suggestions.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { applyReview, reviewHint, reviewQueues } from "../dist/review.js";
import { suggestNext } from "../dist/next.js";

const node = (id, type, title, status, o = {}) => ({
  fm: { id, type, title, status, confidence: 1, origin: o.origin ?? "human", tags: [], attrs: o.attrs ?? {}, edges: o.edges ?? {}, evidence: { code: [], runtime: [], sources: [] } },
  body: `# ${title}\n\n## Summary\n${title} does things. More.\n`,
});

test("review: queues, actions, globs, change-request scope", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-review-"));
  try {
    const store = new KbStore(root);
    for (const n of [
      node("FEAT-cancel", "Feature", "Cancel an order", "proposed", { origin: "discovery.features" }),
      node("FEAT-export", "Feature", "Export orders", "proposed"),
      node("FEAT-refund", "Feature", "Refund an order", "proposed"),
      node("CR-refunds", "CR", "Refunds", "proposed", { attrs: { state: "backlog" }, edges: { changes: ["FEAT-refund"] } }),
      node("STORY-x", "Story", "A story", "proposed", { attrs: { state: "backlog" } }),
      node("PAGE-orders", "Page", "Orders", "changed", { attrs: { route: "/orders" } }),
      node("PAGE-old", "Page", "Old", "stale", { attrs: { route: "/old" } }),
      node("PAGE-new", "Page", "New", "draft", { attrs: { route: "/new" } }),
    ])
      await store.write(n);

    const { nodes } = await store.loadAll();
    const q = Object.fromEntries(reviewQueues(nodes).map((x) => [x.status, x.nodes.map((n) => n.fm.id)]));
    assert.deepEqual(q.proposed, ["FEAT-cancel", "FEAT-export", "FEAT-refund"], "work items and CRs are not in the queue");
    assert.equal(q.draft, undefined, "drafts only on request");
    assert.deepEqual(reviewQueues(nodes, { drafts: true }).find((x) => x.status === "draft").nodes.map((n) => n.fm.id), ["PAGE-new"]);
    assert.equal(reviewHint(nodes), "Review queue: 3 proposed · 1 changed in code · 1 not found any more → kbx review (or kbx studio)");

    // a glob takes what the action applies to; a CR's page is left to the CR, and said so
    const r1 = await applyReview(store, "approve", ["feat-*"], { today: "2026-12-06" });
    assert.deepEqual(r1.done.map((d) => d.id), ["FEAT-cancel", "FEAT-export"]);
    assert.deepEqual(r1.skipped, [{ id: "FEAT-refund", reason: "part of CR-refunds: decide it with the change request (kbx cr approve CR-refunds)" }]);
    const cancel = (await store.loadAll()).nodes.find((n) => n.fm.id === "FEAT-cancel");
    assert.equal(cancel.fm.status, "approved");
    assert.equal(cancel.fm.updated, "2026-12-06");

    // explicit ids that do not fit are reported; work items point to their commands
    const r2 = await applyReview(store, "verify", ["PAGE-orders", "FEAT-export", "STORY-x", "NOPE-1"]);
    assert.deepEqual(r2.done.map((d) => [d.id, d.from, d.to]), [["PAGE-orders", "changed", "verified"]]);
    assert.deepEqual(r2.skipped.map((s) => s.id), ["FEAT-export", "STORY-x", "NOPE-1"]);
    assert.match(r2.skipped[0].reason, /is approved; "verify" applies to changed \/ needs-review \/ stale \/ draft/);
    assert.match(r2.skipped[1].reason, /work item: use kbx work/);

    const r3 = await applyReview(store, "deprecate", ["PAGE-*"]);
    assert.deepEqual(r3.done.map((d) => d.id), ["PAGE-old"]);
    assert.deepEqual(r3.skipped, [], "globs stay quiet about pages the action does not apply to");
    await assert.rejects(applyReview(store, "bless", ["FEAT-x"]), /unknown review action/);
    assert.equal(reviewHint((await store.loadAll()).nodes), "Review queue: 1 proposed → kbx review (or kbx studio)");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("next steps: empty KB, then review / interview / change requests", () => {
  const empty = suggestNext({ nodes: [node("PRD-shop", "Product", "Shop", "draft")], openQuestions: 3, git: true });
  assert.deepEqual(empty.map((s) => s.cmd), ["kbx map", "kbx ask <files…>", "kbx ask"]);

  const nodes = [node("PRD-shop", "Product", "Shop", "draft"), node("FEAT-a", "Feature", "A", "proposed"), node("CR-x", "CR", "X", "approved")];
  assert.deepEqual(
    suggestNext({ nodes, openQuestions: 2, git: true }).map((s) => [s.cmd, s.why]),
    [
      ["kbx review", "1 page(s) wait for a decision"],
      ["kbx ask", "2 question(s) about what the KB is missing"],
      ["kbx status", "where each step stands and what to run next"],
      ["kbx studio", "read and edit the KB, composed documents, board and graph"],
      ["kbx cr list", "1 change request(s) in progress"],
    ],
  );
  assert.deepEqual(suggestNext({ nodes: nodes.slice(0, 2), openQuestions: 0, git: false }).map((s) => s.cmd), ["kbx review", "kbx status", "kbx studio"]);
  // a KB that git ignores comes first, and change requests are not suggested
  assert.deepEqual(suggestNext({ nodes: nodes.slice(0, 2), openQuestions: 0, git: true, kbIgnored: "kb" }).map((s) => s.cmd), ["edit .gitignore", "kbx review", "kbx status", "kbx studio"]);
  assert.equal(suggestNext({ nodes: [], openQuestions: 0, git: true, kbIgnored: "kb" })[0].cmd, "edit .gitignore");
});
