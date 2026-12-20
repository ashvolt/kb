// Composed-document engine tests (spec §6). Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate, Graph } from "../dist/index.js";

const node = (id, type, title, edges = {}, extra = {}) => ({
  fm: { id, type, title, status: "draft", confidence: 0.5, origin: "human", tags: [], attrs: {}, edges, evidence: { code: [], runtime: [], sources: [] }, ...extra },
  body: `# ${title}\n\n## Summary\n<!-- kbx:auto:summary -->\n${title} does things. More detail.\n<!-- /kbx:auto:summary -->\n`,
  path: `x/${id}.md`,
});

// Two pages share a parent component (App) — undirected traversal would cross-link them.
const nodes = [
  node("PRD-shop", "Product", "Shop"),
  node("REQ-list", "Requirement", "List orders"),
  node("FEAT-orders", "Feature", "Orders", { satisfies: ["REQ-list"] }),
  node("PAGE-orders", "Page", "Orders page", { implements: ["FEAT-orders"], renders: ["CMP-orders"] }),
  node("PAGE-users", "Page", "Users page", { renders: ["CMP-users"] }),
  node("CMP-app", "Component", "App", { renders: ["CMP-orders", "CMP-users"] }),
  node("CMP-orders", "Component", "OrdersView", { calls: ["API-orders"] }),
  node("CMP-users", "Component", "UsersView", { calls: ["API-users"] }),
  node("API-orders", "Endpoint", "GET /orders"),
  node("API-users", "Endpoint", "GET /users"),
  node("TC-orders", "TestCase", "orders e2e", { verifies: ["FEAT-orders"] }),
];
const manifest = { spec: "0.1.0", product: "shop", view: "as-is", docs: [] };
const render = (t) => renderTemplate(t, { nodes, manifest, outPath: "_docs/t.md", templateName: "t" });

test("matrix follows edge direction (no cross-talk through shared parents)", () => {
  const { markdown } = render("```kbx\nmatrix:\n  rows: Page\n  cols: [Endpoint]\n  via: [renders, calls]\n```");
  const users = markdown.split("\n").find((l) => l.includes("Users page"));
  assert.match(users, /GET \/users/);
  assert.doesNotMatch(users, /GET \/orders/);
});

test("matrix ^rel walks backwards: requirement -> feature -> page -> api, test", () => {
  const { markdown } = render("```kbx\nmatrix:\n  rows: Requirement\n  cols: [Feature, Page, Endpoint, TestCase]\n  via: [^satisfies, ^implements, renders, calls, ^verifies]\n  depth: 4\n```");
  const row = markdown.split("\n").find((l) => l.includes("List orders"));
  for (const s of ["Orders]", "Orders page", "GET /orders", "orders e2e"]) assert.ok(row.includes(s), `row should include ${s}: ${row}`);
  assert.doesNotMatch(row, /GET \/users/);
});

