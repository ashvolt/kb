// Spec-first lifecycle on a real git repository with plain git (no host API):
// open CR → edit KB → submit → approve (+plan) → merge → start work → submit → merge → sync → accept.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, appendAutoBlock, reconcile } from "@kbx/spec";
import { Git, PlainGitHost, acceptCr, approveCr, contextPack, crChanges, planCr, kbPathInRepo, listCrs, loadKbAt, openCr, startWork, submitCr, submitWork, syncWork } from "../dist/index.js";

const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

async function repo() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-flow-"));
  const origin = path.join(root, "origin.git");
  const work = path.join(root, "app");
  sh(root, "init", "-q", "--bare", "-b", "main", origin);
  sh(root, "init", "-q", "-b", "main", work);
  sh(work, "config", "user.name", "Pat");
  sh(work, "config", "user.email", "pat@example.com");
  sh(work, "remote", "add", "origin", origin);
  await mkdir(path.join(work, "src"), { recursive: true });
  await writeFile(path.join(work, "src/orders.ts"), "router.get('/orders', list);\n");
  const store = new KbStore(path.join(work, "kb"));
  await reconcile(
    store,
    "discovery.static",
    [
      { id: "API-get-orders", type: "Endpoint", title: "GET /orders", attrs: { method: "GET", path: "/orders" }, evidence: { code: ["src/orders.ts#L1-L1"] } },
      { id: "PAGE-orders", type: "Page", title: "Orders Page", attrs: { route: "/orders" }, edges: { calls: ["API-get-orders"] } },
    ],
    { today: "2026-12-01" },
  );
  sh(work, "add", "-A");
  sh(work, "commit", "-q", "-m", "initial");
  const git = new Git(work);
  const f = { git, store, kbRel: await kbPathInRepo(git, store.root), repo: work, workDir: path.join(work, ".kbx"), host: async () => new PlainGitHost(git, path.join(work, ".kbx")), user: "Pat", today: "2026-12-05" };
  return { root, work, store, git, f, done: () => rm(root, { recursive: true, force: true }) };
}

const get = async (store, id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id);

