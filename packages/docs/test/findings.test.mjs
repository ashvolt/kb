// The findings register, the questions queue and the impact of a change (book structure, P4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Graph, findings, questions, decisionQueue, findingsMarkdown, queueMarkdown, impactOf, impactMarkdown, prBlock, recordDecision, resolveTarget } from "../dist/index.js";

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
  n("ENT-order", "Entity", "Order", { collection: "orders" }),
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

test("the register: the button's word, what is sent, who sees and who may, changes with no check", () => {
  const fs = findings(g);
  const byId = Object.fromEntries(fs.map((f) => [f.id, f]));
  assert.deepEqual(Object.keys(byId).sort(), [
    "FND-cancel-order-removes-order",
    "FND-cancel-order-shown-to-all",
    "FND-create-order-never-sends-items",
    "FND-create-order-no-access-check",
    "FND-export-csv-shown-to-all",
    "FND-make-manager-no-access-check",
    "FND-put-billing-invoices-no-access-check",
  ]);
  const cancel = byId["FND-cancel-order-removes-order"];
  assert.equal(cancel.title, "“Cancel order” removes the order for good");
  assert.equal(cancel.layer, "business");
  assert.match(cancel.detail, /Order\.findByIdAndDelete.*api\/orders\.ts#L24/);
  assert.deepEqual(cancel.evidence, ["web/OrderPage.tsx#L18", "api/orders.ts#L24"]);
  const sends = byId["FND-create-order-never-sends-items"];
  assert.match(sends.title, /the form has no Items field/);
  assert.match(sends.why, /asks for Customer email; the system needs items and answers “Order needs at least one item”/);
  assert.deepEqual(sends.capabilities, [{ id: "CAP-sales", title: "Sales" }], "owners from the code chain");
  assert.match(byId["FND-export-csv-shown-to-all"].title, /Everyone who opens Orders sees “Export CSV”; only manager may use it/);
  // a screen only admins open, with no check in the system: the business reader's, said so
  const promote = byId["FND-make-manager-no-access-check"];
  assert.equal(promote.layer, "business");
  assert.match(promote.why, /shows it only to some people, but the system itself does not check/);
  // a creation anyone may make, and an API no screen calls: the developer's
  assert.equal(byId["FND-create-order-no-access-check"].layer, "code");
  assert.equal(byId["FND-put-billing-invoices-no-access-check"].layer, "code");
  // the admin page guard covers no server role here: no "shown to all" for Make manager
  assert.equal(byId["FND-make-manager-shown-to-all"], undefined);

  const biz = findingsMarkdown(fs, "business");
  assert.doesNotMatch(biz, /\/api\/|\.tsx|#L|findByIdAndDelete/, "no code in the business view");
  assert.match(biz, /2 more finding\(s\) only a developer can act on/);
  const dev = findingsMarkdown(fs, "developer");
  assert.match(dev, /### FND-put-billing-invoices-no-access-check/);
  assert.match(dev, /compared: the button's word against what the code does/);
});

test("questions: requirements no code is tied to, screens nobody recorded; one queue for each reader", () => {
  const qs = questions(g);
  const ids = qs.map((q) => q.id).sort();
  assert.ok(ids.includes("Q-where-is-see-stock-levels"), "See stock has no screen, API or component");
  assert.ok(!ids.includes("Q-where-is-cancel-an-order-before-it-ships"), "Manage orders is built: the Orders screen implements it");
  assert.ok(ids.includes("Q-users-as-the-code-shows"));
  assert.ok(!ids.includes("Q-order-as-the-code-shows"), "a test went through the Order screen");
  const biz = decisionQueue(findings(g), qs, "business");
  assert.ok(biz.every((x) => x.decide !== "developer"));
  assert.ok(biz.some((x) => x.id === "Q-where-is-see-stock-levels"));
  const dev = decisionQueue(findings(g), qs, "developer");
  assert.ok(dev.some((x) => x.id === "Q-users-as-the-code-shows"));
  assert.match(queueMarkdown(biz), /\| Item \| Why \| Affects \| Who decides \| Reference \|/);
});

test("decisions are kept with what they were decided on, and asked again when the code changes", async () => {
  const kb = await mkdtemp(path.join(tmpdir(), "kbx-findings-"));
  try {
    let r = await recordDecision(kb, g, "FND-cancel-order-removes-order", { status: "accepted", note: "  kept, for now ", by: "Ana" });
    assert.equal(r.finding.status, "accepted");
    r = await recordDecision(kb, g, "Q-where-is-see-stock-levels", { answer: "Not built yet: next quarter" });
    assert.equal(r.question.open, false);
    assert.deepEqual(await recordDecision(kb, g, "FND-nope", { status: "fixed" }), { error: "no finding FND-nope" });
    assert.match((await recordDecision(kb, g, "FND-cancel-order-removes-order", { status: "done" })).error, /status: open, accepted/);
    const ds = JSON.parse(await readFile(path.join(kb, "_findings", "decisions.json"), "utf8"));
    assert.deepEqual(Object.keys(ds), ["FND-cancel-order-removes-order", "Q-where-is-see-stock-levels"]);
    assert.equal(ds["FND-cancel-order-removes-order"].note, "kept, for now");
    assert.equal(findings(g, ds).find((f) => f.id === "FND-cancel-order-removes-order").status, "accepted");
    assert.ok(!decisionQueue(findings(g, ds), questions(g, { decisions: ds })).some((x) => x.id === "FND-cancel-order-removes-order"));
    // the handler changes: the decision is asked for again
    const changed = new Graph(NODES.map((x) => (x.fm.id === "API-cancel" ? { ...x, fm: { ...x.fm, attrs: { ...x.fm.attrs, dataAccess: [{ entity: "Order", op: "write", call: "Order.deleteOne", ref: "api/orders.ts#L30" }] } } } : x)));
    const again = findings(changed, ds).find((f) => f.id === "FND-cancel-order-removes-order");
    assert.deepEqual([again.status, again.reopened], ["open", true]);
    assert.match(findingsMarkdown(findings(changed, ds), "business"), /asked again: the code changed since it was accepted as it is/);
    assert.equal(decisionQueue(findings(changed, ds), [])[0].reopened, true, "asked again first");
    // taking it back
    await recordDecision(kb, g, "FND-cancel-order-removes-order", { status: "open" });
    assert.equal(JSON.parse(await readFile(path.join(kb, "_findings", "decisions.json"), "utf8"))["FND-cancel-order-removes-order"], undefined);
  } finally {
    await rm(kb, { recursive: true, force: true });
  }
});

test("impact: from an API, a table, a file or a function up to screens, parts, steps, features, findings and tests", () => {
  assert.deepEqual(resolveTarget(g, "DELETE /api/orders/:id").map((x) => x.fm.id), ["API-cancel"]);
  assert.deepEqual(resolveTarget(g, "orders").map((x) => x.fm.id), ["ENT-order"], "by collection");
  assert.deepEqual(resolveTarget(g, "web/OrderPage.tsx").map((x) => x.fm.id).sort(), ["ACT-cancel", "CMP-order"]);
  assert.deepEqual(resolveTarget(g, "cancel").map((x) => x.fm.id), ["ACT-cancel"], "a function in the handler chain");
  assert.deepEqual(resolveTarget(g, "/orders").map((x) => x.fm.id), ["PAGE-orders"]);

  const r = impactOf(g, "DELETE /api/orders/:id");
  assert.deepEqual(r.actions.map((a) => a.label), ["Cancel order"]);
  assert.deepEqual(r.screens.map((s) => s.id), ["PAGE-order"]);
  assert.deepEqual(r.regions.map((x) => x.id), ["PAGE-order#order-page"]);
  assert.deepEqual(r.steps.map((s) => [s.flow, s.n, s.test]), [["FLOW-cancel", 2, true]]);
  assert.deepEqual(r.tests.map((t) => t.id), ["FLOW-cancel"]);
  assert.deepEqual(r.findings.map((f) => f.id).sort(), ["FND-cancel-order-removes-order", "FND-cancel-order-shown-to-all"]);
  assert.deepEqual(r.rules.map((x) => x.text), ["Only admin (checked by the system)"]);

  const order = impactOf(g, "Order");
  assert.deepEqual(order.screens.map((s) => s.id).sort(), ["PAGE-order", "PAGE-orders"]);
  assert.deepEqual(order.features.map((f) => f.id), ["FEAT-orders"]);
  assert.deepEqual(order.capabilities.map((c) => c.id), ["CAP-sales"]);
  assert.ok(order.rules.some((x) => x.id === "RULE-items"));
  const md = impactMarkdown(order, "business");
  assert.match(md, /\*\*Capabilities:\*\* Sales\./);
  assert.match(md, /\*\*Workflows that go through it:\*\* Cancel an order \(a test\), step 2\./);
  assert.doesNotMatch(md, /PAGE-|ACT-|FND-/, "no ids for business readers");
  assert.match(impactMarkdown(order, "developer"), /Matched:.*\(ENT-order\)/);
  const pr = prBlock(order);
  assert.match(pr, /^<!-- kbx:impact -->/);
  assert.match(pr, /- Workflow steps: FLOW-cancel step 2/);
  assert.match(pr, /- Capabilities: CAP-sales/);
  assert.match(impactMarkdown(impactOf(g, "nothing"), "business"), /^Nothing in the KB matches “nothing”/);
});

test("what a person wrote on a page that the code does not show is a finding: the developer's on a code page, the analyst's on a rule", () => {
  const diffs = [{ at: "states[status].transitions[pending->paid]", person: '{"from":"pending","to":"paid"}', code: "not in the code", producer: "discovery.static" }];
  const nodes = NODES.map((x) =>
    x.fm.id === "ENT-order" ? { ...x, fm: { ...x.fm, attrs: { ...x.fm.attrs, codeDiffers: diffs } } } : x.fm.id === "RULE-items" ? { ...x, fm: { ...x.fm, attrs: { codeDiffers: [{ at: "minItems", person: "2", code: "1" }] } } } : x,
  );
  const fs = findings(new Graph(nodes));
  const ent = fs.find((f) => f.id === "FND-order-differs-from-code");
  assert.ok(ent, fs.map((f) => f.id).join(", "));
  assert.equal(ent.kind, "person-vs-code");
  assert.equal(ent.layer, "code");
  assert.equal(ent.decide, "developer");
  assert.match(ent.title, /What was written on “Order” differs from the code/);
  assert.match(ent.detail, /states\[status\]\.transitions\[pending->paid\]/);
  const rule = fs.find((f) => f.id === "FND-an-order-needs-at-least-one-item-differs-from-code");
  assert.equal(rule.layer, "business");
  assert.equal(rule.decide, "business analyst");
  assert.doesNotMatch(rule.title + rule.why, /RULE-|minItems/);
  // nothing differs: no such finding
  assert.ok(!findings(g).some((f) => f.kind === "person-vs-code"));
});
