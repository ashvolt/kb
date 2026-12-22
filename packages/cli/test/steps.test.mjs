// The step commands (connect, map, watch, group, ask, book) and kbx status. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { lastRuns, nextStep, stepStatus, stepsOfRun } from "../dist/steps-cmds.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = path.resolve(HERE, "../../../examples/sample-app");
const BIN = path.resolve(HERE, "../dist/bin.js");
const run = promisify(execFile);

const node = (id, type, status = "draft") => ({ fm: { id, type, title: id, status, edges: {}, evidence: {} }, body: "", path: `${id}.md` });

test("steps: older commands count for the step they belong to", () => {
  assert.deepEqual(stepsOfRun({ command: "discover", args: ["discover"] }), ["map"]);
  assert.deepEqual(stepsOfRun({ command: "discover", args: ["discover", "-p", "static", "services", "--no-docs"] }), ["map"]);
  assert.deepEqual(stepsOfRun({ command: "discover", args: ["--llm", "kiro", "discover", "-p", "features"] }), ["group"]);
  assert.deepEqual(stepsOfRun({ command: "discover", args: ["discover", "--no-scan", "--enrich", "--no-docs"] }), ["book"]);
  assert.deepEqual(stepsOfRun({ command: "discover", args: ["discover", "-p", "docs"] }), ["book"]);
  assert.deepEqual(stepsOfRun({ command: "record", args: ["watch", "--auto"] }), ["watch", "group"]);
  assert.deepEqual(stepsOfRun({ command: "record", args: ["record", "x", "--no-recheck"] }), ["watch"]);
  assert.deepEqual(stepsOfRun({ command: "record", args: ["record", "--list"] }), []);
  assert.deepEqual(stepsOfRun({ command: "interview", args: ["interview", "--list"] }), []);
  assert.deepEqual(stepsOfRun({ command: "intake", args: ["intake", "a.md"] }), ["ask"]);
  assert.deepEqual(stepsOfRun({ command: "ls", args: ["ls"] }), []);
  const last = lastRuns([
    { at: "2026-12-20T10:00:00Z", command: "verify", args: ["verify"], exit: 0 },
    { at: "2026-12-21T10:00:00Z", command: "verify", args: ["verify"], exit: 1 },
    { at: "2026-12-19T10:00:00Z", command: "discover", args: ["discover"], exit: 0 },
  ]);
  assert.equal(last.get("verify")?.toISOString(), "2026-12-20T10:00:00.000Z", "a failed run does not count");
  assert.equal(last.get("map")?.toISOString(), "2026-12-19T10:00:00.000Z");
});

