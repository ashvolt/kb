// The book: one narrative for the application and one page per capability with seven parts. Its numbers come from
// the KB and the reports (security as counts only), and the claims kbx understand checked in the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { Graph, docsOf, generateDocs, loadBookData, renderDirective } from "../dist/index.js";

const node = (id, type, edges = {}, attrs = {}, extra = {}) => ({ path: `x/${id}.md`, fm: { id, type, title: id, status: "approved", attrs, tags: [], edges, evidence: { code: [] }, ...extra }, body: "" });

const NODES = [
  node("PRD-app", "Product"),
  node("CAP-sign", "Capability"),
  node("CAP-bill", "Capability", {}, {}, { status: "proposed" }),
  node("CAP-old", "Capability", {}, {}, { status: "stale" }),
  node("FEAT-send", "Feature", { realizes: ["CAP-sign"] }),
  node("FEAT-pay", "Feature", { realizes: ["CAP-bill"] }),
  node("PAGE-send", "Page", { implements: ["FEAT-send"] }, { route: "/send" }, { evidence: { code: ["src/send.tsx#L1-L9"] } }),
  node("API-send", "Endpoint", { implements: ["FEAT-send"], writes: ["ENT-doc"] }, { method: "POST", path: "/api/send" }, { evidence: { code: ["src/api/send.ts#L1-L20"] } }),
  node("ENT-doc", "Entity"),
  node("API-pay", "Endpoint", { implements: ["FEAT-pay"] }, {}, { evidence: { code: ["src/api/pay.ts#L1"] } }),
  node("FLOW-send", "UserFlow", { calls: ["API-send"], navigates_to: ["PAGE-send"] }, { source: "recording", mode: "manual", openQuestions: ["Who may send for someone else?"] }),
  node("RULE-max", "BusinessRule", { guarded_by: [] }),
];

const DATA = {
  sla: { findings: [
    { id: "SLA-1", level: "high", title: "POST /api/send takes 4.1 s", fix: "add an index", workflows: [{ id: "FLOW-send" }], status: "open", seen: true },
    { id: "SLA-2", level: "low", title: "fixed one", workflows: [{ id: "FLOW-send" }], status: "fixed", seen: true },
  ] },
  debt: { findings: [
    { id: "DEBT-1", level: "medium", title: "src/api/send.ts is 900 lines", fix: "split it", where: ["src/api/send.ts"], status: "open", seen: true },
    { id: "DEBT-2", level: "low", title: "elsewhere", where: ["src/other.ts"], status: "open", seen: true },
  ] },
  security: { counts: { critical: 0, high: 2, medium: 1, low: 0 } },
  understanding: {
    capabilities: [{ id: "CAP-sign", title: "CAP-sign", workflows: ["FLOW-send"] }],
    workflows: { "FLOW-send": { id: "FLOW-send", title: "FLOW-send", claims: [{ text: "Only the owner may send a document.", kind: "permission", at: "src/api/send.ts:4" }, { text: "Sending stores the document.", kind: "data", at: "src/api/send.ts:9-12" }] } },
  },
};

const g = new Graph(NODES);
const link = (n) => `[${n.fm.title}](${n.path})`;
const draw = (spec, self, book = DATA) => renderDirective(spec, { g, link, self: self && g.byId.get(self), book });

test("book: health of one capability, and of the whole application with security as counts only", () => {
  const one = draw({ health: "this" }, "CAP-sign");
  assert.match(one, /\| high \| Speed \| POST \/api\/send takes 4\.1 s \(`SLA-1`\) \| add an index \|/);
  assert.match(one, /\| medium \| Technical debt \| src\/api\/send\.ts is 900 lines/);
  assert.ok(!one.includes("fixed one") && !one.includes("elsewhere"), "fixed findings and other code are left out");
  assert.match(draw({ health: "this" }, "CAP-bill"), /No open speed or technical debt finding/);
  const all = draw({ health: "all" });
  assert.match(all, /1 open finding: 1 high/);
  assert.match(all, /2 open findings: 1 medium, 1 low/);
  assert.match(all, /lists 3 signs of risk \(2 high, 1 medium\)\. Where they are is kept on the machine/);
  assert.match(draw({ health: "all" }, undefined, {}), /No speed report yet[\s\S]*No technical debt report yet[\s\S]*No security report yet/);
  assert.equal(draw({ health: "this", empty: "_none_" }, "CAP-sign", {}), "_none_");
});

