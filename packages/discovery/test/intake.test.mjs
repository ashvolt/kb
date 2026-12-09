// Greenfield intake: text extraction, the quote-check discriminator and the plugin end to end
// with a deterministic fake model. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync, deflateSync } from "node:zlib";
import { KbStore, getAutoBlock } from "@kbx/spec";
import { chunkText, cleanTranscript, docxText, pdfText, intakePlugin, isOpenDecision, parseExtraction, questionGrounded, cleanQuestion, quoteSupport, runDiscovery } from "../dist/index.js";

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
      // repair round: the weak items in order (capability, refund report, invented rule)
      if (req.system.startsWith("You check items"))
        return JSON.stringify({ quotes: [null, "Finance needs a weekly refund report.", "Refunds above 500 EUR require approval."] });
      return JSON.stringify({
        items: [
          // small models leave the quote of a grouping empty: grounded by its accepted children
          { type: "Capability", title: "Order management", description: "Handling orders.", quote: "" },
          // missing quote, fixed by the repair round
          { type: "Feature", title: "Weekly refund report", description: "Finance gets refunds weekly.", quote: "" },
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
    assert.equal(r.result.stats.rejected, 1, "the invented business rule has no supporting text, even after the repair round");
    const { nodes } = await store.loadAll();
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    assert.ok(!byId.has("RULE-refunds-above-500-eur-need-approval"));
    assert.match(getAutoBlock(byId.get("FEAT-weekly-refund-report").body, "sources"), /> Finance needs a weekly refund report\./, "repaired quote");
    const cap = byId.get("CAP-order-management");
    assert.ok(cap, "a grouping is grounded by its accepted children");
    assert.match(getAutoBlock(cap.body, "sources"), /cancel an order before it ships/);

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
    assert.equal(calls.length, 2, "extraction + one repair round, both cached");
    assert.equal(again.report.created.length + again.report.updated.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("intake: a capability named by several features is created; near-miss parent titles resolve", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    const kbRoot = path.join(root, "kb");
    await mkdir(path.join(kbRoot, "_assets/sources"), { recursive: true });
    await writeFile(
      path.join(kbRoot, "_assets/sources/notes.md"),
      "Customers place orders online.\nCustomers can cancel an order before it ships.\nWarehouse staff see stock levels before confirming.\nInvoices are emailed every month.\n",
    );
    const provider = {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async () =>
        JSON.stringify({
          items: [
            { type: "Feature", title: "Place an order online", parent: "Order management", quote: "Customers place orders online." },
            { type: "Feature", title: "Cancel an order", parent: "Order management", quote: "Customers can cancel an order before it ships." },
            { type: "Feature", title: "Show stock levels", parent: "Place an order", quote: "Warehouse staff see stock levels before confirming." },
            { type: "Feature", title: "Email invoices", parent: "Billing", quote: "Invoices are emailed every month." },
          ],
          questions: [],
        }),
    };
    const store = new KbStore(kbRoot);
    const [r] = await runDiscovery({ plugins: [intakePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: { for: () => provider } });
    const byId = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    const cap = byId.get("CAP-order-management");
    assert.ok(cap, "named by two features");
    assert.match(getAutoBlock(cap.body, "summary"), /Cancel an order, Place an order online/);
    assert.deepEqual(byId.get("FEAT-cancel-an-order").fm.edges.realizes, ["CAP-order-management"]);
    assert.ok(!byId.has("CAP-billing"), "one mention does not invent a grouping");
    assert.deepEqual(byId.get("FEAT-show-stock-levels").fm.edges.part_of, ["FEAT-place-an-order-online"], "near-miss title");
    assert.deepEqual(r.result.warnings, ['FEAT-email-invoices: parent "Billing" not found']);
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

test("intake: a failing model call fails the step and changes nothing; answers that worked are cached", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    const kbRoot = path.join(root, "kb");
    await mkdir(path.join(kbRoot, "_assets/sources"), { recursive: true });
    await writeFile(path.join(kbRoot, "_assets/sources/a.md"), "Customers must be able to cancel an order before it ships.\n");
    await writeFile(path.join(kbRoot, "_assets/sources/b.md"), "Finance needs a weekly refund report.\n");
    let calls = 0;
    const provider = {
      name: "flaky",
      isLocal: true,
      ping: async () => true,
      complete: async ({ prompt }) => {
        calls++;
        if (prompt.includes("refund")) throw new Error("the model started repeating itself");
        return JSON.stringify({ items: [{ type: "Feature", title: "Cancel an order", quote: "Customers must be able to cancel an order before it ships." }], questions: [] });
      },
    };
    const store = new KbStore(kbRoot);
    const run = () => runDiscovery({ plugins: [intakePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: { for: () => provider } });
    await assert.rejects(run(), /1 model call\(s\) failed, so nothing was changed[\s\S]*b\.md part 1\/1: the model started repeating itself/);
    assert.equal((await store.loadAll()).nodes.length, 0, "KB untouched");
    const before = calls;
    await assert.rejects(run());
    assert.equal(calls - before, 1, "only the failed call is repeated; the other answer comes from the cache");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("intake: a part whose answer loops is split in half and asked again", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    const kbRoot = path.join(root, "kb");
    await mkdir(path.join(kbRoot, "_assets/sources"), { recursive: true });
    const cancel = "Customers must be able to cancel an order before it ships.";
    const refund = "Finance needs a weekly refund report for every store.";
    const filler = (s) => `${s} ${"The team reviewed this point in the workshop and agreed on it. ".repeat(14)}`;
    await writeFile(path.join(kbRoot, "_assets/sources/brd.md"), `${filler(cancel)}\n\n${filler(refund)}\n`);
    const prompts = [];
    const provider = {
      name: "loops-on-long-parts",
      isLocal: true,
      ping: async () => true,
      complete: async ({ prompt }) => {
        prompts.push(prompt);
        if (prompt.includes(cancel) && prompt.includes(refund)) throw new Error("the model started repeating itself after 9000 characters");
        const items = [];
        if (prompt.includes(cancel)) items.push({ type: "Feature", title: "Cancel an order", quote: cancel });
        if (prompt.includes(refund)) items.push({ type: "Feature", title: "Weekly refund report", quote: refund });
        return JSON.stringify({ items, questions: [] });
      },
    };
    const store = new KbStore(kbRoot);
    await runDiscovery({ plugins: [intakePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: { for: () => provider } });
    const titles = (await store.loadAll()).nodes.filter((n) => n.fm.type === "Feature").map((n) => n.fm.title).sort();
    assert.deepEqual(titles, ["Cancel an order", "Weekly refund report"], "both halves answered; nothing lost");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an open decision is a question, never a requirement", () => {
  const req = (quote) => isOpenDecision({ type: "Requirement", quote });
  assert.equal(req("We still need to decide who approves refunds."), true);
  assert.equal(req("Who approves refunds?"), true);
  assert.equal(req("The approval limit is TBD."), true);
  assert.equal(req("It is unclear whether refunds need a second approver."), true);
  assert.equal(req("Warehouse staff must see stock levels before they confirm an order."), false);
  assert.equal(req("Only administrators may delete an order."), false);
  // people and questions themselves are not affected
  assert.equal(isOpenDecision({ type: "Role", quote: "We still need to decide who approves refunds." }), false);
});

test("intake: one title returned as several kinds becomes one item; open decisions become questions; type prefixes go", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-intake-"));
  try {
    const kbRoot = path.join(root, "kb");
    await mkdir(path.join(kbRoot, "_assets/sources"), { recursive: true });
    const text = "The operations manager must be able to export all orders to CSV.\nWe still need to decide who approves refunds.\n";
    await writeFile(path.join(kbRoot, "_assets/sources/notes.md"), text);
    const q = "The operations manager must be able to export all orders to CSV.";
    const provider = {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async () =>
        JSON.stringify({
          items: [
            { type: "Feature", title: "Feature: Export orders to CSV", description: "Export.", quote: q },
            { type: "Requirement", title: "Export orders to CSV", description: "Export.", quote: q },
            { type: "AcceptanceCriteria", title: "Export orders to CSV", description: "Export.", quote: q },
            { type: "Requirement", title: "Warehouse approves refunds", description: "Guess.", quote: "We still need to decide who approves refunds." },
            { type: "Role", title: "Role: Operations manager", description: "Exports orders.", quote: q },
          ],
          questions: [],
        }),
    };
    const store = new KbStore(kbRoot);
    await runDiscovery({ plugins: [intakePlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: { for: () => provider } });
    const ids = (await store.loadAll()).nodes.map((n) => n.fm.id).filter((id) => !id.startsWith("SRC-")).sort();
    assert.deepEqual(ids, ["FEAT-export-orders-to-csv", "ROLE-operations-manager"]);
    const src = (await store.loadAll()).nodes.find((n) => n.fm.id === "SRC-notes");
    assert.match(getAutoBlock(src.body, "extracted"), /We still need to decide who approves refunds\./);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("parseExtraction: a repeated key does not lose the items (qwen2.5:3b answers like this)", () => {
  const raw = '{"items":[{"type":"Feature","title":"Export orders","description":"d","quote":"q q q q"}],"questions":["Who?"],"items":[],"questions":[]}';
  const ex = parseExtraction(raw);
  assert.deepEqual(ex.items.map((x) => x.title), ["Export orders"]);
  assert.deepEqual(ex.questions, ["Who?"]);
  assert.deepEqual(parseExtraction('{"items":[{"type":"Role","title":"Role: Customers","description":"","quote":""}],"questions":[]}').items[0].title, "Customers");
});

test("parseExtraction: a broken object around a valid list keeps the list; nulls are dropped", () => {
  const raw = 'Sure! {"items":[null,{"type":"Role","title":"Customers","description":"","quote":"x"}],"questions":["Who approves refunds?"], oops}';
  const ex = parseExtraction(raw);
  assert.deepEqual(ex.items.map((x) => x.title), ["Customers"]);
  assert.deepEqual(ex.questions, ["Who approves refunds?"]);
});

test("a question must be about the text: invented questions are dropped", () => {
  const brd = "Customers must be able to place an order online. Only administrators may delete an order.";
  const meeting = "We still need to decide who approves refunds.";
  assert.equal(questionGrounded("Who approves refunds?", meeting), true);
  assert.equal(questionGrounded("We still need to decide who approves refunds.", meeting), true);
  assert.equal(questionGrounded("Who will be responsible for order validation?", brd), false);
  assert.equal(questionGrounded("Can administrators delete orders?", brd), true);
});

test("transcript speaker labels are not part of a question", () => {
  assert.equal(cleanQuestion("Priya (Product): We still need to decide who approves refunds."), "We still need to decide who approves refunds.");
  assert.equal(cleanQuestion("Who approves refunds?"), "Who approves refunds?");
});

/** A one-page PDF with the given content stream, fonts and stream filter, built the way PDF writers lay it out. */
function pdf(content, { filter = "flate", toUnicode } = {}) {
  const objs = [];
  const add = (s) => objs.push(s) && objs.length;
  const stream = (data, dict = "") => {
    let body = Buffer.from(data, "latin1");
    let f = "";
    if (filter === "flate") (body = deflateSync(body)), (f = "/Filter /FlateDecode");
    if (filter === "a85+flate") (body = Buffer.from(a85(deflateSync(body)), "latin1")), (f = "/Filter [ /ASCII85Decode /FlateDecode ]");
    return Buffer.concat([Buffer.from(`<< ${dict} ${f} /Length ${body.length} >>\nstream\n`, "latin1"), body, Buffer.from("\nendstream", "latin1")]);
  };
  const cmap = toUnicode ? add(stream(toUnicode)) : 0;
  const font = add(Buffer.from(`<< /Type /Font /Subtype ${toUnicode ? "/Type0 /Encoding /Identity-H" : "/Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding"}${cmap ? ` /ToUnicode ${cmap} 0 R` : ""} >>`));
  const contents = add(stream(content));
  const page = add(Buffer.from(`<< /Type /Page /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contents} 0 R >>`));
  add(Buffer.from(`<< /Type /Catalog /Pages ${page} 0 R >>`));
  return Buffer.concat([Buffer.from("%PDF-1.4\n"), ...objs.map((o, i) => Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from("\nendobj\n")])), Buffer.from("%%EOF\n")]);
}
function a85(buf) {
  let out = "";
  for (let i = 0; i < buf.length; i += 4) {
    const chunk = [...buf.subarray(i, i + 4)];
    const n = chunk.length;
    while (chunk.length < 4) chunk.push(0);
    let v = ((chunk[0] << 24) | (chunk[1] << 16) | (chunk[2] << 8) | chunk[3]) >>> 0;
    const digits = [];
    for (let k = 0; k < 5; k++) (digits.unshift(String.fromCharCode((v % 85) + 33)), (v = Math.floor(v / 85)));
    out += digits.slice(0, n + 1).join("");
  }
  return out + "~>";
}

test("pdf text: WinAnsi text through Flate and ASCII85, TJ word gaps, line moves, escapes", () => {
  const content = "BT /F1 12 Tf 72 700 Td (Donor import) Tj 0 -14 Td [(Three files merge to one donor)-250(\\(no duplicates\\))] TJ T* (Owners get a \\223follow-up\\224 queue.) Tj ET";
  const want = "Donor import\nThree files merge to one donor (no duplicates)\nOwners get a “follow-up” queue.";
  assert.equal(pdfText(pdf(content)), want);
  assert.equal(pdfText(pdf(content, { filter: "a85+flate" })), want);
});

test("pdf text: two-byte codes through the font's ToUnicode map; scans and other files refused", () => {
  const cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0003> <0020> <0011> <002E> endbfchar 1 beginbfrange <0024> <003D> <0041> endbfrange endcmap end end";
  // "DONOR GIFTS RECORDED." as glyph ids 0x24.. = A..Z, 0x03 space, 0x11 period
  const ids = (s) => [...s].map((c) => (c === " " ? "0003" : c === "." ? "0011" : (c.charCodeAt(0) - 65 + 0x24).toString(16).padStart(4, "0"))).join("");
  assert.equal(pdfText(pdf(`BT /F1 11 Tf <${ids("DONOR GIFTS RECORDED.")}> Tj ET`, { toUnicode: cmap })), "DONOR GIFTS RECORDED.");
  assert.throws(() => pdfText(pdf("q 100 0 0 100 0 0 cm /Im1 Do Q")), /no readable text/);
  assert.throws(() => pdfText(Buffer.from("PK\u0003\u0004 not a pdf")), /not a PDF/);
});
