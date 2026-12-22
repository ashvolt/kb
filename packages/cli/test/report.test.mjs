// kbx sla: the report from the recordings folder, written to kb/_reports, and decisions kept. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(HERE, "../dist/bin.js");
const run = promisify(execFile);

test("kbx sla: findings from the recordings, a decision kept, wrong input refused", { timeout: 60_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-sla-"));
  const kbx = (...args) => run(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }, timeout: 30_000 });
  try {
    await writeFile(path.join(dir, "kbx.config.json"), JSON.stringify({ repo: ".", sla: { apiMs: 500 } }));
    await mkdir(path.join(dir, "kb"), { recursive: true });
    await writeFile(path.join(dir, "kb", "kb.yaml"), "spec: 0.1.6\nproduct: shop\n");
    const s = {
      kbxSession: 1, title: "Checkout", mode: "manual", startedAt: "2026-12-20T10:00:00Z", durationMs: 9000, marks: [], background: [],
      steps: [{ n: 1, kind: "open", t: 0, path: "/cart", perf: { readyMs: 4500 }, calls: [{ method: "GET", path: "/api/cart", startT: 5, durationMs: 1200 }] }],
    };
    await mkdir(path.join(dir, ".kbx", "recordings", "2026-12-20-checkout"), { recursive: true });
    await writeFile(path.join(dir, ".kbx", "recordings", "2026-12-20-checkout", "checkout.kbx-session.json"), JSON.stringify(s));

    const out = await kbx("sla");
    assert.match(out.stdout, /local measurement: 1 recording/);
    assert.match(out.stdout, /targets API 500 ms, screen 2000 ms/);
    const r = JSON.parse(await readFile(path.join(dir, "kb", "_reports", "sla.json"), "utf8"));
    assert.deepEqual(r.findings.map((f) => [f.kind, f.level]), [["slow-screen", "high"], ["slow-api", "high"]]);
    const md = await readFile(path.join(dir, "kb", "_reports", "sla.md"), "utf8");
    assert.match(md, /GET \/api\/cart took 1\.2 s/);

    const id = r.findings[1].id;
    await kbx("sla", "set", id, "--status", "accepted", "--level", "low", "--note", "the cart is big in tests");
    const d = JSON.parse(await readFile(path.join(dir, "kb", "_reports", "decisions.json"), "utf8"));
    assert.deepEqual([d.sla[id].status, d.sla[id].level, d.sla[id].note], ["accepted", "low", "the cart is big in tests"]);
    const after = JSON.parse((await kbx("sla", "--json")).stdout);
    assert.equal(after.findings.find((f) => f.id === id).level, "low");

    await assert.rejects(kbx("sla", "set", "SLA-00000000", "--status", "fixed"), /no finding SLA-00000000/);
    await assert.rejects(kbx("sla", "set", id, "--status", "done"), /--status is one of open, accepted, fixed, ignored/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("kbx debt: findings from the code, nothing sent without --online, a decision kept", { timeout: 60_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-debt-"));
  const kbx = (...args) => run(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }, timeout: 30_000 });
  try {
    await writeFile(path.join(dir, "kbx.config.json"), JSON.stringify({ repo: "." }));
    await mkdir(path.join(dir, "kb"), { recursive: true });
    await writeFile(path.join(dir, "kb", "kb.yaml"), "spec: 0.1.6\nproduct: shop\n");
    // a file in the KB folder is not the app's code
    await writeFile(path.join(dir, "kb", "notes.ts"), "// TODO: not code\n");
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, "src", "a.ts"), 'import { b } from "./b";\nexport const a = 1;\n');
    await writeFile(path.join(dir, "src", "b.ts"), 'import { a } from "./a";\nexport const b = a;\n');
    const out = await kbx("debt");
    assert.match(out.stdout, /2 source files .*nothing sent anywhere/);
    assert.match(out.stdout, /2 files import each other in a circle/);
    const r = JSON.parse(await readFile(path.join(dir, "kb", "_reports", "debt.json"), "utf8"));
    assert.deepEqual(r.findings.map((f) => f.kind), ["circular"]);
    await kbx("debt", "set", r.findings[0].id, "--status", "ignored");
    const md = await readFile(path.join(dir, "kb", "_reports", "debt.md"), "utf8");
    assert.match(md, /\*\*Status:\*\* ignored/);
    const d = JSON.parse(await readFile(path.join(dir, "kb", "_reports", "decisions.json"), "utf8"));
    assert.equal(d.debt[r.findings[0].id].status, "ignored");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("kbx security: full report on this machine only, counts in the KB, a scanner's results added, --share", { timeout: 60_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-sec-"));
  const kbx = (...args) => run(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }, timeout: 30_000 });
  const { existsSync } = await import("node:fs");
  try {
    await writeFile(path.join(dir, "kbx.config.json"), JSON.stringify({ repo: "." }));
    await mkdir(path.join(dir, "kb"), { recursive: true });
    await writeFile(path.join(dir, "kb", "kb.yaml"), "spec: 0.1.6\nproduct: shop\n");
    await mkdir(path.join(dir, "src"), { recursive: true });
    await writeFile(path.join(dir, "src", "loader.js"), "eval(atob(x));\n");
    await writeFile(path.join(dir, "scan.sarif"), JSON.stringify({ runs: [{ tool: { driver: { name: "Semgrep" } }, results: [{ ruleId: "r1", level: "error", message: { text: "unsafe query" } }] }] }));
    const out = await kbx("security", "--import", "scan.sarif");
    assert.match(out.stdout, /nothing sent anywhere; from Semgrep/);
    assert.match(out.stdout, /runs a decoded string as code/);
    assert.ok(existsSync(path.join(dir, ".kbx", "reports", "security.md")));
    assert.ok(!existsSync(path.join(dir, "kb", "_reports", "security.md")), "not in the KB without --share");
    const sum = JSON.parse(await readFile(path.join(dir, "kb", "_reports", "security-summary.json"), "utf8"));
    assert.deepEqual(sum.counts, { critical: 0, high: 2, medium: 0, low: 0 });
    // the scanner's results are kept for the next run
    const r = JSON.parse((await kbx("security", "--json")).stdout);
    assert.deepEqual(r.imported, ["Semgrep"]);
    await kbx("security", "set", r.findings[0].id, "--status", "accepted");
    const shared = await kbx("security", "--share");
    assert.match(shared.stdout, /commit it only if everyone with the repository may read that/);
    assert.match(await readFile(path.join(dir, "kb", "_reports", "security.md"), "utf8"), /status:\*\* accepted/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
