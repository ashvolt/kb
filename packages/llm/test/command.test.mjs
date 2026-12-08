// Models reached through a command-line tool (Kiro), LLM profiles, and the privacy rules around them. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CommandProvider, LlmConfigSchema, LlmRouter, ProviderSchema, cleanCliOutput, kiroArgs, resolveLlmConfig } from "../dist/index.js";

const ESC = String.fromCharCode(27);

/** A stand-in CLI: echoes what it got, or misbehaves on request. */
async function fakeCli() {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-cmd-"));
  const script = path.join(dir, "fake.mjs");
  await writeFile(
    script,
    `let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const mode = process.argv[2];
  if (mode === "fail") { process.stderr.write("agent not found"); process.exit(4); }
  if (mode === "silent") process.exit(0);
  if (mode === "hang") return setTimeout(() => {}, 60000);
  process.stdout.write("${ESC}[32m⠋ Thinking...\\r${ESC}[0m" + "ANSWER cwd=" + process.cwd() + " len=" + input.length + " head=" + JSON.stringify(input.slice(0, 40)) + "\\n");
});
`,
  );
  return { dir, script, done: () => rm(dir, { recursive: true, force: true }) };
}

test("command provider: prompt on stdin, clean answer from stdout, runs in its own folder", async () => {
  const f = await fakeCli();
  try {
    const p = new CommandProvider("kiro-writer", { command: process.execPath, args: [f.script, "ok"], cwd: path.join(f.dir, "work"), service: "kiro", model: "kbx-writer/default" });
    assert.equal(p.isLocal, false, "a command tool is a cloud service unless said otherwise");
    const big = "x".repeat(100_000); // far beyond the Windows command-line limit: stdin has none
    const out = await p.complete({ system: "SYSTEM RULES", prompt: big });
    assert.match(out, /^ANSWER /, "spinner frame and colour codes removed");
    assert.ok(!out.includes(ESC));
    assert.match(out, /len=100\d\d\d/);
    assert.match(out, /head="SYSTEM RULES/, "system text leads the single message");
    assert.ok(out.includes(path.join(f.dir, "work")), "runs in the configured folder");
    assert.equal(await p.ping(), true);
  } finally {
    await f.done();
  }
});

test("command provider: failures are reported, never returned as an answer", async () => {
  const f = await fakeCli();
  try {
    const mk = (mode, extra = {}) => new CommandProvider("k", { command: process.execPath, args: [f.script, mode], exitHints: { 4: "run kbx kiro init" }, ...extra });
    await assert.rejects(mk("fail").complete({ prompt: "p" }), /exited with code 4: agent not found \(run kbx kiro init\)/);
    await assert.rejects(mk("silent").complete({ prompt: "p" }), /printed no answer/);
    await assert.rejects(mk("hang", { timeoutMs: 500 }).complete({ prompt: "p" }), /no answer within/);
    await assert.rejects(new CommandProvider("k", { command: "kbx-no-such-tool-xyz", args: [] }).complete({ prompt: "p" }), /exited with code|could not start/);
    assert.equal(await new CommandProvider("k", { command: "kbx-no-such-tool-xyz", args: [] }).ping(), false);
  } finally {
    await f.done();
  }
});

test("cleanCliOutput keeps the text, drops terminal decoration", () => {
  assert.equal(cleanCliOutput(`${ESC}[1mHello${ESC}[0m\r\nworld  `), "Hello\nworld");
  assert.equal(cleanCliOutput("⠋ working\r⠙ working\rDone."), "Done.");
  assert.equal(cleanCliOutput("<think>hmm</think>\nAnswer"), "Answer");
});

test("kiro preset: headless, pinned harness, agent and model, and no tool-trust flags", () => {
  const cfg = ProviderSchema.parse({ kind: "kiro", agent: "kbx-writer", model: "claude-sonnet-4.6" });
  const args = kiroArgs(cfg);
  assert.deepEqual(args, ["chat", "--no-interactive", "--v3", "--agent", "kbx-writer", "--model", "claude-sonnet-4.6"]);
  assert.ok(!args.some((a) => a.startsWith("--trust")), "a headless run without trust flags refuses every tool");
  assert.equal(cfg.command, "kiro-cli");
});

test("profiles: switch routes per run; a config without profiles is unchanged", () => {
  const base = LlmConfigSchema.parse({
    providers: { local: { kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" } },
    routes: { summarize: "local", critique: "local" },
  });
  assert.equal(resolveLlmConfig(base), base, "no profiles, no flag: exactly as before");

  const cfg = LlmConfigSchema.parse({
    ...base,
    profiles: {
      local: { routes: { summarize: "local", critique: "local" } },
      kiro: { providers: { "kiro-writer": { kind: "kiro", agent: "kbx-writer" } }, routes: { summarize: "kiro-writer" }, cloud: ["kiro"] },
    },
    profile: "local",
  });
  const local = resolveLlmConfig(cfg);
  assert.equal(local.activeProfile, "local");
  assert.deepEqual(local.cloud, []);
  const kiro = resolveLlmConfig(cfg, "kiro");
  assert.equal(kiro.routes.summarize, "kiro-writer");
  assert.equal(kiro.routes.critique, undefined, "a profile's routes replace the base routes");
  assert.ok(kiro.providers.local && kiro.providers["kiro-writer"], "profile providers are added to the base ones");
  assert.deepEqual(kiro.cloud, ["kiro"]);
  assert.throws(() => resolveLlmConfig(cfg, "gpu"), /profile "gpu" is not defined; known profiles: local, kiro/);
});

test("privacy: a profile approves only the cloud service it names", () => {
  const cfg = LlmConfigSchema.parse({
    providers: {
      "kiro-writer": { kind: "kiro", agent: "kbx-writer" },
      claude: { kind: "anthropic" },
      remote: { kind: "openai-compatible", baseUrl: "https://llm.example.com/v1", model: "m" },
    },
    routes: { summarize: "kiro-writer", generate: "claude", critique: "remote" },
    profiles: { kiro: { routes: { summarize: "kiro-writer", generate: "claude", critique: "remote" }, cloud: ["kiro"] } },
  });
  // localOnly (default) without approval: Kiro refused like any cloud provider
  assert.throws(() => new LlmRouter(cfg).for("summarize"), /sends code off this machine \(to kiro\).*cloud: \["kiro"\]/);
  // the kiro profile approves Kiro, and nothing else
  const told = [];
  const r = new LlmRouter(resolveLlmConfig(cfg, "kiro"), (m) => told.push(m));
  assert.equal(r.for("summarize").name, "kiro-writer");
  r.for("summarize");
  assert.equal(told.length, 1, "where data goes is said once per provider");
  assert.match(told[0], /goes to kiro/);
  assert.throws(() => r.for("generate"), /to anthropic/);
  assert.throws(() => r.for("critique"), /to llm\.example\.com/);
});

test("kiro agents written by kbx have no tools", async () => {
  const { kiroAgents } = await import("../../cli/dist/kiro-cmds.js");
  const agents = kiroAgents("m1");
  for (const a of Object.values(agents)) {
    assert.deepEqual(a.tools, []);
    assert.equal(a.includeMcpJson, false);
    assert.equal(a.model, "m1");
    assert.match(a.prompt, /Do not use tools/);
  }
  assert.ok(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).name);
});
