// Per-node templates (each/within), generated sections (fill), changes applied, gaps (spec §6.3). Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { Graph, fillGaps, generateDocs, parseTemplate, renderTemplate, templateFills } from "../dist/index.js";

const node = (id, type, title, edges = {}, extra = {}, body = "") => ({
  fm: { id, type, title, status: "draft", confidence: 0.5, origin: "human", tags: [], attrs: {}, edges, evidence: { code: [], runtime: [], sources: [] }, ...extra },
  body: `# ${title}\n\n## Summary\n${title} summary.\n${body}`,
  path: `x/${id}.md`,
});
const stamped = (block, text) => `\n## Section\n<!-- kbx:auto:${block} -->\n<!-- kbx:${block} inputs=aaaa out=bbbb -->\n${text}\n<!-- /kbx:auto:${block} -->\n`;

const nodes = [
  node("PRD-shop", "Product", "Shop"),
  node("STK-ops", "Stakeholder", "Ops team"),
  node("CAP-orders", "Capability", "Order management", { part_of: ["PRD-shop"], owned_by: ["STK-ops"] }, {}, stamped("doc-problem", "Orders are re-keyed by hand twice a day.") + stamped("doc-value", "_TBD: the sources do not say the value._") + "\n## Root cause\nThe ERP has no order API.\n"),
  node("CAP-billing", "Capability", "Billing", { part_of: ["PRD-shop"] }),
  node("FEAT-cancel", "Feature", "Cancel an order", { realizes: ["CAP-orders"], satisfies: ["REQ-cancel"] }),
  node("FEAT-invoice", "Feature", "Send invoices", { realizes: ["CAP-billing"] }),
  node("REQ-cancel", "Requirement", "Customers can cancel before shipping", { satisfies: ["OBJ-fast"] }),
  node("OBJ-fast", "Objective", "Faster order handling", { part_of: ["CAP-orders"] }),
  node("KPI-time", "Kpi", "Order handling time", { verifies: ["OBJ-fast"] }, { attrs: { baseline: "12 min", target: "3 min" } }),
  node("RISK-legacy", "Risk", "Legacy ERP sync may lag", { part_of: ["CAP-orders"] }, { attrs: { likelihood: "M", impact: "H" } }),
  node("PAGE-orders", "Page", "Orders page", { implements: ["FEAT-cancel"], calls: ["API-cancel"] }),
  node("API-cancel", "Endpoint", "POST /orders/:id/cancel", { writes: ["ENT-order"] }),
  node("ENT-order", "Entity", "Order"),
  node("ENT-invoice", "Entity", "Invoice"),
  node("CR-proj-12-cancel-reason", "CR", "PROJ-12 Add cancel reason", { changes: ["FEAT-cancel", "FEAT-invoice"] }, { status: "verified", attrs: { acceptedAt: "2026-12-10" } }),
  node("CR-open", "CR", "Open change", { changes: ["FEAT-cancel"] }, { status: "approved" }),
];
const manifest = { spec: "0.1.3", product: "shop", view: "as-is", docs: [] };
const self = nodes.find((n) => n.fm.id === "CAP-orders");
const render = (t, s = self) => renderTemplate(t, { nodes, manifest, outPath: "_docs/capabilities/CAP-orders/brd.md", templateName: "t", self: s });

test("capability scope: its features, objectives, KPIs, risks, requirements, screens, APIs and data, not another capability's", () => {
  const scope = new Graph(nodes).scope("CAP-orders");
  for (const id of ["CAP-orders", "FEAT-cancel", "OBJ-fast", "KPI-time", "RISK-legacy", "REQ-cancel", "PAGE-orders", "API-cancel", "ENT-order", "STK-ops", "CR-proj-12-cancel-reason"]) assert.ok(scope.has(id), `scope should include ${id}`);
  for (const id of ["CAP-billing", "FEAT-invoice", "ENT-invoice", "PRD-shop"]) assert.ok(!scope.has(id), `scope should not include ${id}`);
});

test("within: this and {{self.*}} in a per-node template", () => {
  const { markdown, warnings } = render("# BRD: {{self.title}} ({{self.id}})\n```kbx\ntable: { type: Feature, within: this }\ncolumns: [title]\n```\n```kbx\ntable: { type: Kpi, within: this }\ncolumns: [title, attrs.baseline, attrs.target]\n```");
  assert.deepEqual(warnings, []);
  assert.match(markdown, /^# BRD: Order management \(CAP-orders\)$/m);
  assert.match(markdown, /Cancel an order/);
  assert.doesNotMatch(markdown, /Send invoices/);
  assert.match(markdown, /\| \[Order handling time\]\([^)]*\) \| 12 min \| 3 min \|/);
  const bad = renderTemplate("```kbx\nlist: { type: Feature, within: this }\n```", { nodes, manifest, outPath: "_docs/x.md", templateName: "x" });
  assert.match(bad.warnings[0], /within: this needs a per-node template/);
});

test("fill shows the generated text without its stamp, TBD with the owner, and what to run when missing", () => {
  const md = render(["problem", "value", "scope-out"].map((k) => `\`\`\`kbx\nfill: ${k}\nheading: ${k}\nask: say it\n\`\`\``).join("\n")).markdown;
  assert.match(md, /^Orders are re-keyed by hand twice a day\.$/m);
  assert.doesNotMatch(md, /inputs=aaaa/);
  assert.match(md, /_TBD: the sources do not say the value\._ Owner: \[Ops team\]/);
  assert.match(md, /_TBD: not written yet\. Run `kbx book`/);
  assert.match(render("```kbx\nfill: Bad Key\nheading: x\nask: y\n```").warnings[0], /kebab-case/);
  // a person wrote the section on the page (no markers): their text is the section
  assert.match(render("```kbx\nfill: root-cause\nheading: Root cause\nask: why\n```").markdown, /^The ERP has no order API\.$/m);
});

