// Document sections (discover -p docs): template-driven, grounded in sources, stamped, TBD when unstated.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, readManifest, reconcile, writeManifest } from "@kbx/spec";
import { generateDocs } from "@kbx/docs";
import { checkAnswer, docsLimits, docsPlugin, readRepoFacts, runDiscovery, stackTable, styleNote, styleOf, styleProblem, withVoice, withoutCitations, writtenSections } from "../dist/index.js";

const BRD = `# Orders BRD

Today the sales desk re-keys every web order into the ERP by hand, which takes 12 minutes per order.
Mistakes in re-keyed orders cause about 40 customer complaints a month.
The goal is to cut order handling time to 3 minutes by June 2027.
Returns and exchanges are out of scope for this phase.
`;

const TEMPLATE = `---
each: Capability
out: capabilities/{id}/brief.md
---
# Brief: {{self.title}}

\`\`\`kbx
fill: problem
heading: Problem
ask: One sentence. Who is hurt and how.
\`\`\`

\`\`\`kbx
fill: value
heading: Business value
ask: The value with numbers.
\`\`\`

\`\`\`kbx
fill: scope-out
heading: Out of scope
ask: What is excluded.
format: list
\`\`\`

\`\`\`kbx
fill: decision
heading: Decision needed
ask: What decision is needed.
\`\`\`

\`\`\`kbx
fill: solution
heading: Proposed solution
ask: What the system does for it.
from: kb
\`\`\`

\`\`\`kbx
fill: tdd-design
heading: Key design choices
ask: Main technical choices.
from: code
of: product
format: list
\`\`\`
`;

