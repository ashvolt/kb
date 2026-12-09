// Splitting one step's model calls across several instances, retries when rate limited, debug log. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { InstrumentedProvider, LlmConfigSchema, LlmRouter, concurrencyOf, debugLog, mapPool } from "../dist/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("mapPool: at most n at once, results in item order", async () => {
  let now = 0;
  let most = 0;
  const out = await mapPool([50, 10, 30, 0, 20], 2, async (ms, i) => {
    now++;
    most = Math.max(most, now);
    await sleep(ms);
    now--;
    return i;
  });
  assert.deepEqual(out, [0, 1, 2, 3, 4]);
  assert.equal(most, 2);
  assert.deepEqual(await mapPool([], 4, async () => 1), []);
});

test("rate limited: waits and retries; other errors are passed on at once", async () => {
  let calls = 0;
  const flaky = { name: "k", isLocal: false, ping: async () => true, complete: async () => (++calls < 3 ? Promise.reject(new Error("ThrottlingException: Too many requests")) : "ok") };
  const p = new InstrumentedProvider(flaky, "generate", 3, 4, 5);
  assert.equal(await p.complete({ prompt: "x" }), "ok");
  assert.equal(calls, 3);

  let n = 0;
  const broken = { name: "k", isLocal: false, ping: async () => true, complete: async () => (n++, Promise.reject(new Error("context window exceeded"))) };
  await assert.rejects(new InstrumentedProvider(broken, "generate", 3, 4, 5).complete({ prompt: "x" }), /context window/);
  assert.equal(n, 1, "not retried");

  let m = 0;
  const always = { name: "k", isLocal: false, ping: async () => true, complete: async () => (m++, Promise.reject(new Error("HTTP 429"))) };
  await assert.rejects(new InstrumentedProvider(always, "generate", 3, 2, 1).complete({ prompt: "x" }), /429/);
  assert.equal(m, 3, "gives up after the retries");
});

test("router: concurrency from --jobs, then llm.concurrency, then 3 for cloud / 1 for local", () => {
  const cfg = (extra) =>
    LlmConfigSchema.parse({
      providers: { local: { kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "m" }, kiro: { kind: "kiro" } },
      routes: { summarize: "local", generate: "kiro" },
      localOnly: false,
      ...extra,
    });
  const saved = process.env.KBX_JOBS;
  try {
    delete process.env.KBX_JOBS;
    let r = new LlmRouter(cfg({}));
    assert.equal(concurrencyOf(r.for("summarize")), 1);
    assert.equal(concurrencyOf(r.for("generate")), 3);
    r = new LlmRouter(cfg({ concurrency: 5 }));
    assert.equal(concurrencyOf(r.for("summarize")), 5);
    process.env.KBX_JOBS = "2";
    r = new LlmRouter(cfg({ concurrency: 5 }));
    assert.equal(concurrencyOf(r.for("generate")), 2);
    assert.equal(r.for("generate").model, "default/default", "the wrapper keeps the provider's identity (cache keys)");
    assert.equal(concurrencyOf({ complete: async () => "" }), 1, "a bare provider runs one at a time");
  } finally {
    if (saved === undefined) delete process.env.KBX_JOBS;
    else process.env.KBX_JOBS = saved;
  }
});

test("every model call goes to the debug log", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-debug-"));
  const file = path.join(dir, "run.log");
  const saved = [process.env.KBX_DEBUG, process.env.KBX_DEBUG_FILE];
  process.env.KBX_DEBUG = "1";
  process.env.KBX_DEBUG_FILE = file;
  try {
    const p = new InstrumentedProvider({ name: "local", model: "qwen", isLocal: true, ping: async () => true, complete: async () => "answer" }, "summarize", 1);
    await p.complete({ prompt: "hello" });
    debugLog("a step", true);
    const log = await readFile(file, "utf8");
    assert.match(log, /llm summarize via local \(qwen\): 5 chars in, 6 out, \d+ ms/);
    assert.match(log, /a step/);
  } finally {
    [process.env.KBX_DEBUG, process.env.KBX_DEBUG_FILE] = saved;
    if (saved[0] === undefined) delete process.env.KBX_DEBUG;
    if (saved[1] === undefined) delete process.env.KBX_DEBUG_FILE;
    await rm(dir, { recursive: true, force: true });
  }
});
