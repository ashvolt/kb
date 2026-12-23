// The business and the developer book: the same shared rows, one document per ground (book structure, P5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { Graph, groundMarkdown, generateDocs, BUSINESS_DOCS, DEVELOPER_DOCS } from "../dist/index.js";

const n = (id, type, title, attrs = {}, edges = {}, code = []) => ({
  fm: { id, type, title, status: "draft", confidence: 0.5, tags: [], attrs, edges, evidence: { code, runtime: [], docs: [] } },
  body: "",
  path: `${id}.md`,
});

// a small shop with the problems the book's panel found in the sample app
const NODES = [
  n("CAP-sales", "Capability", "Sales"),
  n("FEAT-orders", "Feature", "Manage orders", {}, { realizes: ["CAP-sales"] }),
  n("FEAT-stock", "Feature", "See stock", {}, {}),
  n("REQ-cancel", "Requirement", "Cancel an order before it ships", {}, {}),
  n("REQ-stock", "Requirement", "See stock levels", {}, {}),
  n("RULE-items", "BusinessRule", "An order needs at least one item", {}, { part_of: ["FEAT-orders"] }),
  n("PAGE-orders", "Page", "Orders", { route: "/orders" }, { renders: ["CMP-orders"], implements: ["FEAT-orders"] }),
  n("PAGE-order", "Page", "Order", { route: "/orders/:id" }, { renders: ["CMP-order"] }),
  n("PAGE-users", "Page", "Users", { route: "/admin/users" }, { renders: ["CMP-users"], guarded_by: ["ROLE-admin"] }),
  n("ROLE-admin", "Role", "admin"),
  n("CMP-orders", "Component", "OrdersPage", {}, { renders: ["CMP-new-order"] }, ["web/OrdersPage.tsx#L3"]),
  n("CMP-new-order", "Component", "NewOrderForm", {}, { implements: ["FEAT-orders"] }, ["web/NewOrderForm.tsx#L1"]),
  n("CMP-order", "Component", "OrderPage", {}, {}, ["web/OrderPage.tsx#L1"]),
  n("CMP-users", "Component", "UsersPage", {}, {}, ["web/UsersPage.tsx#L1"]),
  n("FORM-new-order", "Form", "Orders: New order", { fields: [{ name: "customerEmail", label: "Customer email" }], submit: "Create order" }, { part_of: ["PAGE-orders"] }),
  n("ENT-order", "Entity", "Order", { collection: "orders", fields: [{ name: "customerEmail", type: "String" }, { name: "status", type: "String" }], states: [{ field: "status", values: ["pending", "shipped", "cancelled"], initial: "pending", transitions: [{ to: "cancelled", from: ["pending"], by: "API-cancel" }] }] }, { part_of: ["MOD-orders"] }, ["api/models/order.ts#L3"]),
  n("MOD-orders", "Module", "Orders"),
  n("SVC-web", "Service", "web", { repoPath: "web", role: "web", runtime: "Node.js", language: ["TypeScript"], framework: "React", configKeys: ["API_URL"], holds: { pages: 3 } }, { depends_on: ["SVC-api"] }, ["web/package.json"]),
  n("SVC-api", "Service", "api", { repoPath: "api", role: "api", runtime: "Node.js", language: ["TypeScript"], ports: [3000], dataStores: ["MongoDB"], configKeys: ["MONGO_URL", "JWT_SECRET"], holds: { endpoints: 4, entities: 2 } }, {}, ["api/package.json"]),
  n("ENT-user", "Entity", "User"),
  n("API-create", "Endpoint", "POST /api/orders", { method: "POST", rawPath: "/api/orders", validation: [{ field: "items", rule: "notEmpty", message: "Order needs at least one item", in: "body" }], dataAccess: [{ entity: "Order", op: "write", call: "Order.create", ref: "api/orders.ts#L20" }] }, { writes: ["ENT-order"] }, ["api/orders.ts#L18-L21"]),
  n("API-cancel", "Endpoint", "DELETE /api/orders/:param", { method: "DELETE", rawPath: "/api/orders/:id", auth: ['requireRole("admin")'], dataAccess: [{ entity: "Order", op: "write", call: "Order.findByIdAndDelete", ref: "api/orders.ts#L24" }] }, { writes: ["ENT-order"] }, ["api/orders.ts#L23-L26"]),
  n("API-export", "Endpoint", "GET /api/orders/export", { method: "GET", rawPath: "/api/orders/export", auth: ['requireRole("manager")'] }, { reads: ["ENT-order"] }, ["api/orders.ts#L28"]),
  n("API-promote", "Endpoint", "PATCH /api/users/:param", { method: "PATCH", rawPath: "/api/users/:id", dataAccess: [{ entity: "User", op: "write", call: "User.findByIdAndUpdate" }] }, { writes: ["ENT-user"] }, ["api/users.ts#L6"]),
  n("API-invoice", "Endpoint", "PUT /billing/invoices", { method: "PUT" }, {}, ["billing/main.py#L23"]),
  n("ACT-create", "Interaction", "NewOrderForm: Create order (submit)", { element: { tag: "form", label: "Create order" }, event: "submit" }, { part_of: ["CMP-new-order"], calls: ["API-create"] }, ["web/NewOrderForm.tsx#L11"]),
  n("ACT-cancel", "Interaction", "OrderPage: Cancel order (click)", { element: { tag: "button", label: "Cancel order" }, event: "click", chain: ["OrderPage.cancel"] }, { part_of: ["CMP-order"], calls: ["API-cancel"] }, ["web/OrderPage.tsx#L18"]),
  n("ACT-export", "Interaction", "OrdersPage: Export CSV (click)", { element: { tag: "button", label: "Export CSV" }, event: "click" }, { part_of: ["CMP-orders"], calls: ["API-export"] }, ["web/OrdersPage.tsx#L14"]),
  n("ACT-promote", "Interaction", "UsersPage: Make manager (click)", { element: { tag: "button", label: "Make manager" }, event: "click", inList: true }, { part_of: ["CMP-users"], calls: ["API-promote"] }, ["web/UsersPage.tsx#L10"]),
  n("FLOW-cancel", "UserFlow", "Cancel an order", { source: "playwright", steps: [{ n: 1, kind: "open", text: "open /orders/1", page: "PAGE-order" }, { n: 2, kind: "click", text: "click “Cancel order”", interaction: "ACT-cancel", page: "PAGE-order" }] }),
];
NODES.find((x) => x.fm.id === "FEAT-orders").fm.edges.satisfies = ["REQ-cancel"];
NODES.find((x) => x.fm.id === "FEAT-stock").fm.edges.satisfies = ["REQ-stock"];
const g = new Graph(NODES);
const ctx = { g, link: (x) => `[${x.fm.title}](x/${x.fm.id}.md)`, book: {} };
const md = (s, view = "business", within) => groundMarkdown(s, view, { ...ctx, within });
/** What a business document never shows: routes, files, handlers, API paths, code values, commands. */
const CODE = /\/api\/|\.tsx?\b|#L\d|requireRole|findByIdAndDelete|`|\bkbx\b|ACT-|API-/;

