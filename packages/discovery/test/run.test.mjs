// Running several plugins: one failing must not lose what the others found, nor stale its own nodes.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { definePlugin, runDiscovery } from "../dist/index.js";

const emitting = (id, nodeId, title) =>
  definePlugin({ id, mode: "brownfield", description: id, discover: async () => ({ drafts: [{ id: nodeId, type: "Endpoint", title, attrs: { method: "GET", path: `/${title}` } }], warnings: [] }) });

test("runDiscovery: a failing plugin is reported, the others still reconcile, its nodes do not go stale", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-run-"));
  try {
    const kb = new KbStore(path.join(root, "kb"));
    const base = { repo: root, kb, workDir: path.join(root, ".kbx") };
    await runDiscovery({ ...base, plugins: [emitting("test.a", "API-get-a", "a"), emitting("test.b", "API-get-b", "b")] });

    let fail = true;
    const flaky = definePlugin({
      id: "test.b",
      mode: "brownfield",
      description: "b",
      discover: async () => {
        if (fail) throw new Error("test.b needs a browser");
        return { drafts: [], warnings: [] };
      },
    });
    const errors = [];
    const runs = await runDiscovery({ ...base, plugins: [flaky, emitting("test.a", "API-get-a", "a2")], onError: (p, e) => errors.push(`${p.id}: ${e.message}`) });
    assert.deepEqual(errors, ["test.b: test.b needs a browser"]);
    assert.deepEqual(runs.map((r) => r.plugin.id), ["test.a"], "the other plugin still ran");
    const { nodes } = await kb.loadAll();
    assert.equal(nodes.find((n) => n.fm.id === "API-get-a").fm.attrs.path, "/a2", "the other plugin reconciled");
    assert.equal(nodes.find((n) => n.fm.id === "API-get-b").fm.status, "draft", "a failed run is not evidence that its nodes are gone");

    // without onError the failure still stops the run (the agent's checks rely on it)
    await assert.rejects(runDiscovery({ ...base, plugins: [flaky] }), /needs a browser/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