test("changes applied: accepted CRs only, tracker key from the title, pages limited to the scope", () => {
  const md = render("```kbx\nchanges: this\n```").markdown;
  const row = md.split("\n").find((l) => l.includes("Add cancel reason"));
  assert.ok(row, md);
  assert.match(row, /\| PROJ-12 \| 2026-12-10 \| \[Cancel an order\]/);
  assert.doesNotMatch(row, /Send invoices/, "the billing feature is outside this capability");
  assert.doesNotMatch(md, /Open change/, "an approved, not accepted, CR is not applied yet");
  const all = renderTemplate("```kbx\nchanges: true\n```", { nodes, manifest, outPath: "_docs/tdd.md", templateName: "tdd" }).markdown;
  assert.match(all, /Send invoices/);
});

test("template front matter and fills are parsed and validated", () => {
  const t = "---\neach: Capability\nout: caps/{id}/brd.md\n---\n# x\n```kbx\nfill: problem\nheading: Problem\nask: Who is hurt.\n```\n```kbx\nfill: Nope\n```\n";
  assert.deepEqual(parseTemplate(t).meta, { each: "Capability", out: "caps/{id}/brd.md" });
  assert.deepEqual(templateFills(t).map((f) => [f.key, f.from, f.of, f.format]), [["problem", "sources", "this", "prose"]]);
  assert.throws(() => parseTemplate("---\neach: Nope\n---\n"), /unknown node type/);
  assert.throws(() => parseTemplate("---\neach: CR\nout: ../x.md\n---\n"), /relative \.md path/);
});

test("fill gaps: missing and TBD sections per capability", () => {
  const t = "---\neach: Capability\n---\n```kbx\nfill: problem\nheading: Problem\nask: a\n```\n```kbx\nfill: value\nheading: Value\nask: b\n```";
  const gaps = fillGaps([{ name: "brd-capability", text: t }], nodes).map((g) => `${g.node.fm.id}:${g.fill.key}:${g.why}`);
  assert.deepEqual(gaps.sort(), ["CAP-billing:problem:missing", "CAP-billing:value:missing", "CAP-orders:value:tbd"]);
});

test("generateDocs writes one document per capability and removes the one of a retired capability", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-each-"));
  try {
    const store = new KbStore(root);
    for (const n of nodes) await store.write({ fm: n.fm, body: n.body });
    const m = { ...manifest, docs: ["brd-capability", "tdd", "cr"], layouts: [] };
    const r = await generateDocs({ store, manifest: m });
    assert.deepEqual(r.warnings, []);
    for (const f of ["_docs/capabilities/CAP-orders/brd.md", "_docs/capabilities/CAP-billing/brd.md", "_docs/tdd.md", "_docs/crs/CR-proj-12-cancel-reason.md", "_docs/crs/CR-open.md"]) assert.ok(r.written.includes(f), `${f} written: ${r.written}`);
    const brd = await readFile(store.abs("_docs/capabilities/CAP-orders/brd.md"), "utf8");
    assert.match(brd, /^# Business Requirements: Order management$/m);
    assert.match(brd, /Legacy ERP sync may lag/);
    assert.match(brd, /Orders are re-keyed by hand/);
    assert.doesNotMatch(brd, /Template error/);
    const cr = await readFile(store.abs("_docs/crs/CR-proj-12-cancel-reason.md"), "utf8");
    assert.match(cr, /Cancel an order/);
    assert.doesNotMatch(await readFile(store.abs("_docs/tdd.md"), "utf8"), /Template error/);

    // the product BRD and the SDLC tree link each capability to its BRD, and each CR to its page
    const m2 = { ...m, docs: ["brd", ...m.docs], layouts: ["sdlc"] };
    await generateDocs({ store, manifest: m2 });
    const product = await readFile(store.abs("_docs/brd.md"), "utf8");
    assert.match(product, /\| Documents \|/);
    assert.match(product, /\[Business Requirements\]\(capabilities\/CAP-orders\/brd\.md\)/);
    const catalog = await readFile(store.abs("_sdlc/02-Product/Capability-Catalog/README.md"), "utf8");
    assert.match(catalog, /\[Business Requirements\]\(\.\.\/\.\.\/\.\.\/_docs\/capabilities\/CAP-orders\/brd\.md\)/);
    const decisions = await readFile(store.abs("_sdlc/12-Governance/Decisions/README.md"), "utf8");
    assert.match(decisions, /\[Change request\]\(\.\.\/\.\.\/\.\.\/_docs\/crs\/CR-open\.md\)/);
    assert.doesNotMatch(brd, /\]\(brd\.md\)/, "a document does not link to itself");

    // retire billing: its BRD goes, a file people put there stays
    const billing = (await store.loadAll()).nodes.find((n) => n.fm.id === "CAP-billing");
    await store.write({ ...billing, fm: { ...billing.fm, status: "deprecated" } });
    await mkdir(store.abs("_docs/capabilities/CAP-x"), { recursive: true });
    await writeFile(store.abs("_docs/capabilities/CAP-x/brd.md"), "# mine\n");
    const r2 = await generateDocs({ store, manifest: m });
    assert.deepEqual(r2.removed, ["_docs/capabilities/CAP-billing/brd.md", "_docs/capabilities/CAP-billing/index.md"]);
    assert.ok(!existsSync(store.abs("_docs/capabilities/CAP-billing/brd.md")));
    assert.ok(existsSync(store.abs("_docs/capabilities/CAP-x/brd.md")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
