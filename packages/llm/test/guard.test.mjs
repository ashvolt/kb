import { test } from "node:test";
import assert from "node:assert/strict";
import { InstrumentedProvider } from "../dist/index.js";

const fake = (isLocal) => {
  const seen = [];
  return { seen, p: { name: "f", isLocal, service: isLocal ? undefined : "kiro", ping: async () => true, complete: async (r) => (seen.push(r), "ok") } };
};

test("a call to a cloud provider goes through the guard first (masked, or stopped); a local one does not", async () => {
  const calls = [];
  const guard = (texts, meta) => {
    calls.push(meta);
    if (texts.some((t) => t.includes("SECRET"))) throw new Error("stopped");
    return texts.map((t) => t.replace(/jane@contoso\.com/g, "j***@c***"));
  };
  const cloud = fake(false);
  const p = new InstrumentedProvider(cloud.p, "summarize", 1, 0, 1, guard);
  await p.complete({ system: "be brief", prompt: "mail jane@contoso.com" });
  assert.deepEqual(cloud.seen[0], { system: "be brief", prompt: "mail j***@c***" });
  assert.deepEqual(calls[0], { to: "kiro", task: "model call: summarize" });
  await assert.rejects(p.complete({ prompt: "SECRET" }), /stopped/);
  assert.equal(cloud.seen.length, 1, "a stopped call is not sent");

  const local = fake(true);
  await new InstrumentedProvider(local.p, "summarize", 1, 0, 1, guard).complete({ prompt: "mail jane@contoso.com" });
  assert.equal(local.seen[0].prompt, "mail jane@contoso.com");
  assert.equal(calls.length, 2);
});