test("status: each step from what the KB holds, and the next command", () => {
  const base = { connected: true, runs: new Map(), sessions: [], openQuestions: 0, docsWritten: false };
  assert.equal(nextStep(stepStatus({ ...base, connected: false, nodes: [] })).next, "kbx connect");
  assert.equal(nextStep(stepStatus({ ...base, nodes: [] })).next, "kbx map");

  const mapped = [node("PG-a", "Page"), node("API-a", "Endpoint")];
  // a big app without modules: group them first, or the walk covers only part of it
  const many = [...Array.from({ length: 41 }, (_, i) => node(`PG-${i}`, "Page")), node("API-a", "Endpoint")];
  assert.equal(nextStep(stepStatus({ ...base, nodes: many })).next, "kbx group --only features modules");
  assert.equal(nextStep(stepStatus({ ...base, nodes: [...many, node("MOD-a", "Module")] })).next, "kbx watch --auto");
  assert.equal(nextStep(stepStatus({ ...base, nodes: many, walkPages: 100 })).next, "kbx watch --auto");
  assert.equal(nextStep(stepStatus({ ...base, nodes: mapped, pagesToWalk: 3 })).next, "kbx watch --auto");
  const walked = { ...base, nodes: mapped, sessions: [{ mode: "auto" }], pagesToWalk: 0 };
  assert.equal(nextStep(stepStatus(walked)).next, 'kbx watch "Create project"', "walks only: record the main workflows");
  const recorded = { ...walked, sessions: [{ mode: "auto" }, { mode: "manual" }] };
  assert.equal(nextStep(stepStatus(recorded)).next, "kbx group");

  const grouped = [...mapped, node("CAP-a", "Capability", "proposed"), node("FEAT-a", "Feature", "approved")];
  const s = stepStatus({ ...recorded, nodes: grouped });
  assert.equal(s.find((x) => x.id === "group").state, "partly");
  assert.match(s.find((x) => x.id === "group").detail, /1 waiting for your approval/);
  assert.equal(nextStep(s).next, "kbx review");

  const approved = [...mapped, node("CAP-a", "Capability", "approved")];
  const t = (iso) => new Date(iso);
  const before = new Map([["map", t("2026-12-20T09:00:00Z")], ["group", t("2026-12-20T10:00:00Z")]]);
  const u0 = stepStatus({ ...recorded, nodes: approved, runs: before });
  assert.equal(u0.find((x) => x.id === "understand").state, "todo");
  assert.equal(nextStep(u0).next, "kbx understand");
  assert.equal(stepStatus({ ...recorded, nodes: grouped, runs: before }).find((x) => x.id === "understand").detail, "no approved capability yet");
  const runs = new Map([...before, ["understand", t("2026-12-20T10:30:00Z")], ["verify", t("2026-12-20T11:00:00Z")]]);
  const understood = { workflows: 2, claims: 9 };
  assert.equal(stepStatus({ ...recorded, nodes: approved, runs, understood }).find((x) => x.id === "understand").detail, "9 checked claims on 2 workflows");
  assert.equal(nextStep(stepStatus({ ...recorded, nodes: approved, runs, understood, openQuestions: 2 })).next, "kbx ask");
  assert.equal(nextStep(stepStatus({ ...recorded, nodes: approved, runs, understood })).next, "kbx book");
  // the code was read again after the check: verify again
  const later = new Map([...runs, ["map", t("2026-12-20T12:00:00Z")]]);
  const v = stepStatus({ ...recorded, nodes: approved, runs: later, understood });
  assert.equal(v.find((x) => x.id === "verify").state, "redo");
  assert.equal(v.find((x) => x.id === "group").state, "redo");
  assert.equal(v.find((x) => x.id === "understand").state, "redo");

  const done = new Map([...runs, ["book", t("2026-12-20T12:00:00Z")], ["verify", t("2026-12-20T13:00:00Z")]]);
  assert.equal(nextStep(stepStatus({ ...recorded, nodes: approved, runs: done, understood, docsWritten: true })), undefined);
});

test("steps: connect, map and status in a new folder; older commands name their step", { timeout: 120_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-steps-"));
  const env = { ...process.env, KBX_STEP: "", NO_COLOR: "1", FORCE_COLOR: "0" };
  const kbx = (...args) => run(process.execPath, [BIN, ...args], { cwd: dir, env, timeout: 90_000 });
  try {
    const before = JSON.parse((await kbx("status", "--json")).stdout);
    assert.equal(before.next, "kbx connect");

    await kbx("init", "--repo", path.relative(dir, SAMPLE));
    const cfgFile = path.join(dir, "kbx.config.json");
    const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
    assert.ok(cfg.repo);

    const map = await kbx("map");
    assert.match(map.stdout, /› kbx discover -p static services --no-docs/);
    assert.match(map.stdout, /Next: kbx watch --auto/);

    const st = JSON.parse((await kbx("status", "--json")).stdout);
    const byId = Object.fromEntries(st.steps.map((s) => [s.id, s]));
    assert.equal(byId.connect.state, "done");
    assert.equal(byId.map.state, "done");
    assert.match(byId.map.detail, /\d+ pages?, \d+ APIs?/);
    assert.ok(byId.map.last, "the map run is in the history");
    assert.equal(st.next, "kbx watch --auto");

    // run by hand, an older command says where it went (on stderr); run by a step it does not
    const ls = await kbx("discover", "-p", "static", "--no-docs");
    assert.match(ls.stderr, /kbx discover is now part of kbx map/);
    assert.doesNotMatch(map.stderr, /is now part of/);
    const ask = await kbx("ask", "--help");
    assert.match(ask.stdout, /kbx ask <files…>/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
