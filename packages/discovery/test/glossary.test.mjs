// The glossary and the readers' voice: the words of the product found without a model, defined by the writer
// in plain words, people's own terms kept; business text without code names; the glossary in the prompts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile } from "@kbx/spec";
import { fillSpec } from "@kbx/docs";
import { audienceOf, templateAudience, checkTerm, codeWords, enrichSummaries, glossaryNote, glossaryOf, glossaryPlugin, humanize, runDiscovery, termCandidates, voiceProblem } from "../dist/index.js";

test("code names are found in business text, not in plain words", () => {
  assert.deepEqual(
    codeWords("The OrderListComponent calls POST /api/orders and useOrders() to fill order_items from orders.service.ts and `cancel`.").sort(),
    ["OrderListComponent", "POST /api/orders", "cancel", "order_items", "orders.service.ts", "useOrders()"].sort(),
  );
  assert.deepEqual(codeWords("Customers pay with PayPal on the Checkout screen; the site runs on Next.js and keeps PDFs."), []);
  assert.deepEqual(codeWords("The DocumentAudit list shows every change.", ["DocumentAudit"]), [], "the page's own title may stand");
  assert.match(voiceProblem("It calls createEnvelope.", "business"), /code names a business reader does not know \("createEnvelope"\)/);
  assert.equal(voiceProblem("It calls createEnvelope.", "technical"), undefined, "developers get exact names");
  assert.equal(audienceOf("Feature"), "business");
  assert.equal(audienceOf("Page"), "business");
  assert.equal(audienceOf("Endpoint"), "technical");
  assert.equal(audienceOf("Module"), "technical");
  // document sections: developers read the TDD, HLD and LLD; everyone else the business voice; a fill may say
  assert.deepEqual(["tdd", "tdd-module", "hld", "lld", "brd", "brd-capability", "book", "functional-spec"].map(templateAudience), ["technical", "technical", "technical", "technical", "business", "business", "business", "business"]);
  assert.equal(fillSpec({ fill: "x", heading: "X", ask: "Y", for: "technical" }).for, "technical");
  assert.equal(fillSpec({ fill: "x", heading: "X", ask: "Y" }).for, undefined);
  assert.throws(() => fillSpec({ fill: "x", heading: "X", ask: "Y", for: "devs" }), /for must be business or technical/);
});

test("a definition is checked: JSON, short, no guesses; code names are a soft problem", () => {
  assert.deepEqual(checkTerm('{"definition": "A request to sign one or more documents, sent to the people who must sign.", "synonyms": ["Envelope", "signing request"]}', "Envelope"), { definition: "A request to sign one or more documents, sent to the people who must sign.", synonyms: ["signing request"] });
  assert.match(checkTerm('{"definition": "Probably a set of documents that people sign."}', "Envelope").problem, /guesses \("Probably"\)/);
  assert.deepEqual(checkTerm('{"missing": "what it is for"}', "Envelope"), { missing: "what it is for" });
  assert.match(checkTerm("no json here", "Envelope").problem, /not JSON/);
  assert.match(checkTerm('{"definition": "A row of the envelope_items table read by EnvelopeService."}', "Envelope").voice, /envelope_items/);
});

const node = (id, type, title, extra = {}) => ({ id, type, title, ...extra });

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-glossary-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", [
    node("ENT-envelope", "Entity", "Envelope", { attrs: { fields: [{ name: "id" }, { name: "status" }, { name: "expires_at" }] }, evidence: { code: ["prisma/schema.prisma#L10-L30"] } }),
    node("ENT-document-audit-log", "Entity", "DocumentAuditLog", { attrs: { fields: [{ name: "id" }, { name: "type" }] } }),
    node("ENT-session", "Entity", "Session"),
    node("ENT-reset-token", "Entity", "PasswordResetToken"),
    node("ENT-prisma-migrations", "Entity", "_prisma_migrations"),
    node("API-post-envelopes", "Endpoint", "POST /api/envelopes", { edges: { writes: ["ENT-envelope"] } }),
    node("API-get-audit", "Endpoint", "GET /api/audit", { edges: { reads: ["ENT-document-audit-log"] } }),
    node("PAGE-send", "Page", "Send document", { edges: { calls: ["API-post-envelopes"] }, blocks: { details: { heading: "Details", content: "Route /send. Lists the envelope and its signers." } } }),
    node("ROLE-signer", "Role", "Signer"),
  ]);
  await reconcile(store, "discovery.features", [
    node("FEAT-send", "Feature", "Send for signing", { edges: { implements: [] }, blocks: { summary: { heading: "Summary", content: "People put documents in an envelope and send it to each signer. The envelope expires after its date." } } }),
  ]);
  // a word a person defined: never written over
  await reconcile(store, "discovery.interview", [node("TERM-signer", "Term", "Signer", { blocks: { summary: { heading: "Summary", content: "A person who must sign the documents of an envelope." } } })]);
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