test("access: shown to and allowed to, in words for the business, with the check and its line for developers", () => {
  const biz = md("access");
  assert.match(biz, /\*\*Roles the code names:\*\* admin, manager\./);
  assert.match(biz, /\| Order \| Cancel order \| everyone who opens the screen \| only admin \| FND-cancel-order-shown-to-all \|/);
  assert.match(biz, /\| Users \| Make manager \| admin \(who open the screen\) \| anyone: no check found \| FND-make-manager-no-access-check \|/);
  // a code-only finding is not referenced in the business view
  assert.match(biz, /\| Orders \| Create order \| everyone who opens the screen \| anyone: no check found \|  \|/);
  assert.match(biz, /\| \[Manage orders\]\(x\/FEAT-orders\.md\) \| (all|\d of \d actions|none) \|/);
  assert.doesNotMatch(biz.replace(/\(x\/[^)]+\)/g, ""), CODE);
  const dev = md("access", "developer");
  assert.match(dev, /\| Cancel order \(`ACT-cancel`\) \| everyone who opens the screen \| `DELETE \/api\/orders\/:param` \| `requireRole\("admin"\)` \| `api\/orders\.ts#L23-L26` \| FND-cancel-order-shown-to-all \|/);
  assert.match(dev, /\*\*Writes with no access check found\*\* \(3 of 5 APIs\)/);
  assert.match(dev, /- `PUT \/billing\/invoices` in `billing\/main\.py#L23`/);
});

test("objects: statuses and moves in words, with values and the writing code for developers", () => {
  const biz = md("objects");
  assert.match(biz, /### Order\n/);
  assert.match(biz, /Part of Orders\. Holds personal data \(customer email\)\./);
  assert.match(biz, /\*\*Its status:\*\* pending, shipped, cancelled; a new one starts as pending\./);
  assert.match(biz, /\| pending \| cancelled \| not known: no feature is tied to it \|/, "no feature owns the action that calls the API");
  assert.match(biz, /\*\*Words that do not match the code:\*\* “Cancel order” removes the order for good \(FND-cancel-order-removes-order\)/);
  assert.doesNotMatch(biz.replace(/\(x\/[^)]+\)/g, ""), CODE);
  const dev = md("objects", "developer");
  assert.match(dev, /Table `orders`, defined in `api\/models\/order\.ts#L3`\. Fields: `customerEmail` String, `status` String\./);
  assert.match(dev, /\| `pending` \| `cancelled` \| `DELETE \/api\/orders\/:param` \(`api\/orders\.ts#L23-L26`\) \|/);
});

