import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { citedFiles, driftOf, makePin, pinLabel, readPin, writePin, PIN_FILE } from "../dist/index.js";

const node = (id, code, status = "draft") => ({ path: `x/${id}.md`, body: "", fm: { id, type: "Endpoint", title: id, status, evidence: { code }, edges: {}, attrs: {} } });

test("the app pin: commit, files the live pages cite, byte-identical on a rerun; drift names changed and gone files and the pages citing them", async () => {
  const repo = mkdtempSync(path.join(tmpdir(), "kbx-pin-"));
  const kb = path.join(repo, "kb");
  const git = (...a) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: repo, encoding: "utf8" });
  try {
    mkdirSync(path.join(repo, "src"));
    writeFileSync(path.join(repo, "src/a.ts"), "export const a = 1;\r\n");
    writeFileSync(path.join(repo, "src/b.ts"), "export const b = 2;\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "one");
    const nodes = [node("API-a", ["src/a.ts#L1"]), node("API-b", ["src/b.ts#L1-L2"]), node("API-old", ["src/gone.ts"], "stale")];
    assert.deepEqual(citedFiles(nodes), ["src/a.ts", "src/b.ts"]);
    const pin = await makePin(nodes, repo);
    assert.match(pin.commit, /^[0-9a-f]{40}$/);
    assert.equal(pin.dirty, undefined);
    assert.equal(await writePin(kb, pin), true);
    const text = readFileSync(path.join(kb, PIN_FILE), "utf8");
    assert.equal(await writePin(kb, await makePin(nodes, repo)), false, "unchanged code: not written again");
    assert.equal(readFileSync(path.join(kb, PIN_FILE), "utf8"), text);
    assert.doesNotMatch(text, /20\d\d-\d\d-\d\d/, "no date in the pin");
    assert.equal(pinLabel(await readPin(kb)), `commit ${pin.commit.slice(0, 10)}`);

    // a KB file in the same repository does not make the code dirty; a cited file does
    writeFileSync(path.join(repo, "kb/page.md"), "x");
    assert.equal((await makePin(nodes, repo)).dirty, undefined);
    writeFileSync(path.join(repo, "src/b.ts"), "export const b = 3;\n");
    const dirty = await makePin(nodes, repo);
    assert.equal(dirty.dirty, true);
    assert.match(pinLabel(dirty), /with changes not committed/);

    rmSync(path.join(repo, "src/a.ts"));
    const d = await driftOf(pin, nodes, repo);
    assert.deepEqual([d.changed, d.missing, d.nodes, d.noPin], [["src/b.ts"], ["src/a.ts"], ["API-a", "API-b"], false]);
    assert.equal((await driftOf(undefined, nodes, repo)).noPin, true);
    // line ends do not count as a change
    writeFileSync(path.join(repo, "src/a.ts"), "export const a = 1;\n");
    assert.deepEqual((await driftOf(pin, nodes, repo)).missing, []);
    assert.deepEqual((await driftOf(pin, nodes, repo)).changed, ["src/b.ts"]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
