// Kiro as the model, end to end through the real kbx binary, with a stand-in kiro-cli.
// Checks: kbx kiro init, --llm / KBX_LLM switching, agents per task, the folder Kiro runs in,
// and that runs without --llm still use the local profile. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = path.resolve(HERE, "../../../examples/sample-app");
const BIN = path.resolve(HERE, "../dist/bin.js");

const FAKE = `import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("kiro-cli 9.9.9 (fake)"); process.exit(0); }
if (args.includes("--list-models")) {
  // JSON only when the test asks for it; otherwise --format fails, as on a kiro-cli without it
  if (args.includes("--format")) {
    if (process.env.FAKE_KIRO_JSON) { console.log(JSON.stringify({ models: [{ model_id: "auto", model_name: "Auto" }, { model_id: "claude-sonnet-4.6", model_name: "Claude Sonnet 4.6", is_default: true }] })); process.exit(0); }
    console.error("error: unexpected argument '--format'"); process.exit(2);
  }
  console.log("Available models:\\n\\n  auto                 Auto           1.0x\\n* claude-sonnet-4.6    Claude Sonnet 4.6   1.3x  (default)\\n  claude-opus-4.6      Claude Opus 4.6     2.2x\\n");
  process.exit(0);
}
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  appendFileSync(process.env.FAKE_KIRO_LOG, JSON.stringify({ args, cwd: process.cwd(), system: input.slice(0, 30) }) + "\\n");
  if (input.startsWith("You are a strict reviewer")) return console.log('{"verdict":"supported","problems":[]}');
  if (input.startsWith("You write entries")) return console.log("Kiro wrote this entry from the facts it was given. It describes what the code does and nothing more.");
  console.log("{}");
});
`;

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-kiro-"));
  await cp(SAMPLE, root, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx)$/.test(p) });
  await writeFile(
    path.join(root, "kbx.config.json"),
    JSON.stringify({
      repo: ".",
      discovery: { plugins: ["static"], options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] } } },
      // a local model that is not running: proves which profile a run used
      llm: { providers: { local: { kind: "openai-compatible", baseUrl: "http://127.0.0.1:9/v1", model: "qwen2.5:7b" } }, routes: { summarize: "local", generate: "local", critique: "local", code: "local" } },
    }),
  );
  const fake = path.join(root, "fake-kiro.mjs");
  await writeFile(fake, FAKE);
  let shim;
  if (process.platform === "win32") {
    shim = path.join(root, "kiro-cli.cmd");
    await writeFile(shim, `@"${process.execPath}" "${fake}" %*\r\n`);
  } else {
    shim = path.join(root, "kiro-cli");
    await writeFile(shim, `#!/bin/sh\nexec "${process.execPath}" "${fake}" "$@"\n`);
    await chmod(shim, 0o755);
  }
  const log = path.join(root, "kiro-calls.jsonl");
  const kbx = (args, env = {}) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, FAKE_KIRO_LOG: log, NO_COLOR: "1", KBX_LLM: "", ...env } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const calls = async () => (existsSync(log) ? (await readFile(log, "utf8")).trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { root, shim, kbx, calls, done: () => rm(root, { recursive: true, force: true }) };
}

