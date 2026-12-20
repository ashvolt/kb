// A critic's rejection must be about what it was shown. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { groundedVerdict, ungroundedWords } from "../dist/index.js";

const FACTS = `Proposed module: "Documents"
Its areas:
- Area "Dashboard": page /dashboard; data Document
- Area "Documents": pages /documents, /documents/:param; APIs POST /api/documents/:param/send; features Edit fields, Send a document
- Area "Signatures": data Signature; feature Sign a document`;

test("ungroundedWords: the specific words of a reason that the facts never mention", () => {
  assert.deepEqual(ungroundedWords("The module mixes document handling with subscription management, which are unrelated features.", FACTS), ["subscription"]);
  assert.deepEqual(ungroundedWords("Editing fields, sending, and signing documents are separate actions with distinct purposes.", FACTS), []);
});

test("groundedVerdict: a rejection about things the group does not hold is asked again, then set aside", async () => {
  const prompts = [];
  const answers = (list) => async (p) => (prompts.push(p), list[Math.min(prompts.length - 1, list.length - 1)]);

  // grounded rejection: stands, one call
  const ok = await groundedVerdict(FACTS, answers([{ verdict: "reject", why: "Signing documents and editing fields are separate goals." }]));
  assert.equal(ok.verdict, "reject");
  assert.equal(prompts.length, 1);

  // ungrounded, then accepted when asked again
  prompts.length = 0;
  const second = await groundedVerdict(FACTS, answers([{ verdict: "reject", why: "Mixes documents with subscription billing." }, { verdict: "accept", why: "One part of the product: documents." }]));
  assert.deepEqual(second, { verdict: "accept", why: "One part of the product: documents." });
  assert.match(prompts[1], /An earlier answer said: "Mixes documents with subscription billing."\. But "subscription", "billing" is not in these facts/);

  // ungrounded twice: the code's evidence stands, and the reason says so
  prompts.length = 0;
  const twice = await groundedVerdict(FACTS, answers([{ verdict: "reject", why: "Mixes documents with subscription billing." }]));
  assert.equal(twice.verdict, "accept");
  assert.match(twice.why, /named "subscription", "billing", which this group does not hold; kept on the code's evidence/);
  assert.equal(prompts.length, 2);

  // accepts are never second-guessed
  prompts.length = 0;
  assert.equal((await groundedVerdict(FACTS, answers([{ verdict: "accept", why: "Fine, about subscriptions." }]))).verdict, "accept");
  assert.equal(prompts.length, 1);
});