test("table columns, relative links, summaries and substitutions", () => {
  const { markdown } = render("# {{product.title}}\n```kbx\ntable: Endpoint\ncolumns: [title, summary, in.calls]\n```");
  assert.match(markdown, /^# Shop$/m);
  assert.match(markdown, /\| \[GET \/orders\]\(\.\.\/x\/API-orders\.md\) \| GET \/orders does things\. \| \[OrdersView\]/);
});

test("bad directives become visible warnings, not crashes", () => {
  const r = render("```kbx\nlist: Nope\n```\n```kbx\nfrobnicate: 1\n```");
  assert.equal(r.warnings.length, 2);
  assert.match(r.markdown, /Template error:.*unknown node type "Nope"/);
});

test("tree and coverage", () => {
  const g = new Graph(nodes);
  assert.equal(g.select({ type: ["Page", "Endpoint"] }).length, 4);
  const cov = render("```kbx\ncoverage: { type: Feature, rel: verifies }\n```").markdown;
  assert.match(cov, /\*\*100%\*\* of Feature nodes \(1\/1\)/);
});

test("deprecated pages are left out of documents unless asked for; open questions list their source", () => {
  const extra = [
    node("ROLE-admin", "Role", "Administrator"),
    node("ROLE-typo", "Role", "Order management for a small shop", {}, { status: "deprecated" }),
    node("SRC-meeting", "Source", "meeting.vtt", {}, { attrs: { openQuestions: ["Who approves refunds?"] } }),
  ];
  const r = (t) => renderTemplate(t, { nodes: [...nodes, ...extra], manifest, outPath: "_docs/t.md", templateName: "t" }).markdown;
  const roles = r("```kbx\ntable: Role\ncolumns: [title]\n```");
  assert.match(roles, /Administrator/);
  assert.doesNotMatch(roles, /small shop/);
  assert.match(r("```kbx\nlist: { type: Role, status: deprecated }\n```"), /small shop/);
  assert.match(r("```kbx\nquestions: true\n```"), /^- Who approves refunds\? _\(from \[meeting\.vtt\]/m);
});

test("thread: one row per action and API, both directions, gaps; CSV with ids and safe cells", async () => {
  const { threadRows, threadTable, threadCsv } = await import("../dist/index.js");
  const at = (id, type, title, edges = {}, attrs = {}) => {
    const n = node(id, type, title, edges);
    n.fm.attrs = attrs;
    return n;
  };
  const ns = [
    at("PAGE-new", "Page", "New order", { renders: ["CMP-form"], implements: ["FEAT-buy"] }),
    at("CMP-form", "Component", "OrderForm"),
    at("FEAT-buy", "Feature", "Buy", { satisfies: ["REQ-buy"] }),
    at("REQ-buy", "Requirement", "Customers can order"),
    at("REQ-refund", "Requirement", "Customers can get a refund"),
    at("ACT-save", "Interaction", "Order Form: “Save” (submit)", { part_of: ["CMP-form"], calls: ["API-post"] }, {
      validations: [{ field: "email", rule: "required" }, { field: "email", rule: "email" }],
      reactions: [{ kind: "navigate", text: "/orders", branch: "success" }, { kind: "message", text: "Failed", branch: "error" }],
    }),
    at("ACT-export", "Interaction", "=HYPERLINK(\"x\")", { part_of: ["CMP-form"] }, { unresolvedCalls: ["GET /api/export"] }),
    at("API-post", "Endpoint", "POST /orders", { writes: ["ENT-order"] }, { method: "POST", dataAccess: [{ entity: "orders", op: "write", columns: ["email"] }] }),
    at("ENT-order", "Entity", "Order", {}, { table: "orders" }),
    at("TC-buy", "TestCase", "buy e2e", { verifies: ["API-post"] }),
  ];
  const g = new Graph(ns);
  const rows = threadRows(g);
  const save = rows.find((r) => r.action?.fm.id === "ACT-save");
  assert.deepEqual(save.screens.map((n) => n.fm.id), ["PAGE-new"]);
  assert.deepEqual(save.uiChecks, ["email: required, email"]);
  assert.deepEqual(save.data, ["writes orders (email)"]);
  assert.deepEqual([...save.features, ...save.requirements, ...save.tests].map((n) => n.fm.id), ["FEAT-buy", "REQ-buy", "TC-buy"]);
  assert.deepEqual(save.gaps, ["form checks not repeated on the server"]);
  const exp = rows.find((r) => r.action?.fm.id === "ACT-export");
  assert.deepEqual(exp.gaps, ["API not found: GET /api/export", "no test"], "same page as Buy: it traces to REQ-buy");
  // the other direction: a requirement no action reaches is still a row
  const refund = rows.find((r) => r.requirements[0]?.fm.id === "REQ-refund");
  assert.deepEqual(refund.gaps, ["nothing implements it", "no test"]);

  const md = threadTable(rows, (n) => `[${n.fm.title}](x)`, "_none_");
  assert.match(md, /\| \[New order\]\(x\) \| \[Order Form: “Save” \(submit\)\]\(x\) \| email: required, email \| \[POST \/orders\]\(x\) \|/);
  assert.match(md, /\*\*Gap:\*\* API not found: GET \/api\/export<br>no test/);

  const csv = threadCsv(rows);
  assert.ok(csv.startsWith("﻿Screen,Screen ID,"), "BOM for Excel");
  assert.match(csv, /,ACT-save,"email: required, email",POST \/orders,API-post,/);
  assert.match(csv, /,"'=HYPERLINK\(""x""\)",ACT-export,/, "a cell starting with = is not a formula");
  assert.equal(csv.split("\r\n").length - 2, rows.length);

  const { markdown } = renderTemplate("```kbx\nthread: Interaction\n```", { nodes: ns, manifest, outPath: "_docs/t.md", templateName: "t" });
  assert.match(markdown, /\| Screen \| Action \| Checked in the UI \|/);
});
