// Sign-off per layer: asked again only when that layer's facts change; the pull-request block (book structure, P6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Graph, recordSignoff, signoffRows, signoffsMarkdown, layerFacts, impactOf, mergeImpacts, prBlock, groundMarkdown } from "../dist/index.js";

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
/** The same KB with one node changed. */
const changed = (id, f) => new Graph(NODES.map((x) => (x.fm.id === id ? f(structuredClone(x)) : x)));

test("a sign-off is asked again only when its own layer changes", async () => {
  const kb = await mkdtemp(path.join(tmpdir(), "kbx-signoff-"));
  try {
    for (const layer of ["business", "code"]) {
      const r = await recordSignoff(kb, g, "PAGE-orders", layer, { by: layer === "code" ? "Dev" : "Ana", note: " checked ", now: "2026-12-23T10:00:00Z" });
      assert.equal(r.row.state, "signed");
    }
    const signed = JSON.parse(await readFile(path.join(kb, "_signoffs", "signoffs.json"), "utf8"));
    assert.equal(signed["PAGE-orders"].business.by, "Ana");
    assert.equal(signed["PAGE-orders"].business.note, "checked");
    const biz = signed["PAGE-orders"].business.facts;
    assert.ok(biz.includes("action Create order: submit"), biz.join("\n"));
    assert.ok(biz.some((f) => /^system behind Create order: no check; changes Order; needs items \(“Order needs at least one item”\)$/.test(f)), biz.join("\n"));
    assert.ok(!biz.some((f) => /\.tsx|#L|\/api\//.test(f)), "no code in the business layer");
    const state = (graph) => Object.fromEntries(signoffRows(graph, signed).map((r) => [r.layer, r.state]));
    assert.deepEqual(state(g), { business: "signed", code: "signed" });

    // the handler moves down its file: nothing to check
    assert.deepEqual(state(changed("API-create", (x) => ((x.fm.evidence.code = ["api/orders.ts#L40-L44"]), x))), { business: "signed", code: "signed" });
    // the handler moves to another file: the developer checks again, the business does not
    const moved = changed("API-create", (x) => ((x.fm.evidence.code = ["api/routes/create-order.ts#L3"]), x));
    assert.deepEqual(state(moved), { business: "signed", code: "check again" });
    const row = signoffRows(moved, signed).find((r) => r.layer === "code");
    assert.match(row.changed.added[0], /create-order\.ts/);
    // the button is reworded: the business checks again, the code is the same
    const reworded = changed("ACT-create", (x) => ((x.fm.attrs.element.label = "Place order"), x));
    assert.deepEqual(state(reworded), { business: "check again", code: "signed" });
    const b = signoffRows(reworded, signed).find((r) => r.layer === "business");
    assert.equal(b.changed.added[0], "action Place order: submit");
    assert.equal(b.changed.removed[0], "action Create order: submit");
    // who may use it changes: both
    const role = changed("API-export", (x) => ((x.fm.attrs.auth = ['requireRole("finance")']), x));
    assert.deepEqual(state(role), { business: "check again", code: "check again" });
    // the screen is gone
    assert.deepEqual(state(new Graph(NODES.filter((x) => x.fm.id !== "PAGE-orders"))), { business: "gone", code: "gone" });

    const md = signoffsMarkdown(signoffRows(reworded, signed), "business");
    assert.match(md, /\| Orders \| Ana \| 2026-12-23 \| \*\*check again\*\*: now action Place order: submit; now system behind Place order[^|]*; was action Create order: submit; [^|]*\| PAGE-orders \|/);
    assert.doesNotMatch(md, /code \|/, "the business view shows the business layer only");
    assert.match(signoffsMarkdown(signoffRows(moved, signed), "developer"), /\| Orders \| code \| Dev \|/);
    const c = groundMarkdown("completeness", "business", { g: reworded, link: (x) => x.fm.id, book: { signoffs: signed } });
    assert.match(c, /\| Signed by a person \| 0 still true, 1 to check again \|/);

    assert.deepEqual(await recordSignoff(kb, g, "PAGE-orders", "ux"), { error: "layer: business or code" });
    assert.match((await recordSignoff(kb, g, "NOPE-1", "code")).error, /nothing to sign as NOPE-1/);
    assert.deepEqual(await recordSignoff(kb, g, "PAGE-orders", "code", { remove: true }), { removed: true });
    const left = JSON.parse(await readFile(path.join(kb, "_signoffs", "signoffs.json"), "utf8"));
    assert.deepEqual(Object.keys(left["PAGE-orders"]), ["business"]);
  } finally {
    await rm(kb, { recursive: true, force: true });
  }
});

test("a part of a screen and a feature can be signed; the impact of a change names them per layer", () => {
  const part = layerFacts(g, "PAGE-orders#new-order-form", "business");
  assert.ok(part?.includes("action Create order: submit"), String(part));
  const feat = layerFacts(g, "FEAT-orders", "business");
  assert.ok(feat.some((f) => f.startsWith("Feature Manage orders")));
  assert.ok(feat.some((f) => f.startsWith("BusinessRule An order needs at least one item")));
  const signed = { "FEAT-orders": { business: { at: "x", hash: "h", facts: [] } }, "PAGE-users": { code: { at: "x", hash: "h", facts: [] } } };
  const r = impactOf(g, "POST /api/orders", { signed });
  assert.ok(r.signoffs.some((s) => s.id === "FEAT-orders" && s.layer === "business"), JSON.stringify(r.signoffs));
  assert.ok(!r.signoffs.some((s) => s.id === "PAGE-users"), "the users screen is not reached");
  const two = mergeImpacts([r, impactOf(g, "PATCH /api/users/:id", { signed }), r], "the changes since main");
  assert.equal(two.target, "the changes since main");
  assert.equal(two.signoffs.filter((s) => s.id === "FEAT-orders").length, 1);
  assert.ok(two.signoffs.some((s) => s.id === "PAGE-users" && s.layer === "code"));
  assert.match(prBlock(two), /- To check again: .*FEAT-orders \(business\).*PAGE-users \(code\)/);
});
