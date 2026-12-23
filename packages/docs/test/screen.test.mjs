// The screen model: parts of a screen, what each is, its actions, conditions and ways in. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Graph, screenMarkdown, screenModel, screens } from "../dist/index.js";

const n = (id, type, title, attrs = {}, edges = {}, code = []) => ({
  fm: { id, type, title, status: "draft", confidence: 0.5, tags: [], attrs, edges, evidence: { code, runtime: [], docs: [] } },
  body: "",
  path: `${id}.md`,
});

// a dashboard (hub) with two cards from different parts of the product, a detail screen and the menu
const NODES = [
  n("PAGE-shell", "Page", "Menu and header", { shell: true }, { navigates_to: ["PAGE-dashboard", "PAGE-docs"] }),
  n("PAGE-dashboard", "Page", "Dashboard", { route: "/" }, { renders: ["CMP-dashboard-page"] }),
  n("PAGE-docs", "Page", "Documents", { route: "/documents" }, { renders: ["CMP-documents-page"] }),
  n("PAGE-doc", "Page", "Document", { route: "/documents/:id" }, { renders: ["CMP-document-page"], guarded_by: ["ROLE-signer"] }),
  n("ROLE-signer", "Role", "signer"),
  n("CMP-dashboard-page", "Component", "DashboardPage", { ui: { tags: ["main"], headings: ["Dashboard"] } }, { renders: ["CMP-waiting-card", "CMP-usage-card"] }, ["web/DashboardPage.tsx#L3"]),
  n("CMP-waiting-card", "Component", "WaitingCard", { uses: ["Card", "Tabs", "Tab"], ui: { tags: ["table"], headings: ["Documents waiting"] } }, { renders: ["CMP-doc-table"] }),
  n("CMP-usage-card", "Component", "UsageCard", { uses: ["Card", "BarChart"] }, { calls: ["API-usage"] }),
  n("CMP-documents-page", "Component", "DocumentsPage", {}, { renders: ["CMP-doc-table", "CMP-send-dialog"] }),
  n("CMP-doc-table", "Component", "DocTable", { ui: { tags: ["table"] } }),
  n("CMP-send-dialog", "Component", "SendDialog", { uses: ["Dialog", "Stepper"] }),
  n("CMP-document-page", "Component", "DocumentPage"),
  n("API-usage", "Endpoint", "GET /api/usage"),
  n("API-sign", "Endpoint", "POST /api/documents/:id/sign"),
  n("ACT-open-doc", "Interaction", "DocTable: link (click)", { element: { tag: "Link", label: "link to /documents/:id" }, event: "click", inList: true }, { part_of: ["CMP-doc-table"], navigates_to: ["PAGE-doc"] }, ["web/DocTable.tsx#L9"]),
  n("ACT-sign", "Interaction", "DocTable: Sign (click)", { element: { tag: "button", label: "Sign" }, event: "click", inList: true, condition: "doc.mine" }, { part_of: ["CMP-doc-table"], calls: ["API-sign"] }),
  n("ACT-upgrade", "Interaction", "UsageCard: Upgrade (click)", { element: { tag: "button", label: "Upgrade" }, event: "click", condition: 'plan !== "pro"' }, { part_of: ["CMP-usage-card"] }),
  n("ACT-export", "Interaction", "UsageCard: Export (click)", { element: { tag: "button", label: "Export CSV" }, event: "click" }, { part_of: ["CMP-usage-card"] }),
  n("ACT-filter", "Interaction", "DocumentsPage: choice (input)", { element: { tag: "select", label: "Choice: All, Signed" }, event: "input" }, { part_of: ["CMP-documents-page"] }),
  n("ACT-send", "Interaction", "SendDialog: Send (submit)", { element: { tag: "form", label: "Send" }, event: "submit" }, { part_of: ["CMP-send-dialog"] }),
];
const g = new Graph(NODES);

test("a hub screen: each card is a region with what it is built as and its own actions", () => {
  const m = screenModel(g, "PAGE-dashboard");
  assert.equal(m.regions.length, 1, "the screen's own component is the first region");
  const [root] = m.regions;
  assert.equal(root.name, "Dashboard");
  assert.deepEqual(root.regions.map((r) => r.name), ["Documents waiting", "Usage card"], "a heading names a part; else its component");
  const [waiting, usage] = root.regions;
  assert.deepEqual(waiting.patterns.map((p) => p.key), ["tabs", "card", "table"]);
  assert.deepEqual(usage.patterns.map((p) => p.key), ["card", "chart"]);
  assert.deepEqual(usage.reads, ["GET /api/usage"]);
  assert.deepEqual(usage.actions.map((a) => [a.label, a.kind, a.condition ?? ""]), [["Export CSV", "download", ""], ["Upgrade", "button", 'plan !== "pro"']]);
  // the table inside the card is a part of its own, and is shared with the Documents screen
  const table = waiting.regions[0];
  assert.equal(table.id, "PAGE-dashboard#doc-table");
  assert.deepEqual(table.alsoOn, ["PAGE-docs"]);
  assert.deepEqual(table.actions.map((a) => [a.label, a.kind]), [["link to /documents/:id", "row link"], ["Sign", "row button"]]);
  assert.equal(table.actions[0].leadsTo.screenTitle, "Document");
  assert.deepEqual(table.actions[1].leadsTo.api, ["POST /api/documents/:id/sign"]);
  assert.deepEqual(m.conditions, ["doc.mine", 'plan !== "pro"'], "in the order of the parts");
  assert.deepEqual(m.waysIn.map((w) => w.kind), ["start screen", "menu"]);
});