test("book: proof, workflows, claims, gaps and next steps", () => {
  const proof = draw({ proof: "this" }, "CAP-sign");
  assert.match(proof, /\| \[FEAT-send\]\(x\/FEAT-send\.md\) \| recorded \|/);
  assert.match(proof, /2 claims about this capability checked against the code/);
  const all = draw({ proof: "all" });
  assert.match(all, /\| \[CAP-sign\]\(x\/CAP-sign\.md\) \| 1 \| 0 \| 0 \| 1 \| 0 \| 1 \| 2 \|/);
  assert.ok(!all.includes("CAP-old"), "stale capabilities are not in the book");

  assert.match(draw({ workflows: "this" }, "CAP-sign"), /- \[FLOW-send\]\(x\/FLOW-send\.md\) _\(recording\)_/);
  assert.match(draw({ understood: "this" }, "CAP-sign"), /\*\*\[FLOW-send\]\(x\/FLOW-send\.md\)\*\*\n\n- Only the owner may send a document\. \(`src\/api\/send\.ts:4`\)/);
  assert.equal(draw({ understood: "this", empty: "_no_" }, "CAP-bill"), "_no_");

  const gaps = draw({ gaps: "this" }, "CAP-bill");
  assert.match(gaps, /The capability is proposed/);
  assert.match(gaps, /No recording or test shows \[FEAT-pay\]/);
  assert.match(draw({ gaps: "all" }), /\| \[CAP-sign\]\(x\/CAP-sign\.md\) \| approved \| 0 \| 0 \| 1 \| 0 \|/);
  assert.match(draw({ gaps: "questions" }), /- Who may send for someone else\? _\(\[FLOW-send\]/);

  const next = draw({ nextsteps: true });
  assert.match(next, /\*\*Fix \(high, speed\):\*\* POST \/api\/send takes 4\.1 s\. add an index/);
  assert.match(next, /\*\*Look at the security report:\*\* 2 high signs of risk/);
  assert.match(next, /\*\*Approve or correct\*\* \[CAP-bill\]/);
  assert.match(next, /\*\*Record a workflow\*\* of \[CAP-bill\]/);
  assert.match(next, /\*\*Answer 1 open question\*\*/);

  const map = draw({ capmap: true });
  assert.match(map, /### CAP-sign\n\n- \*\*Workflows:\*\* \[FLOW-send\][\s\S]*- \*\*Screens:\*\* \[PAGE-send\][\s\S]*- \*\*APIs:\*\* \[API-send\][\s\S]*- \*\*Rules found in the code:\*\*\n {2}- Only the owner may send a document\./);
  assert.ok(!map.includes("Sending stores"), "only rules and permissions are listed as rules");
});

test("book: written by kbx docs with the capability pages, from the report files; book: false turns it off", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-book-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", NODES.map((n) => ({ id: n.fm.id, type: n.fm.type, title: n.fm.title, attrs: n.fm.attrs, edges: n.fm.edges, evidence: n.fm.evidence })));
    const { nodes } = await store.loadAll();
    const want = new Map(NODES.map((n) => [n.fm.id, n.fm.status]));
    for (const n of nodes) (n.fm.status = want.get(n.fm.id)), await store.write(n);
    await mkdir(path.join(store.root, "_reports"), { recursive: true });
    await writeFile(path.join(store.root, "_reports", "security-summary.json"), JSON.stringify({ counts: DATA.security.counts }));
    // the full security report is never read by the book, even when shared into the KB
    await writeFile(path.join(store.root, "_reports", "security.json"), JSON.stringify({ findings: [{ title: "SECRET_PLACE src/keys.ts:3" }] }));
    await mkdir(path.join(store.root, "_understand"), { recursive: true });
    await writeFile(path.join(store.root, "_understand", "understanding.json"), JSON.stringify(DATA.understanding));
    const bd = await loadBookData(store.root);
    assert.ok(bd.security && bd.understanding && !bd.sla && !bd.debt);
    assert.deepEqual(Object.keys(bd.security).sort(), ["counts", "generatedAt"]);

    const manifest = { spec: "0.1.0", product: "App", view: "as-is", docs: ["brd-capability"], layouts: [] };
    assert.deepEqual(docsOf(manifest).slice(0, 3), ["brd-capability", "book", "capability"]);
    assert.ok(docsOf(manifest).includes("business-start") && docsOf(manifest).includes("developer-run"));
    assert.deepEqual(docsOf({ ...manifest, book: false }), ["brd-capability"]);
    const r = await generateDocs({ store, manifest });
    assert.ok(r.written.includes("_docs/book.md"), r.written.join(", "));
    assert.ok(r.written.includes("_docs/capabilities/CAP-sign/index.md"));
    const book = await readFile(path.join(store.root, "_docs", "book.md"), "utf8");
    assert.match(book, /## 1\. What the application is for[\s\S]*## 5\. What is not known yet[\s\S]*# Appendix[\s\S]*## D\. Gaps and open questions/);
    assert.match(book, /3 signs of risk/);
    assert.ok(!book.includes("SECRET_PLACE"));
    assert.ok(!book.includes("CAP-old"));
    const page = await readFile(path.join(store.root, "_docs", "capabilities", "CAP-sign", "index.md"), "utf8");
    for (const h of ["1. Overview", "2. Workflows", "3. Requirements", "4. Design", "5. Proof", "6. Health", "7. Gaps"]) assert.ok(page.includes(`## ${h}`), h);
    assert.match(page, /Only the owner may send a document/);
    assert.match(page, /Its documents: .*\[Business Requirements\]\(brd\.md\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("book: capabilities by business area; a capability in more than 9 workflows; 10 capabilities with no areas", () => {
  const caps = Array.from({ length: 10 }, (_, i) => node(`CAP-${i}`, "Capability", i < 2 ? { part_of: ["AREA-sales"] } : {}));
  const feats = [node("FEAT-big", "Feature", { realizes: ["CAP-0"] })];
  const api = node("API-big", "Endpoint", { implements: ["FEAT-big"] });
  const flows = Array.from({ length: 10 }, (_, i) => node(`FLOW-${i}`, "UserFlow", { calls: ["API-big"] }, { source: "recording", steps: [{ n: 1, kind: "open", text: "open /a", screen: "A" }, { n: 2, kind: "click", text: "click “Upload document”" }, { n: 3, kind: "call", text: "POST /api/documents (201)", causedBy: 2 }] }));
  const big = new Graph([node("PRD-app", "Product"), node("AREA-sales", "Area", {}, {}, { status: "proposed" }), ...caps, ...feats, api, ...flows]);
  const d = (spec, self) => renderDirective(spec, { g: big, link, self: self && big.byId.get(self), book: {} });
  const map = d({ capmap: true });
  assert.match(map, /^\*\*Area: \[AREA-sales\]\(x\/AREA-sales\.md\)\*\* \(2 capabilities\)\n\n### CAP-0[\s\S]*### CAP-1\n[\s\S]*\*\*In no area yet\*\* \(8 capabilities\)\n\n### CAP-2/);
  const next = d({ nextsteps: true });
  assert.match(next, /\*\*Consider splitting\*\* \[CAP-0\]\(x\/CAP-0\.md\) \(10 workflows\)/);
  assert.match(next, /\*\*Approve or correct the business areas\*\* \[AREA-sales\]/);
  assert.doesNotMatch(next, /Group the 10 capabilities/, "some have an area already");
  assert.match(d({ workflows: "this" }, "CAP-0"), /- \[FLOW-0\]\(x\/FLOW-0\.md\) _\(recording\)_\n {2}Steps: 1\. Upload document/);
  const none = new Graph([node("PRD-app", "Product"), ...Array.from({ length: 10 }, (_, i) => node(`CAP-${i}`, "Capability"))]);
  assert.match(renderDirective({ nextsteps: true }, { g: none, link, book: {} }), /\*\*Group the 10 capabilities into business areas\*\*/);
});

test("next steps are honest: no features or no capabilities, and reports not run, are said; never 'nothing open'", () => {
  const empty = new Graph([]);
  const none = renderDirective({ nextsteps: true, empty: "NOTHING OPEN" }, { g: empty, link, book: {} });
  assert.match(none, /\*\*Group the code into features\*\*/);
  assert.match(none, /\*\*Not checked yet:\*\* speed .*technical debt .*security/);
  assert.doesNotMatch(none, /NOTHING OPEN/);
  const feat = new Graph([{ fm: { id: "FEAT-a", type: "Feature", title: "A", status: "draft", confidence: 0.5, tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], docs: [] } }, body: "", path: "x.md" }]);
  assert.match(renderDirective({ nextsteps: true }, { g: feat, link, book: {} }), /\*\*Group the 1 feature into capabilities\*\*/);
});
