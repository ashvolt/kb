// Greenfield intake: text extraction, the quote-check discriminator and the plugin end to end
// with a deterministic fake model. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { KbStore, getAutoBlock } from "@kbx/spec";
import { chunkText, cleanTranscript, docxText, intakePlugin, parseExtraction, quoteSupport, runDiscovery } from "../dist/index.js";

test("transcripts: timestamps and cue numbers go, speakers are kept and merged", () => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
<v Priya>Customers must be able to cancel an order.</v>

2
00:00:04.500 --> 00:00:06.000
<v Priya>Only before it ships.</v>

3
00:00:07.000 --> 00:00:09.000
<v Tom>Agreed, finance needs a refund report.</v>`;
  assert.equal(cleanTranscript(vtt), "Priya: Customers must be able to cancel an order. Only before it ships.\nTom: Agreed, finance needs a refund report.");
  const srt = `1\n00:00:01,000 --> 00:00:02,000\nAna: Hello there\n\n2\n00:00:02,000 --> 00:00:03,000\nAna: second line`;
  assert.equal(cleanTranscript(srt), "Ana: Hello there second line");
});

test("docx: paragraphs and headings from word/document.xml (built-in zip reader)", () => {
  const xml = `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Orders</w:t></w:r></w:p><w:p><w:r><w:t>Users can cancel &amp; refund.</w:t></w:r></w:p></w:body></w:document>`;
  assert.equal(docxText(zip({ "[Content_Types].xml": "<x/>", "word/document.xml": xml })), "# Orders\nUsers can cancel & refund.");
});

test("quote support: verbatim = 1, small edits pass, paraphrase and inventions fail", () => {
  const src = "Customers must be able to cancel an order before it ships. Refunds are issued within 5 days.";
  assert.equal(quoteSupport("customers must be able to CANCEL an order before it ships", src), 1);
  assert.ok(quoteSupport("Customers must be able to cancel the order before it ships", src) >= 0.8);
  assert.ok(quoteSupport("Orders above 1000 EUR require manager approval", src) < 0.5);
  assert.equal(quoteSupport("cancel order", src), 0, "too short to count as evidence");
});

test("chunking keeps paragraphs whole and under the limit", () => {
  const text = Array.from({ length: 30 }, (_, i) => `## Part ${i}\n\n${"word ".repeat(40).trim()}`).join("\n\n");
  const chunks = chunkText(text, 1000);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 1000));
  assert.equal(chunks.join("\n\n").replace(/\s+/g, " "), text.replace(/\s+/g, " "));
});

test("parseExtraction tolerates prose and fences, drops unknown types", () => {
  const r = parseExtraction('Sure!\n```json\n{"items":[{"type":"Feature","title":"Cancel order","quote":"q"},{"type":"Spaceship","title":"x"}],"questions":["When?"]}\n```');
  assert.deepEqual(r.items.map((i) => i.title), ["Cancel order"]);
  assert.deepEqual(r.questions, ["When?"]);
  assert.deepEqual(parseExtraction("no json here"), { items: [], questions: [] });
});

const BRD = `# Orders BRD

Customers must be able to cancel an order before it ships.
Finance needs a weekly refund report.
`;

function fakeLlm() {
  const calls = [];
  const provider = {
    name: "fake",
    isLocal: true,
    ping: async () => true,
    async complete(req) {
      calls.push(req);
      return JSON.stringify({
        items: [
          { type: "Capability", title: "Order management", description: "Handling orders.", quote: "Customers must be able to cancel an order before it ships." },
          { type: "Feature", title: "Cancel an order", description: "Customers cancel unshipped orders.", parent: "Order management", quote: "Customers must be able to cancel an order before it ships." },
          { type: "Requirement", title: "Cancellation only before shipping", description: "No cancelling after shipping.", parent: "Cancel an order", quote: "cancel an order before it ships" },
          { type: "Stakeholder", title: "Finance", description: "Needs refund reporting.", quote: "Finance needs a weekly refund report." },
          { type: "BusinessRule", title: "Refunds above 500 EUR need approval", description: "Invented.", parent: "Cancel an order", quote: "Refunds above 500 EUR require a manager's approval." },
        ],
        questions: ["Who approves refunds?"],
      });
    },
  };
  return { calls, router: { for: (task) => (task === "generate" ? provider : undefined) } };
}

test("intake plugin: grounded items become proposed nodes with provenance; inventions are rejected", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    const kbRoot = path.join(root, "kb");
    await mkdir(path.join(kbRoot, "_assets/sources"), { recursive: true });
    await writeFile(path.join(kbRoot, "_assets/sources/orders-brd.md"), BRD);
    const store = new KbStore(kbRoot);
    const { calls, router } = fakeLlm();
    const run = () => runDiscovery({ plugins: [intakePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router });

    const [r] = await run();
    assert.equal(r.result.stats.rejected, 1, "the invented business rule has no supporting text");
    const { nodes } = await store.loadAll();
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    assert.ok(!byId.has("RULE-refunds-above-500-eur-need-approval"));

    const feat = byId.get("FEAT-cancel-an-order");
    assert.equal(feat.fm.status, "proposed");
    assert.deepEqual(feat.fm.edges.realizes, ["CAP-order-management"]);
    assert.deepEqual(feat.fm.edges.satisfies, ["REQ-cancellation-only-before-shipping"]);
    assert.deepEqual(feat.fm.edges.sourced_from, ["SRC-orders-brd"]);
    assert.match(getAutoBlock(feat.body, "sources"), /> Customers must be able to cancel an order before it ships\./);
    assert.match(getAutoBlock(feat.body, "sources"), /\(\.\.\/\.\.\/sources\/SRC-orders-brd\.md\)/);

    const src = byId.get("SRC-orders-brd");
    assert.equal(src.fm.status, "verified");
    const report = getAutoBlock(src.body, "extracted");
    assert.match(report, /Who approves refunds\?/);
    assert.match(report, /Rejected[\s\S]*Refunds above 500 EUR need approval/);

    // rerun: answers come from the cache, the KB does not change
    const [again] = await run();
    assert.equal(calls.length, 1);
    assert.equal(again.report.created.length + again.report.updated.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("intake without a model fails with a clear message", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    await assert.rejects(
      runDiscovery({ plugins: [intakePlugin], repo: root, kb: new KbStore(root), workDir: root, llm: { for: () => undefined } }),
      /needs a model: set llm\.routes\.generate/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// ---- minimal zip writer for the docx test
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const comp = deflateRawSync(data);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, comp);
    centrals.push(central, n);
    offset += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