test("ways in, sequences and choices; the menu and header leads to its screens", () => {
  const doc = screenModel(g, "PAGE-doc");
  assert.equal(doc.needsId, true);
  assert.deepEqual(doc.roles, ["signer"]);
  assert.deepEqual(doc.waysIn.map((w) => w.from), ["a row on Dashboard, Documents"]);
  const docs = screenModel(g, "PAGE-docs");
  const dialog = docs.regions[0].regions.find((r) => r.component === "CMP-send-dialog");
  assert.deepEqual(dialog.patterns.map((p) => p.key), ["stepper", "dialog"]);
  assert.deepEqual(dialog.actions.map((a) => a.kind), ["submit"]);
  assert.deepEqual(docs.regions[0].actions.map((a) => a.kind), ["choice"]);
  const shell = screenModel(g, "PAGE-shell");
  assert.deepEqual(shell.leadsTo.map((p) => p.title), ["Dashboard", "Documents"]);
  assert.deepEqual(screens(g).map((p) => p.fm.id), ["PAGE-shell", "PAGE-dashboard", "PAGE-docs", "PAGE-doc"]);
  assert.equal(screenModel(g, "CMP-doc-table"), undefined, "only screens have a screen model");
});

test("the business view leaves out routes, code, components and APIs; the developer view has them", () => {
  const m = screenModel(g, "PAGE-dashboard");
  const biz = screenMarkdown(m, { view: "business" });
  assert.match(biz, /### Dashboard/);
  assert.match(biz, /#### Documents waiting/);
  assert.match(biz, /Built as: tabs, card, table\./);
  assert.match(biz, /\| Upgrade \| button \| — \| on a condition \| not yet \|/);
  assert.match(biz, /_Not recorded yet: the parts and actions above come from the code only\._/);
  assert.doesNotMatch(biz, /\/api\/|web\/|CMP-|Route|`/);
  const dev = screenMarkdown(m, { view: "developer" });
  assert.match(dev, /\*\*Route:\*\* `\/`/);
  assert.match(dev, /Component: CMP-dashboard-page \(`web\/DashboardPage\.tsx#L3`\)/);
  assert.match(dev, /\| Sign \| row button \| `POST \/api\/documents\/:id\/sign` \| `doc\.mine` \| not yet \|/);
});

test("recordings and tests: counts per action and part, how the app showed each part, actions the code missed, tabs, steps and paths", () => {
  const flow = (id, source, steps) => n(id, "UserFlow", id, { source, steps });
  const runs = [
    flow("FLOW-a", "recording", [
      { n: 1, kind: "open", text: "open /documents", page: "PAGE-docs" },
      { n: 2, kind: "select", text: "select “Choice: All, Signed”", page: "PAGE-docs", interaction: "ACT-filter" },
      { n: 3, kind: "click", text: "click “Next”", page: "PAGE-docs", unmatched: true, within: [{ kind: "dialog", name: "Send document" }, { kind: "step", name: "Add signers" }] },
      { n: 4, kind: "submit", text: "submit “Send”", page: "PAGE-docs", interaction: "ACT-send", within: [{ kind: "dialog", name: "Send document" }, { kind: "step", name: "Review" }] },
    ]),
    flow("FLOW-b", "recording", [
      { n: 1, kind: "submit", text: "submit “Send”", page: "PAGE-docs", interaction: "ACT-send", within: [{ kind: "dialog", name: "Send document" }, { kind: "tab", name: "Signers" }] },
    ]),
    flow("FLOW-t", "playwright", [{ n: 1, kind: "submit", text: "submit “Send”", page: "PAGE-docs", interaction: "ACT-send" }]),
    flow("FLOW-other", "recording", [{ n: 1, kind: "click", text: "click “Upgrade”", page: "PAGE-dashboard", interaction: "ACT-upgrade" }]),
  ];
  const g2 = new Graph([...NODES, ...runs]);
  const m = screenModel(g2, "PAGE-docs");
  assert.equal(m.runs.recordings, 2);
  assert.equal(m.runs.tests, 1);
  const root = m.regions[0];
  const dialog = root.regions.find((r) => r.component === "CMP-send-dialog");
  assert.deepEqual([dialog.actions[0].seen, dialog.actions[0].tested], [2, 1]);
  assert.deepEqual([dialog.seen, dialog.tested], [2, 1]);
  assert.deepEqual(dialog.seenAs, ["dialog Send document › step Review", "dialog Send document › tab Signers"], "the app's own name for the part confirms it");
  assert.equal(root.actions[0].seen, 1, "the filter");
  assert.deepEqual(m.runs.recordedOnly, [{ label: "Next", kind: "click", where: "dialog Send document › step Add signers", times: 1 }]);
  assert.deepEqual(m.runs.steps, ["Add signers", "Review"]);
  assert.deepEqual(m.runs.tabs, ["Signers"]);
  assert.deepEqual(m.runs.paths, [{ actions: ["Choice: All, Signed", "Next", "Send"], runs: 1 }, { actions: ["Send"], runs: 1 }]);
  const biz = screenMarkdown(m, { view: "business" });
  assert.match(biz, /In the running app: dialog Send document › step Review; dialog Send document › tab Signers\./);
  assert.match(biz, /\| Send \| submit \| — \| always \| 2 times, tested 1 \|/);
  assert.match(biz, /\| Next \| dialog Send document › step Add signers \| 1 \|/);
  assert.match(biz, /\*\*Steps, in the order people went through them:\*\* 1\. Add signers; 2\. Review\./);
  assert.match(biz, /- Choice: All, Signed › Next › Send \(1 recording\)/);
  assert.equal(screenModel(g2, "PAGE-dashboard").regions[0].regions[1].actions.find((a) => a.label === "Upgrade").seen, 1);
});