const ANSWERS = {
  Problem: { text: "The sales desk re-keys every web order into the ERP by hand, taking 12 minutes per order.", quotes: ["Today the sales desk re-keys every web order into the ERP by hand, which takes 12 minutes per order."] },
  // invents a number twice (the repair round does not fix it): refused, written as TBD
  "Business value": { text: "Saves 250000 EUR a year.", quotes: ["The goal is to cut order handling time to 3 minutes by June 2027."] },
  "Out of scope": { items: ["Returns and exchanges"], quotes: ["Returns and exchanges are out of scope for this phase."] },
  "Decision needed": { missing: "Who must approve the project." },
  // each statement cites the facts it comes from, by their labels
  "Proposed solution": (p) => ({ text: `Customers cancel an order on the Orders page ${label(p, 'Feature "Cancel an order"')}. It sends the cancel request.${label(p, 'Feature "Cancel an order"')}` }),
  "Key design choices": (p) => ({ items: [`Angular frontend with an Express API ${label(p, "Frontend: Angular")}`, `PostgreSQL through node-postgres ${label(p, "node-postgres")}`] }),
};
const label = (prompt, fact) => prompt.match(new RegExp(`(\\[[KC]\\d+\\])[^\\n]*${fact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))?.[1] ?? "";

function fakeLlm() {
  const calls = [];
  const provider = {
    name: "fake",
    isLocal: true,
    ping: async () => true,
    complete: async ({ prompt }) => {
      const section = prompt.match(/^Section: (.+)$/m)?.[1];
      calls.push(section);
      const a = ANSWERS[section];
      return "```json\n" + JSON.stringify((typeof a === "function" ? a(prompt) : a) ?? { missing: "not stated" }) + "\n```";
    },
  };
  return { calls, router: { for: (t) => (t === "generate" ? provider : undefined) } };
}

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-docs-"));
  const store = new KbStore(path.join(root, "kb"));
  await writeManifest(store.root, { product: "Shop", docs: ["brief"] });
  await mkdir(store.abs("_templates"), { recursive: true });
  await writeFile(store.abs("_templates/brief.md"), TEMPLATE);
  await mkdir(store.abs("_assets/sources"), { recursive: true });
  await writeFile(store.abs("_assets/sources/orders-brd.md"), BRD);
  await writeFile(path.join(root, "package.json"), JSON.stringify({ name: "shop", engines: { node: ">=22" }, dependencies: { express: "^4.21.0", pg: "^8.13.0", "@angular/core": "^19.1.0" }, devDependencies: { jest: "^29.7.0" } }));
  await writeFile(path.join(root, ".env"), "DB_PASSWORD=hunter2\n");
  await writeFile(path.join(root, ".env.example"), "DB_HOST=localhost\nDB_PASSWORD=\n");
  await reconcile(store, "discovery.static", [
    { id: "PAGE-orders", type: "Page", title: "Orders page", attrs: { route: "/orders" }, edges: { implements: ["FEAT-cancel-an-order"] } },
  ]);
  await reconcile(store, "discovery.intake", [
    { id: "PRD-shop", type: "Product", title: "Shop" },
    { id: "SRC-orders-brd", type: "Source", title: "orders-brd.md", attrs: { path: "_assets/sources/orders-brd.md" }, status: "verified" },
    { id: "CAP-order-management", type: "Capability", title: "Order management", edges: { part_of: ["PRD-shop"] }, evidence: { sources: ["_assets/sources/orders-brd.md"] } },
    { id: "FEAT-cancel-an-order", type: "Feature", title: "Cancel an order", edges: { realizes: ["CAP-order-management"] }, blocks: { summary: { heading: "Summary", content: "Customers cancel an order on the Orders page, which sends the cancel request." } } },
  ]);
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

test("docs plugin: grounded sections, refused inventions, TBD + questions, stack from manifests, stamps", async () => {
  const { root, store, done } = await kb();
  try {
    const llm = fakeLlm();
    const run = () => runDiscovery({ plugins: [docsPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: llm.router });
    const [r] = await run();
    assert.deepEqual(r.result.warnings.filter((w) => !/answer not used/.test(w)), []);
    const cap = await store.read("business/capabilities/CAP-order-management.md");
    const block = (n, b) => getAutoBlock(n.body, b)?.replace(/^<!--.*-->\n/, "");

    assert.match(block(cap, "doc-problem"), /^The sales desk re-keys every web order/);
    assert.match(block(cap, "doc-problem"), /_From the sources: "Today the sales desk/);
    assert.match(block(cap, "doc-value"), /^_TBD: the model's last answer was refused \(states 250000/);
    assert.match(block(cap, "doc-scope-out"), /^- Returns and exchanges/);
    assert.match(block(cap, "doc-decision"), /^_TBD: the sources do not say who must approve the project\._$/);
    assert.match(block(cap, "doc-solution"), /^Customers cancel an order on the Orders page \(\[Cancel an order\]\(\.\.\/\.\.\/functional\/features\/FEAT-cancel-an-order\.md\)\)\. It sends the cancel request \(\[Cancel an order\]/);
    assert.match(block(cap, "doc-solution"), /each statement links to what it comes from/);
    // in the document the links point where the document's own links to those pages do
    await generateDocs({ store, manifest: await readManifest(store.root) });
    const brief = await readFile(store.abs("_docs/capabilities/CAP-order-management/brief.md"), "utf8");
    assert.match(brief, /on the Orders page \(\[Cancel an order\]\(\.\.\/\.\.\/\.\.\/functional\/features\/FEAT-cancel-an-order\.md\)\)\./);
    assert.deepEqual(cap.fm.attrs.docQuestions, ["Business value (Order management): The value with numbers.", "Decision needed (Order management): What decision is needed."]);
    assert.equal(cap.fm.status, "draft", "the page's status is not the sections' to change");
    assert.ok(cap.body.indexOf("## Problem") < cap.body.indexOf("## Notes"), "sections go above the human Notes");

    const prd = await store.read("business/products/PRD-shop.md");
    const stack = getAutoBlock(prd.body, "stack");
    assert.match(stack, /\| Frontend \| Angular \| 19\.1\.0 \| `package\.json` \|/);
    assert.match(stack, /\| Database access \| node-postgres \(pg\) \| 8\.13\.0 \|/);
    assert.match(block(prd, "doc-tdd-design"), /^- Angular frontend with an Express API$/m, "business readers get no file names as citations");

    // the second run asks again only where the last answer was refused; hand edits are kept
    const edited = cap.body.replace("The sales desk re-keys every web order", "Sales staff re-key each web order");
    await store.write({ ...cap, body: edited });
    llm.calls.length = 0;
    await run();
    assert.deepEqual(llm.calls.sort(), ["Business value", "Business value"], "refused answers are retried (with one repair round); the rest are current");
    const again = await store.read("business/capabilities/CAP-order-management.md");
    assert.match(again.body, /Sales staff re-key each web order/);
    assert.equal((again.body.match(/^## Problem$/gm) ?? []).length, 1);
  } finally {
    await done();
  }
});

test("writtenSections: what verify --critique checks, with the facts each writer saw", async () => {
  const { root, store, done } = await kb();
  try {
    const workDir = path.join(root, ".kbx");
    await runDiscovery({ plugins: [docsPlugin], repo: root, kb: store, workDir, llm: fakeLlm().router });
    const cap = await store.read("business/capabilities/CAP-order-management.md");
    await store.write({ ...cap, body: cap.body.replace("Returns and exchanges", "Returns, exchanges") });
    const { sections } = await writtenSections({ kb: store, repo: root, workDir });
    const by = Object.fromEntries(sections.map((x) => [`${x.node.fm.id} ${x.fill.key}`, x]));
    assert.deepEqual(Object.keys(by).sort(), ["CAP-order-management problem", "CAP-order-management solution", "PRD-shop tdd-design"], "TBD and hand-edited sections are not checked");
    const p = by["CAP-order-management problem"];
    assert.equal(p.text, "The sales desk re-keys every web order into the ERP by hand, taking 12 minutes per order.", "no stamp, no provenance note");
    assert.match(p.facts, /which takes 12 minutes per order/);
    assert.match(by["CAP-order-management solution"].facts, /Cancel an order/);
    assert.match(by["PRD-shop tdd-design"].facts, /Angular/);
  } finally {
    await done();
  }
});

test("no source covers a section: TBD without calling the model", async () => {
  const { root, store, done } = await kb();
  try {
    await rm(store.abs("_assets/sources/orders-brd.md"));
    const src = await store.read("sources/SRC-orders-brd.md").catch(() => undefined);
    if (src) await store.write({ ...src, fm: { ...src.fm, status: "deprecated" } });
    const llm = fakeLlm();
    await runDiscovery({ plugins: [docsPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: llm.router });
    assert.ok(!llm.calls.includes("Problem"), "nothing to quote: no model call");
    const cap = await store.read("business/capabilities/CAP-order-management.md");
    assert.match(getAutoBlock(cap.body, "doc-problem"), /_TBD: no source document or interview answer covers it yet/);
  } finally {
    await done();
  }
});

test("checkAnswer: quotes must be in the sources, numbers in the quotes, names in the facts", () => {
  const fill = { key: "value", heading: "Value", ask: "x", from: "sources", of: "this", format: "prose", cues: [] };
  assert.deepEqual(checkAnswer('{"missing":"The budget."}', fill, BRD), { missing: "the budget" });
  assert.match(checkAnswer('{"text":"It saves time.","quotes":["We will save a lot of time and money every week."]}', fill, BRD).problem, /none of its quotes is in the sources/);
  assert.match(checkAnswer('{"text":"It cuts handling to 2 minutes.","quotes":["The goal is to cut order handling time to 3 minutes by June 2027."]}', fill, BRD).problem, /states 2/);
  assert.match(checkAnswer('{"text":"Handling will probably drop.","quotes":["The goal is to cut order handling time to 3 minutes by June 2027."]}', fill, BRD).problem, /guesses/);
  assert.ok(checkAnswer('{"text":"Handling time drops to 3 minutes by June 2027.","quotes":["The goal is to cut order handling time to 3 minutes by June 2027."]}', fill, BRD).text);
  // a real sentence that does not answer the section (cues) is "not stated", not a section
  const out = { ...fill, key: "scope-out", format: "list", cues: ["out of scope", "exclude"] };
  assert.match(checkAnswer('{"items":["Online ordering"],"quotes":["The goal is to cut order handling time to 3 minutes by June 2027."]}', out, BRD).missing, /no quoted sentence mentions "out of scope"/);
  assert.ok(checkAnswer('{"items":["Returns and exchanges"],"quotes":["Returns and exchanges are out of scope for this phase."]}', out, BRD).text);
  const kb = { ...fill, from: "kb" };
  assert.match(checkAnswer('{"text":"Users press \\"Refund now\\" on the Orders page."}', kb, '- Page "Orders page"').problem, /names "Refund now"/);
  // prose is held to its word count, not to the list's line length: 100 words is fine, a 100-word list item is not
  const para = Array.from({ length: 20 }, () => "Orders flow through the page.").join(" ");
  assert.ok(para.length > 400);
  assert.ok(checkAnswer(JSON.stringify({ text: para }), kb, '- Page "Orders page"').text, "a long paragraph");
  assert.match(checkAnswer(JSON.stringify({ items: [para] }), { ...kb, format: "list" }, '- Page "Orders page"').problem, /longer than 400/);
});

test("repo facts: stack and config key names, never values or .env", async () => {
  const { root, done } = await kb();
  try {
    const facts = await readRepoFacts(root);
    const all = facts.lines.join("\n");
    assert.match(all, /\.env\.example: config keys DB_HOST, DB_PASSWORD \(names only\)/);
    assert.doesNotMatch(all, /hunter2/);
    assert.match(stackTable(facts.stack), /\| Testing \| jest \| 29\.7\.0 \|/);
    assert.match(stackTable(facts.stack), /\| Runtime \| Node\.js \| 22 \|/);
  } finally {
    await done();
  }
});

test("citations: every statement cites a fact; unknown labels refused; links to the pages", () => {
  const fill = { key: "solution", heading: "Solution", ask: "x", from: "kb", of: "this", format: "prose", cues: [] };
  const page = { fm: { id: "FEAT-cancel", title: "Cancel an order" }, path: "business/features/FEAT-cancel.md" };
  const facts = '- [K1] Feature "Cancel an order": Customers cancel an order on the Orders page.\n- [C1] Frontend: Angular (package.json)';
  const cite = { refs: new Map([["K1", { node: page }], ["C1", { file: "package.json" }]]), from: "business/capabilities/CAP-x.md", audience: "business" };
  // a label after the full stop belongs to its sentence; several labels in one bracket
  const ok = checkAnswer('{"text":"Customers cancel an order on the Orders page. [K1]"}', fill, facts, 0.8, cite);
  assert.match(ok.text, /^Customers cancel an order on the Orders page \(\[Cancel an order\]\(\.\.\/features\/FEAT-cancel\.md\)\)\./);
  assert.match(checkAnswer('{"text":"Customers cancel an order [K1, K9]."}', fill, facts, 0.8, cite).problem, /cites \[K9\], which is not one of the facts/);
  // strict first: a sentence without a source is refused; the second answer drops it
  assert.match(checkAnswer('{"text":"Customers cancel an order [K1]. Refunds are instant."}', fill, facts, 0.8, cite).problem, /1 of its 2 sentences cite no fact/);
  const lenient = checkAnswer('{"text":"Customers cancel an order [K1]. Refunds are instant."}', fill, facts, 0.8, { ...cite, lenient: true });
  assert.doesNotMatch(lenient.text, /Refunds/);
  assert.match(checkAnswer('{"text":"Customers cancel an order."}', fill, facts, 0.8, { ...cite, lenient: true }).problem, /cites no fact/);
  // a label's digits are not a number the facts must hold
  assert.ok(checkAnswer('{"items":["Cancel an order [K1]"]}', { ...fill, format: "list" }, facts, 0.8, cite).text);
  // file citations: shown to developers only
  const tech = checkAnswer('{"items":["Angular frontend [C1]"]}', { ...fill, from: "code", format: "list" }, facts, 0.8, { ...cite, audience: "technical" });
  assert.match(tech.text, /^- Angular frontend \(`package\.json`\)$/m);
  assert.match(checkAnswer('{"items":["Angular frontend [C1]"]}', { ...fill, from: "code", format: "list" }, facts, 0.8, cite).text, /^- Angular frontend$/m);
  assert.equal(withoutCitations("Customers cancel an order (`a.ts`, [Cancel an order](../features/FEAT-cancel.md))."), "Customers cancel an order.");
});

test("house style and limits", () => {
  const style = styleOf({ spelling: "uk", tone: "formal", prefer: { customer: "client", "": "x" }, avoid: ["simply", 3], notes: "Short sentences." });
  assert.deepEqual(style, { spelling: "uk", tone: "formal", notes: "Short sentences.", prefer: { customer: "client" }, avoid: ["simply"] });
  assert.equal(styleOf({}), undefined);
  const note = styleNote(style);
  assert.match(note, /British English spelling/);
  assert.match(note, /formal tone/);
  assert.match(note, /Say "client", never "customer"/);
  assert.match(note, /Never use these words: "simply"/);
  assert.match(withVoice("SYSTEM", "business", style), /^SYSTEM\n\n[\s\S]*House style of this team/);
  assert.doesNotMatch(withVoice("SYSTEM", "business"), /House style/);
  assert.match(styleProblem("Customers simply cancel.", style), /"customer" \(say "client"\), "simply"/);
  assert.equal(styleProblem("Clients cancel on the Customer portal.", style, ["Customer portal"]), undefined, "a page's own name may hold the word");
  assert.equal(styleProblem("Customers cancel.", undefined), undefined);

  assert.deepEqual(docsLimits(), { facts: 10000, perKind: 60, answerTokens: 1200 });
  assert.deepEqual(docsLimits({}, { service: "kiro" }), { facts: 30000, perKind: 150, answerTokens: 2000 });
  assert.deepEqual(docsLimits({ maxFacts: 50000, perKind: 1, answerTokens: "x" }, { service: "kiro" }), { facts: 50000, perKind: 5, answerTokens: 2000 });
});