test("kiro: init adds profiles and agents; --llm kiro routes each task to its agent; no flag stays local", async () => {
  const t = await setup();
  try {
    let r = t.kbx(["kiro", "init"]);
    assert.equal(r.code, 0, r.out);
    const agents = path.join(t.root, ".kbx", "kiro", ".kiro", "agents");
    const writer = JSON.parse(await readFile(path.join(agents, "kbx-writer.json"), "utf8"));
    assert.deepEqual(writer.tools, []);
    assert.ok(existsSync(path.join(agents, "kbx-critic.json")));
    const cfgFile = path.join(t.root, "kbx.config.json");
    const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
    assert.deepEqual(Object.keys(cfg.llm.profiles), ["local", "kiro"]);
    assert.equal(cfg.llm.routes.summarize, "local", "base routes untouched");
    assert.equal(cfg.llm.profile, undefined, "default stays as it was");
    // point the profile at the stand-in kiro-cli
    for (const p of Object.values(cfg.llm.profiles.kiro.providers)) p.command = t.shim;
    await writeFile(cfgFile, JSON.stringify(cfg, null, 2));

    r = t.kbx(["--llm", "kiro", "doctor"]);
    assert.match(r.out, /llm profile: kiro/);
    assert.match(r.out, /approved cloud service\(s\): kiro/);
    assert.match(r.out, /summarize\s+kiro-writer \(cloud\) reachable/);
    assert.match(r.out, /critique\s+kiro-critic \(cloud\) reachable/);

    r = t.kbx(["--llm", "kiro", "discover", "--enrich"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /summarize: data for this step goes to kiro/);
    assert.match(r.out, /summaries: \d+ written, 0 failed/);
    const writes = await t.calls();
    assert.ok(writes.length > 5);
    for (const c of writes) {
      assert.deepEqual(c.args.slice(0, 5), ["chat", "--no-interactive", "--v3", "--agent", "kbx-writer"]);
      assert.ok(!c.args.some((a) => a.startsWith("--trust")));
      assert.equal(path.resolve(c.cwd), path.resolve(t.root, ".kbx", "kiro"), "kiro-cli runs away from the code");
    }
    const page = await readFile(path.join(t.root, "kb", "api", "API-get-api-orders.md"), "utf8");
    assert.match(page, /Kiro wrote this entry/);

    r = t.kbx(["verify", "--critique"], { KBX_LLM: "kiro" });
    assert.equal(r.code, 0, r.out);
    const critic = (await t.calls()).slice(writes.length);
    assert.ok(critic.length > 0 && critic.every((c) => c.args.includes("kbx-critic")), "critique goes to the critic agent");

    // no flag: the base (local) routes; the stopped local model is reported, Kiro is not called
    const before = (await t.calls()).length;
    r = t.kbx(["discover", "--enrich", "--force-enrich"]);
    assert.match(r.out, /"local" is not reachable/);
    assert.equal((await t.calls()).length, before);

    r = t.kbx(["--llm", "gpu", "doctor"]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /profile "gpu" is not defined; known profiles: local, kiro/);
  } finally {
    await t.done();
  }
});

test("kiro models: list from kiro-cli, pick writer and critic, one-run override", async () => {
  const t = await setup();
  try {
    assert.equal(t.kbx(["kiro", "init"]).code, 0);
    const cfgFile = path.join(t.root, "kbx.config.json");
    const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
    for (const p of Object.values(cfg.llm.profiles.kiro.providers)) p.command = t.shim;
    await writeFile(cfgFile, JSON.stringify(cfg, null, 2));
    const saved = async () => (JSON.parse(await readFile(cfgFile, "utf8"))).llm.profiles.kiro.providers;

    // plain text list (this kiro-cli has no --format)
    let r = t.kbx(["kiro", "models"]);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Kiro models \(3\)/);
    assert.match(r.out, / 2\. claude-sonnet-4\.6\s+Claude Sonnet 4\.6.*\(Kiro's default\)/);
    assert.match(r.out, /kbx writer: Kiro's default \(no model set\)/);
    // JSON list when kiro-cli has --format json
    r = t.kbx(["kiro", "models", "--json"], { FAKE_KIRO_JSON: "1" });
    assert.deepEqual(JSON.parse(r.out.slice(r.out.indexOf("{"))).models.map((m) => m.id), ["auto", "claude-sonnet-4.6"]);

    // by number and by id; unknown ids refused
    r = t.kbx(["kiro", "models", "--writer", "2", "--critic", "claude-opus-4.6"]);
    assert.equal(r.code, 0, r.out);
    assert.equal((await saved())["kiro-writer"].model, "claude-sonnet-4.6");
    assert.equal((await saved())["kiro-critic"].model, "claude-opus-4.6");
    r = t.kbx(["kiro", "models", "--writer", "gpt-nope"]);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /"gpt-nope" is not in Kiro's list/);
    r = t.kbx(["kiro", "models", "--writer", "9"]);
    assert.match(r.out, /no model number 9/);

    // --set asks; answers piped: writer 1 (auto), critic kept (Enter)
    r = spawnSync(process.execPath, [BIN, "kiro", "models", "--set"], { cwd: t.root, encoding: "utf8", input: "1\n\n", env: { ...process.env, NO_COLOR: "1", KBX_LLM: "" } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal((await saved())["kiro-writer"].model, "auto");
    assert.equal((await saved())["kiro-critic"].model, "claude-opus-4.6");

    r = t.kbx(["--llm", "kiro", "doctor"]);
    assert.match(r.out, /summarize\s+kiro-writer \(cloud\) reachable model auto/);
    assert.match(r.out, /critique\s+kiro-critic \(cloud\) reachable model claude-opus-4\.6/);

    // each call passes the chosen model; --kiro-model overrides it for one run, --kiro-critic-model the critic
    r = t.kbx(["--llm", "kiro", "--kiro-model", "claude-sonnet-4.6", "discover", "--enrich"]);
    assert.equal(r.code, 0, r.out);
    const writes = await t.calls();
    assert.ok(writes.length > 0 && writes.every((c) => c.args.join(" ").includes("--model claude-sonnet-4.6")), JSON.stringify(writes[0]?.args));
    r = t.kbx(["--llm", "kiro", "--kiro-critic-model", "auto", "verify", "--critique"]);
    assert.equal(r.code, 0, r.out);
    const crit = (await t.calls()).slice(writes.length);
    assert.ok(crit.length > 0 && crit.every((c) => c.args.includes("kbx-critic") && c.args.join(" ").includes("--model auto")));
    assert.equal((await saved())["kiro-writer"].model, "auto", "a one-run override is not saved");

    // "default" clears the choice
    r = t.kbx(["kiro", "models", "--critic", "default"]);
    assert.equal((await saved())["kiro-critic"].model, undefined);
  } finally {
    await t.done();
  }
});