test("CR lifecycle with plain git", async () => {
  const { work, store, git, f, done } = await repo();
  try {
    assert.equal(f.kbRel, "kb");
    // 1. open a CR: branch + CR node, committed
    const { id, branch } = await openCr(f, { title: "Export orders as CSV", requestedBy: "Sales", summary: "Sales needs order exports for the monthly report." });
    assert.equal(id, "CR-export-orders-as-csv");
    assert.equal(await git.currentBranch(), "cr/export-orders-as-csv");
    assert.equal(branch, "cr/export-orders-as-csv");
    await assert.rejects(submitCr(f, id), /no spec changes/);

    // 2. spec-first edits (as the studio would make them)
    await store.write({
      fm: { id: "REQ-export-csv", type: "Requirement", title: "Export orders as CSV", status: "draft", confidence: 1, origin: "human", tags: [], attrs: { priority: "must" }, edges: {}, evidence: { code: [], runtime: [], sources: [] } },
      body: "# Export orders as CSV\n\n## Summary\nManagers download the order list as CSV.\n",
    });
    await store.write({
      fm: { id: "AC-export-header", type: "AcceptanceCriteria", title: "CSV has a header row", status: "draft", confidence: 1, origin: "human", tags: [], attrs: { given: "orders exist", when: "I export", then: "row 1 is a header" }, edges: { part_of: ["REQ-export-csv"] }, evidence: { code: [], runtime: [], sources: [] } },
      body: "# CSV has a header row\n",
    });
    const page = await get(store, "PAGE-orders");
    await store.write({ ...page, fm: { ...page.fm, edges: { ...page.fm.edges, satisfies: ["REQ-export-csv"] } } });

    // 3. submit: changed nodes become proposed, CR lists them, review request "opened"
    const sub = await submitCr(f, id);
    assert.deepEqual(sub.changes.map((c) => c.id).sort(), ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    assert.deepEqual(sub.proposed.sort(), ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    assert.equal((await get(store, "PAGE-orders")).fm.status, "proposed");
    const cr = await get(store, id);
    assert.deepEqual(cr.fm.edges.changes, ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    assert.match(cr.body, /\[Orders Page\]\(\.\.\/\.\.\/ux\/pages\/PAGE-orders\.md\): satisfies: \+ REQ-export-csv/);
    assert.equal(sub.pr.state, "open");
    assert.match(await readFile(sub.pr.url, "utf8"), /Approve this pull request to approve the spec/);
    assert.equal(sh(work, "status", "--porcelain", "kb"), "", "everything committed");

    // editing after submit: approval must refuse until resubmitted
    const req = await get(store, "REQ-export-csv");
    await store.write({ ...req, fm: { ...req.fm, attrs: { priority: "should" } } });
    await assert.rejects(approveCr(f, id, { by: ["Lee"] }), /changed since/);
    await store.write(req);

    // 4. approve: statuses approved, base pinned, plan written
    const ap = await approveCr(f, id, { by: ["Lee"] });
    assert.deepEqual(ap.approvedBy, ["Lee"]);
    assert.deepEqual(ap.approved.sort(), ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    assert.equal((await get(store, "REQ-export-csv")).fm.status, "approved");
    const story = await get(store, "STORY-export-orders-as-csv-req-export-csv");
    assert.equal(story.fm.attrs.state, "backlog");
    assert.deepEqual(story.fm.edges.derived_from, [id, "REQ-export-csv"]);
    const approvedCr = await get(store, id);
    assert.equal(approvedCr.fm.status, "approved");
    assert.match(approvedCr.fm.attrs.baseRev, /^[0-9a-f]{40}$/);
    assert.deepEqual((await listCrs(f)).map((c) => [c.id, c.status, c.state, c.work]), [[id, "approved", "todo", { backlog: 1 }]]);

    // 5. merge the approved spec
    sh(work, "switch", "-q", "main");
    sh(work, "merge", "-q", "--no-ff", "-m", "merge CR", branch);
    assert.ok((await loadKbAt(git, "main", "kb")).nodes.some((n) => n.fm.id === "REQ-export-csv"));

    // later edits on main (another change, interview answers…) are not part of the approved CR
    await store.write({
      fm: { id: "TERM-sku", type: "Term", title: "SKU", status: "draft", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] } },
      body: "# SKU\n\n## Summary\nStock keeping unit.\n",
    });
    sh(work, "add", "-A");
    sh(work, "commit", "-q", "-m", "unrelated");
    const scoped = await crChanges(f, await get(store, id));
    assert.deepEqual(scoped.changes.map((c) => c.id).sort(), ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    const replan = await planCr(f, id);
    assert.ok(!replan.plan.stories.some((s) => s.id.includes("term-sku")), "re-plan stays in scope");

    // 6. start work: branch, states, context pack
    const sw = await startWork(f, story.fm.id);
    assert.equal(sw.branch, "work/story-export-orders-as-csv-req-export-csv");
    const pack = await readFile(sw.pack, "utf8");
    assert.match(pack, /Spec to satisfy/);
    assert.match(pack, /`REQ-export-csv`: Export orders as CSV/);
    assert.match(pack, /\*\*What changed:\*\* new in this change/);
    // `kbx work pack` uses the same base as start (the CR's baseRev), or an explicit one
    const again = await contextPack(f, story.fm.id);
    assert.equal(again.baseRev, approvedCr.fm.attrs.baseRev);
    assert.match(again.markdown, /\*\*What changed:\*\* new in this change/);
    const sinceMain = await contextPack(f, story.fm.id, { base: "main" });
    assert.doesNotMatch(sinceMain.markdown, /What changed/, "nothing changed since main (the CR is merged)");
    await assert.rejects(contextPack(f, story.fm.id, { base: "no-such-rev" }));
    assert.equal((await get(store, story.fm.id)).fm.attrs.state, "in-progress");
    assert.equal((await get(store, story.fm.id)).fm.attrs.assignee, "Pat");
    assert.equal((await get(store, "EPIC-export-orders-as-csv")).fm.attrs.state, "in-progress");
    assert.equal((await get(store, id)).fm.attrs.state, "in-progress");

    // 7. build, submit for review, merge
    await writeFile(path.join(work, "src/orders.ts"), "router.get('/orders', list);\nrouter.get('/orders/export', csv);\n");
    sh(work, "commit", "-qam", "csv export");
    const sw2 = await submitWork(f, story.fm.id);
    assert.equal((await get(store, story.fm.id)).fm.attrs.state, "in-review");
    assert.match(await readFile(sw2.pr.url, "utf8"), /CSV has a header row/);
    sh(work, "switch", "-q", "main");
    sh(work, "merge", "-q", "--no-ff", "-m", "merge story", sw.branch);

    // 8. sync: merged → done, rolled up to epic and CR
    const changes = await syncWork(f);
    const to = Object.fromEntries(changes.map((c) => [c.id, c.to]));
    assert.equal(to[story.fm.id], "done");
    assert.equal(to["EPIC-export-orders-as-csv"], "done");
    assert.equal(to[id], "done");
    assert.ok(Object.keys(to).some((x) => x.startsWith("TASK-")), "tasks of a merged story are done");
    assert.deepEqual(await syncWork(f), [], "second sync is quiet");

    // 9. accept: blocked until verification ran, then verified
    const blocked = await acceptCr(f, id);
    assert.deepEqual(blocked.verified, []);
    assert.deepEqual(blocked.blocked.map((b) => b.id), ["PAGE-orders"], "implementation nodes need a passing verify; business nodes do not");
    for (const nid of ["PAGE-orders"]) {
      const n = await get(store, nid);
      await store.write({ ...n, body: appendAutoBlock(n.body, "verification", "Verification", "✅ **code**: ok") });
    }
    const acc = await acceptCr(f, id);
    assert.deepEqual(acc.verified, ["AC-export-header", "PAGE-orders", "REQ-export-csv"]);
    assert.deepEqual(acc.humanOnly, ["AC-export-header", "REQ-export-csv"]);
    assert.equal((await get(store, "REQ-export-csv")).fm.status, "verified");
    assert.equal((await get(store, id)).fm.status, "verified");
    assert.ok(!existsSync(path.join(work, "kb/_meta/ledger/planner.json")), "plans are ledgered per CR");
    assert.ok(existsSync(path.join(work, "kb/_meta/ledger/planner.export-orders-as-csv.json")));
  } finally {
    await done();
  }
});
