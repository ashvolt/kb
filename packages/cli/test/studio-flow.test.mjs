// The studio's change-request bridge on a real git repository (plain git, no host API).
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { Git, PlainGitHost, kbPathInRepo } from "@kbx/flow";
import { studioFlow } from "../dist/studio-flow.js";

const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
const fm = (id, type, title, extra = {}) => ({ id, type, title, status: "approved", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] }, ...extra });

test("studio flow: CRs on other branches, diff, plan preview, actions", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-studio-flow-"));
  try {
    sh(root, "init", "-q", "-b", "main");
    sh(root, "config", "user.name", "Pat");
    sh(root, "config", "user.email", "pat@example.com");
    const store = new KbStore(path.join(root, "kb"));
    await store.write({ fm: fm("REQ-export", "Requirement", "Export orders"), body: "# Export orders\n\n## Summary\nManagers export orders.\n" });
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "init");
    const git = new Git(root);
    const f = { git, store, kbRel: await kbPathInRepo(git, store.root), repo: root, workDir: path.join(root, ".kbx"), host: async () => new PlainGitHost(git, path.join(root, ".kbx")), user: "Pat", today: "2026-12-05" };
    sh(root, "config", "core.excludesFile", "");
    await import("node:fs/promises").then((fs) => fs.writeFile(path.join(root, ".gitignore"), ".kbx/\n"));
    sh(root, "add", "-A");
    sh(root, "commit", "-q", "-m", "ignore");
    const flow = studioFlow(f);

    const { id } = await flow.open({ title: "CSV dates", summary: "ISO dates please" });
    assert.equal(id, "CR-csv-dates");
    let d = await flow.detail(id);
    assert.deepEqual(d.actions, ["submit"]);
    assert.equal(d.reviewedVersion, null);

    // edit the spec on the CR branch
    const req = (await store.loadAll()).nodes.find((n) => n.fm.id === "REQ-export");
    await store.write({ ...req, body: "# Export orders\n\n## Summary\nManagers export orders with ISO 8601 dates.\n" });
    sh(root, "commit", "-qam", "edit");
    d = await flow.detail(id);
    assert.equal(d.changes.length, 1);
    assert.deepEqual(d.changes[0].sections.map((s) => [s.heading, s.before.trim(), s.after.trim()]), [["Summary", "Managers export orders.", "Managers export orders with ISO 8601 dates."]]);
    assert.ok(d.work.length >= 2 && d.work.every((w) => !w.planned), "plan preview before approval");
    assert.equal(d.work[0].type, "Epic");

    const s = await flow.submit(id);
    assert.match(s.message, /Submitted 1 spec change/);
    d = await flow.detail(id);
    assert.equal(d.reviewedVersion, true);
    assert.deepEqual(d.actions, ["submit", "approve"]);

    // from main, the CR is still listed (read from its branch) and offers a switch
    sh(root, "switch", "-q", "main");
    const list = await flow.list();
    assert.deepEqual(list.map((c) => [c.id, c.status]), [[id, "proposed"]]);
    d = await flow.detail(id);
    assert.deepEqual(d.actions, ["switch"]);
    assert.equal(d.changes.length, 1, "diff computed from the branch snapshot");
    await flow.switchTo(id);
    assert.equal(await git.currentBranch(), "cr/csv-dates");

    const a = await flow.approve(id, ["Ann"]);
    assert.match(a.message, /Approved by Ann\. Planned 1 story/);
    d = await flow.detail(id);
    assert.equal(d.status, "approved");
    assert.ok(d.work.every((w) => w.planned && w.state));
    assert.deepEqual(d.actions, ["plan"]);
    assert.equal(sh(root, "status", "--porcelain"), "");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