test("the words of the product: from its data and roles, defined by the writer, people's own kept", { timeout: 60_000 }, async () => {
  const { root, store, done } = await kb();
  try {
    const { nodes } = await store.loadAll();
    const c = termCandidates(nodes);
    assert.deepEqual(c.map((x) => x.title), ["Envelope", "Document audit log", "Signer"], "machinery (sessions, migrations) is not a word of the business");
    const env = c.find((x) => x.title === "Envelope");
    assert.match(env.facts, /fields: id, status, expires_at/);
    assert.match(env.facts, /screen "Send document"/);
    assert.match(env.facts, /The feature "Send for signing" is described so: People put documents in an envelope/);
    assert.equal(humanize("document_audit_log"), "Document audit log");

    const prompts = [];
    const answers = {
      Envelope: [
        '{"definition": "A set of documents read by EnvelopeService and stored in envelope_items.", "synonyms": []}',
        '{"definition": "A set of documents sent together to the people who must sign them; it expires after its date.", "synonyms": ["signing request"]}',
      ],
      "Document audit log": ['{"missing": "what the log is for"}'],
    };
    const provider = { name: "fake", isLocal: true, ping: async () => true, complete: async ({ system, prompt }) => {
      const word = prompt.match(/^Word: (.+)$/m)[1];
      prompts.push({ word, system });
      return answers[word].shift() ?? '{"missing": "x"}';
    } };
    const router = { for: (t) => (t === "generate" ? provider : undefined) };
    const run = () => runDiscovery({ plugins: [glossaryPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router });
    await run();
    assert.deepEqual(prompts.map((p) => p.word), ["Envelope", "Envelope", "Document audit log"], "code names: asked once more; Signer is the person's own");
    assert.match(prompts[0].system, /Never write code names/);
    const term = await store.read("business/glossary/TERM-envelope.md");
    assert.equal(getAutoBlock(term.body, "summary"), "A set of documents sent together to the people who must sign them; it expires after its date.");
    assert.deepEqual(term.fm.attrs.synonyms, ["signing request"]);
    assert.deepEqual(term.fm.edges.traces_to, ["ENT-envelope"]);
    const signer = await store.read("business/glossary/TERM-signer.md");
    assert.equal(getAutoBlock(signer.body, "summary"), "A person who must sign the documents of an envelope.");
    assert.equal((await store.loadAll()).nodes.filter((n) => n.fm.type === "Term").length, 2, "no entry for a word the KB does not explain");

    // again, from the cache: no model call; without a model the definitions stay
    prompts.length = 0;
    await run();
    assert.equal(prompts.length, 0);
    await runDiscovery({ plugins: [glossaryPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.equal(getAutoBlock((await store.read("business/glossary/TERM-envelope.md")).body, "summary"), "A set of documents sent together to the people who must sign them; it expires after its date.");

    // the glossary in the writers' prompts: the words the facts use, as defined
    const glossary = glossaryOf((await store.loadAll()).nodes);
    assert.deepEqual(glossary.map((t) => t.title), ["Envelope", "Signer"]);
    const note = glossaryNote("The page lists envelopes and their signers.", glossary);
    assert.match(note, /- Envelope \(also: signing request\): A set of documents sent together/);
    assert.match(note, /- Signer: A person who must sign/);
    assert.equal(glossaryNote("The settings screen.", glossary), "");

    // summaries: business pages without code names, the glossary words in the prompt
    const seen = [];
    const writer = { name: "fake", isLocal: true, ping: async () => true, complete: async ({ system, prompt }) => {
      seen.push({ title: prompt.match(/^Title: (.+)$/m)[1], system, prompt });
      return /Send document/.test(prompt) && seen.filter((s) => s.title === "Send document").length === 1
        ? "The SendDocumentPage calls createEnvelope to send the envelope to each signer."
        : "People choose documents, add each signer and send the envelope for signing.";
    } };
    await enrichSummaries({ store, repo: root, llm: writer, only: ["PAGE-send", "API-post-envelopes"] });
    const page = seen.filter((s) => s.title === "Send document");
    assert.equal(page.length, 2, "code names in a business summary: written again");
    assert.match(page[0].system, /Readers: business people/);
    assert.match(page[0].prompt, /- Envelope \(also: signing request\)/);
    assert.match(seen.find((s) => s.title === "POST /api/envelopes").system, /Readers: developers new to this codebase/);
    assert.equal(getAutoBlock((await store.read("ux/pages/PAGE-send.md")).body, "summary"), "People choose documents, add each signer and send the envelope for signing.");
  } finally {
    await done();
  }
});
