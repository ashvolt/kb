// Picking a local model that is actually installed. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLocalModel } from "../dist/index.js";

test("pickLocalModel: wanted if installed, else the best known chat model, never an embedding model", () => {
  assert.equal(pickLocalModel(["qwen2.5-coder:7b", "qwen2.5:7b"], "qwen2.5-coder:7b"), "qwen2.5-coder:7b");
  assert.equal(pickLocalModel(["nomic-embed-text:latest", "llama3.2:3b", "qwen2.5:14b", "qwen2.5:7b"], "qwen2.5-coder:7b"), "qwen2.5:7b");
  assert.equal(pickLocalModel(["mistral"], "mistral:latest"), "mistral:latest", "untagged names mean :latest");
  assert.equal(pickLocalModel(["nomic-embed-text:latest", "phi4:14b"], "qwen2.5-coder:7b"), "phi4:14b");
  assert.equal(pickLocalModel(["nomic-embed-text:latest"], "qwen2.5-coder:7b"), undefined);
});

test("Ollama is spoken to natively with a real context window; other servers get the OpenAI format", async () => {
  const { createServer } = await import("node:http");
  const { OpenAICompatibleProvider, DEFAULT_OLLAMA_CONTEXT } = await import("../dist/index.js");
  const seen = [];
  const serve = (ollama) =>
    new Promise((resolve) => {
      const s = createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          seen.push({ url: req.url, body: body ? JSON.parse(body) : undefined });
          res.setHeader("content-type", "application/json");
          if (req.url === "/api/version" && ollama) return res.end(JSON.stringify({ version: "0.35.1" }));
          if (req.url === "/api/chat" && ollama) return res.end(JSON.stringify({ message: { content: "native" } }));
          if (req.url === "/v1/chat/completions") return res.end(JSON.stringify({ choices: [{ message: { content: "openai" } }] }));
          res.statusCode = 404;
          res.end("{}");
        });
      });
      s.listen(0, "127.0.0.1", () => resolve(s));
    });
  const a = await serve(true);
  const b = await serve(false);
  try {
    const pa = new OpenAICompatibleProvider("a", { baseUrl: `http://127.0.0.1:${a.address().port}/v1`, model: "m" });
    assert.equal(await pa.complete({ system: "s", prompt: "p", maxTokens: 100 }), "native");
    const chat = seen.find((x) => x.url === "/api/chat");
    assert.deepEqual(chat.body.options, { num_ctx: DEFAULT_OLLAMA_CONTEXT, num_predict: 100, temperature: 0, seed: 0 }, "deterministic by default");
    const pc = new OpenAICompatibleProvider("c", { baseUrl: `http://127.0.0.1:${a.address().port}/v1`, model: "m", contextLength: 32768 });
    await pc.complete({ prompt: "p" });
    assert.equal(seen.filter((x) => x.url === "/api/chat").at(-1).body.options.num_ctx, 32768);
    const pb = new OpenAICompatibleProvider("b", { baseUrl: `http://127.0.0.1:${b.address().port}/v1`, model: "m" });
    assert.equal(await pb.complete({ prompt: "p" }), "openai");
  } finally {
    a.close();
    b.close();
  }
});

test("a server error before the answer is retried once; a second failure is reported", async () => {
  const { createServer } = await import("node:http");
  const { OpenAICompatibleProvider } = await import("../dist/index.js");
  let calls = 0;
  let failures = 1;
  const s = await new Promise((resolve) => {
    const srv = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        if (req.url !== "/v1/chat/completions") return res.writeHead(404).end("{}");
        calls++;
        if (failures-- > 0) return res.writeHead(503).end("runner restarting");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
      });
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
  try {
    const p = new OpenAICompatibleProvider("r", { baseUrl: `http://127.0.0.1:${s.address().port}/v1`, model: "m" });
    assert.equal(await p.complete({ prompt: "p" }), "ok");
    assert.equal(calls, 2, "one retry");
    calls = 0;
    failures = 2;
    await assert.rejects(p.complete({ prompt: "p" }), /HTTP 503/);
    assert.equal(calls, 2, "no second retry");
  } finally {
    s.close();
  }
});

test("streamed replies: Ollama NDJSON, OpenAI SSE, or a plain JSON body", async () => {
  const { streamedText } = await import("../dist/index.js");
  const ndjson = ['{"message":{"content":"Hel"},"done":false}', '{"message":{"content":"lo"},"done":false}', '{"message":{"content":""},"done":true}'].join("\n");
  assert.equal(streamedText(ndjson), "Hello");
  const sse = ['data: {"choices":[{"delta":{"role":"assistant"}}]}', "", 'data: {"choices":[{"delta":{"content":"Hi "}}]}', 'data: {"choices":[{"delta":{"content":"there"}}]}', "data: [DONE]"].join("\n");
  assert.equal(streamedText(sse), "Hi there");
  assert.equal(streamedText(JSON.stringify({ choices: [{ message: { content: "whole" } }] }, null, 2)), "whole");
  assert.equal(streamedText("not json"), undefined);
});

test("cache identity includes the model: switching models never reuses old answers", async () => {
  const { cacheId, OpenAICompatibleProvider } = await import("../dist/index.js");
  const a = new OpenAICompatibleProvider("local", { baseUrl: "http://localhost:11434/v1", model: "qwen2.5:7b" });
  const b = new OpenAICompatibleProvider("local", { baseUrl: "http://localhost:11434/v1", model: "qwen3:4b" });
  assert.notEqual(cacheId(a), cacheId(b));
  assert.equal(cacheId({ name: "fake" }), "fake");
});

test("privacy: while localOnly is true a cloud provider is refused for every task", async () => {
  const { LlmRouter } = await import("../dist/index.js");
  const cfg = {
    providers: { local: { kind: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", model: "m" }, cloud: { kind: "anthropic", model: "claude-opus-5-5", effort: "high" }, remote: { kind: "openai-compatible", baseUrl: "https://llm.example.com/v1", model: "m" } },
    routes: { summarize: "local", generate: "cloud", critique: "remote" },
    localOnly: true,
  };
  const r = new LlmRouter(cfg);
  assert.equal(r.for("summarize").isLocal, true);
  assert.throws(() => r.for("generate"), /localOnly/);
  assert.throws(() => r.for("critique"), /localOnly/);
  assert.equal(r.for("code"), undefined, "unrouted task: step skipped");
  assert.doesNotThrow(() => new LlmRouter({ ...cfg, localOnly: false }).for("generate"));
});

test("loop detection: a model repeating itself is stopped; normal long answers are not", async () => {
  const { isLooping } = await import("../dist/index.js");
  const loop = '{"items":[' + '{"type":"Feature","title":"Place an order","quote":"Customers must be able to place an order online."},'.repeat(30);
  assert.equal(isLooping(loop), true);
  const varied = Array.from({ length: 40 }, (_, i) => `{"type":"Requirement","title":"Requirement number ${i} about topic ${i * 7}","quote":"Sentence ${i} of the source."}`).join(",");
  assert.equal(isLooping(varied), false);
  assert.equal(isLooping("short"), false);
});