test("screens, findings, queue, where, run, tests: one row set, two documents", () => {
  const scr = md("screens");
  assert.match(scr, /## Orders\n/);
  assert.doesNotMatch(scr.replace(/\(x\/[^)]+\)/g, ""), /\/orders|Route|\.tsx/);
  assert.match(md("screens", "developer"), /\*\*Route:\*\* `\/orders`/);
  assert.match(md("findings"), /2 more finding\(s\) only a developer can act on/);
  assert.match(md("queue"), /Q-where-is-see-stock-levels/);
  assert.match(md("top"), /^1\. \*\*/);
  const where = md("where", "business", "FEAT-orders");
  assert.match(where, /\| Orders › New order form › Create order \| submit \| always \| from the code \|/);
  assert.match(md("findings", "business", "FEAT-orders"), /the form has no Items field/);
  assert.throws(() => md("where"), /within: this/);

  const run = md("run", "developer");
  assert.match(run, /\*\*Prerequisites:\*\* Node\.js, MongoDB \(a client library for it is used\)\./);
  assert.ok(run.indexOf("[api]") < run.indexOf("[web]"), "the API starts before the screens");
  assert.match(run, /`MONGO_URL`, `JWT_SECRET`/);
  assert.match(run, /the code in `billing` has no manifest/);
  assert.match(run, /the roles `admin`, `manager`/);
  const parts = md("parts");
  assert.match(parts, /\| web \| 3 screens \| people \|/);
  assert.match(parts, /\| api \| 4 services to other parts, the data of 2 kinds of record \| web \|/);
  assert.match(md("system", "developer"), /2 of 5 APIs check access in their handler; 1 of 5 check what they are sent/);
  const tests = md("tests", "developer");
  assert.match(tests, /\| `POST \/api\/orders` \| anyone \(no check found\) \| — \(no check found\) \| `items` \(notEmpty\) \|/);
  assert.match(md("placement"), /\| is a quick action or a summary \| a card on an existing hub screen \|/);
  assert.doesNotMatch(md("placement"), /kbx/);
  assert.match(md("placement", "developer"), /kbx impact <target> --pr/);
  const c = md("completeness");
  assert.match(c, /\| Capabilities \| 1: 0 confirmed by a person, 1 proposed \|/);
  assert.match(c, /\| Findings open \| 5 for the business, 2 more only a developer can act on \|/);
});

test("kbx docs writes both books with the book; business documents hold no code", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-grounds-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", NODES.map((x) => ({ id: x.fm.id, type: x.fm.type, title: x.fm.title, attrs: x.fm.attrs, edges: x.fm.edges, evidence: x.fm.evidence })));
    const r = await generateDocs({ store, manifest: { spec: "0.1.0", product: "Shop", view: "as-is", docs: [], layouts: [] } });
    assert.deepEqual(r.warnings.filter((w) => /template|directive/i.test(w)), []);
    const biz = (await readdir(path.join(store.root, "_docs", "business"))).sort();
    assert.deepEqual(biz, ["access.md", "asked-and-built.md", "catalogue.md", "changes.md", "decisions.md", "features", "health.md", "objects.md", "product.md", "screens.md", "start-here.md"]);
    assert.equal(BUSINESS_DOCS.length, 11);
    assert.equal(DEVELOPER_DOCS.length, 11);
    assert.equal((await readdir(path.join(store.root, "_docs", "developer"))).length, 11);
    for (const f of biz.filter((x) => x.endsWith(".md"))) {
      const text = (await readFile(path.join(store.root, "_docs", "business", f), "utf8")).replace(/<!--[\s\S]*?-->/g, "").replace(/\]\([^)]+\)/g, "]").replace(/```mermaid[\s\S]*?```/g, "");
      assert.doesNotMatch(text, CODE, f);
      assert.doesNotMatch(text, /Template error/, f);
    }
    const brief = await readFile(path.join(store.root, "_docs", "business", "features", "FEAT-orders.md"), "utf8");
    assert.match(brief, /# Feature brief: Manage orders/);
    assert.match(brief, /Orders › New order form › Create order/);
    const start = await readFile(path.join(store.root, "_docs", "developer", "start-here.md"), "utf8");
    assert.match(start, /\[product on a page\]\(\.\.\/business\/product\.md\)/);
    for (const f of await readdir(path.join(store.root, "_docs", "developer"))) assert.doesNotMatch(await readFile(path.join(store.root, "_docs", "developer", f), "utf8"), /Template error/, f);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
