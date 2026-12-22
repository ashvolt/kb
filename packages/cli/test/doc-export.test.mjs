// kbx export book | doc | report: Word and PDF files, diagrams drawn in a headless browser (playwright-core,
// the browser kbx records with), written to .kbx/exports. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(HERE, "../dist/bin.js");
const run = promisify(execFile);

test("kbx export: the book with its capability pages, a document and a workflow report as PDF and Word", { timeout: 120_000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-export-"));
  const kbx = (...args) => run(process.execPath, [BIN, ...args], { cwd: dir, env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }, timeout: 90_000 });
  try {
    await writeFile(path.join(dir, "kbx.config.json"), JSON.stringify({ repo: "." }));
    await mkdir(path.join(dir, "kb/_docs/capabilities/CAP-orders"), { recursive: true });
    await mkdir(path.join(dir, "kb/functional/flows"), { recursive: true });
    await writeFile(path.join(dir, "kb/kb.yaml"), "spec: 0.1.7\nproduct: Shop\nview: as-is\n");
    await writeFile(path.join(dir, "kb/_docs/book.md"), "# Shop: how it works\n\n## 1. What it is for\n\nSee [Orders](capabilities/CAP-orders/index.md).\n\n```mermaid\nflowchart LR\n  a[Shop] --> b[Orders]\n```\n");
    await writeFile(path.join(dir, "kb/_docs/capabilities/CAP-orders/index.md"), "# Orders\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```mermaid\nnot a diagram at all\n```\n");
    const steps = [
      { n: 1, kind: "open", text: "open /cart", screen: "Cart" },
      { n: 2, kind: "click", text: "click “Place order”" },
      { n: 3, kind: "call", text: "POST /api/orders (201)", status: 201, ms: 120, causedBy: 2 },
    ];
    await writeFile(path.join(dir, "kb/functional/flows/FLOW-order.md"), `---\nid: FLOW-order\ntype: UserFlow\ntitle: Place an order\nstatus: draft\nconfidence: 0.5\norigin: discovery.journeys\nattrs: ${JSON.stringify({ source: "recording", steps })}\n---\n\n# Place an order\n`);

    const book = await kbx("export", "book");
    assert.match(book.stdout, /book-\d{4}-\d\d-\d\d\.pdf[\s\S]*book-\d{4}-\d\d-\d\d\.docx/);
    assert.match(book.stdout, /1 of 2 diagram\(s\) could not be drawn/);
    const out = path.join(dir, ".kbx/exports");
    const files = await readdir(out);
    const pdf = await readFile(path.join(out, files.find((f) => f.endsWith(".pdf"))));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdf.length > 5000);
    const docx = await readFile(path.join(out, files.find((f) => f.endsWith(".docx"))));
    assert.equal(docx.subarray(0, 2).toString(), "PK");
    assert.ok(docx.includes(Buffer.from("word/media/diagram1.png")), "the diagram is a picture in the Word file");

    const report = await kbx("export", "report", "FLOW-order", "-f", "docx", "--developer", "-o", "reports/");
    assert.match(report.stdout, /reports[\\/]FLOW-order-\d{4}-\d\d-\d\d\.docx/);
    await assert.rejects(kbx("export", "report", "FLOW-order", "--real"), /not on this machine/);
    await assert.rejects(kbx("export", "doc", "../kb.yaml"), /name a Markdown file in kb\/_docs/);
    await assert.rejects(kbx("export", "book", "-f", "odt"), /--format: pdf, docx \(Word\) or both/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
