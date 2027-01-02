// kbx ready: the checklist a feature must pass to be built from the KB alone (build 5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Graph, readiness, readinessAll, readinessFalls, readinessMarkdown, scopeOf } from "../dist/index.js";

const n = (id, type, title, attrs = {}, edges = {}, o = {}) => ({
  fm: { id, type, title, status: o.status ?? "draft", confidence: 0.5, tags: [], attrs, edges, evidence: { code: o.code ?? [], runtime: o.runtime ?? [], docs: [] } },
  body: o.body ?? "",
  path: `${id}.md`,
});
const code = [{ file: "api/orders.ts", lines: [1, 9] }];

/** A feature that lacks most of what a rebuild needs. */
const THIN = [
  n("FEAT-orders", "Feature", "Manage orders", {}, { satisfies: ["REQ-place"] }),
  n("REQ-place", "Requirement", "Place an order"),
  n("MOD-orders", "Module", "Orders"),
  n("PAGE-orders", "Page", "Orders", {}, { part_of: ["MOD-orders"], calls: ["API-post"] }, { code }),
  n("API-post", "Endpoint", "POST /api/orders", { method: "POST", path: "/api/orders", auth: ['requireRole("clerk")'], responses: [201] }, { part_of: ["MOD-orders"], writes: ["ENT-order"] }, { code }),
  n("ENT-order", "Entity", "Order", { fields: [{ name: "id", type: "string" }, { name: "customerId", type: "string" }, { name: "status", type: "string" }], states: [{ field: "status", values: ["new", "paid"], transitions: [] }] }, { part_of: ["MOD-orders"] }, { code }),
  n("RULE-items", "BusinessRule", "An order needs one item", {}, { part_of: ["MOD-orders"] }),
];

/** The same feature filled in: every item answered. */
const FULL = [
  n("FEAT-orders", "Feature", "Manage orders", { none: ["integrations"] }, { satisfies: ["REQ-place"] }),
  n("REQ-place", "Requirement", "Place an order"),
  n("MOD-orders", "Module", "Orders"),
  n("PAGE-orders", "Page", "Orders", { states: [{ name: "empty" }] }, { part_of: ["MOD-orders"], calls: ["API-post"], implements: ["FEAT-orders"] }, { code }),
  n("ROLE-clerk", "Role", "Clerk"),
  n("API-post", "Endpoint", "POST /api/orders", { method: "POST", path: "/api/orders", auth: ['requireRole("clerk")'], contract: { request: { path: [], query: [], body: { ref: "ENT-order" } }, responses: [{ status: 201, meaning: "created", seen: true, body: { ref: "ENT-order" } }, { status: 403, meaning: "refused: not allowed", seen: false }], access: ["clerk"] } }, { part_of: ["MOD-orders"], writes: ["ENT-order"], guarded_by: ["ROLE-clerk", "RULE-items"] }, { code }),
  n(
    "ENT-order",
    "Entity",
    "Order",
    {
      fields: [
        { name: "id", type: "string", key: "primary", required: true },
        { name: "customerId", type: "string", required: true, references: "ENT-customer" },
        { name: "status", type: "string", required: true },
      ],
      states: [{ field: "status", values: ["new", "paid"], initial: "new", transitions: [{ from: "new", to: "paid" }] }],
    },
    { part_of: ["MOD-orders"] },
    { code },
  ),
  n("RULE-items", "BusinessRule", "An order needs one item", {}, { part_of: ["MOD-orders"] }, { status: "approved" }),
  n("AC-items", "AcceptanceCriteria", "No items, refused", {}, { verifies: ["RULE-items"] }),
  n("AC-place", "AcceptanceCriteria", "An order is placed", {}, { verifies: ["REQ-place"] }),
  n("NFR-fast", "NFR", "The order list loads in under 2 seconds", {}, { traces_to: ["PAGE-orders"] }),
];

test("a thin feature: the scope is proposed from its module, and each item says what it lacks", () => {
  const g = new Graph(THIN);
  const s = scopeOf(g, g.byId.get("FEAT-orders"));
  assert.equal(s.confirmed, false);
  assert.match(s.how, /MOD-orders/);
  for (const id of ["PAGE-orders", "API-post", "ENT-order", "RULE-items", "REQ-place"]) assert.ok(s.ids.includes(id), id);
  assert.ok(!s.ids.includes("MOD-orders"));

  const r = readiness(g, g.byId.get("FEAT-orders"));
  const by = Object.fromEntries(r.items.map((i) => [i.key, i]));
  assert.equal(r.gate.n, 0);
  assert.equal(r.gate.grade, "missing");
  assert.equal(by.fields.grade, "pass");
  assert.equal(by.keys.grade, "missing");
  assert.deepEqual(by.relations.missing, ["ENT-order.customerId: points at what?"]);
  assert.match(by.lifecycle.missing[0], /no first state, no moves/);
  assert.match(by.rules.missing[0], /not tied to the code, not confirmed/);
  assert.match(by.roles.missing[0], /names no role/);
  assert.match(by.screens.missing[0], /not seen running/);
  assert.match(by.contracts.missing[0], /what the answer carries is not known, request body not known/);
  assert.equal(by.integrations.grade, "missing");
  assert.equal(by.nfr.grade, "missing");
  assert.equal(by.criteria.missing.length, 2);
  assert.equal(by.current.grade, "missing");
  assert.equal(r.score, 2.5); // fields, no open question, and half of the contract (a success answer)
  assert.match(readinessMarkdown(r), /\| 0 \| Scope confirmed \| no \|/);
});

test("a filled-in feature with its scope confirmed passes every item; 'none' confirmed counts", () => {
  const nodes = FULL.map((x) => (x.fm.id === "FEAT-orders" ? { ...x, fm: { ...x.fm, attrs: { ...x.fm.attrs, includes: FULL.map((y) => y.fm.id).filter((id) => !["FEAT-orders", "MOD-orders"].includes(id)), includesConfirmed: true } } } : x));
  const g = new Graph(nodes);
  const drift = { noPin: false, pinned: "abc1234567", changed: [], missing: [], nodes: [] };
  const r = readiness(g, g.byId.get("FEAT-orders"), { drift, findings: [] });
  assert.deepEqual(r.items.filter((i) => i.grade !== "pass").map((i) => `${i.n} ${i.missing.join("; ")}`), []);
  assert.equal(r.score, 13);
  assert.equal(r.gate.grade, "pass");
  assert.deepEqual(r.items.find((i) => i.key === "integrations").have, ["confirmed: none"]);

  // code changed under a page in scope: item 13 falls
  const stale = readiness(g, g.byId.get("FEAT-orders"), { drift: { ...drift, changed: ["api/orders.ts"], nodes: ["API-post"] } });
  assert.match(stale.items.find((i) => i.key === "current").missing[0], /API-post: its code changed/);

  // an open finding on the scope; for a rebuild, a decided one still needs fix, keep or drop
  const f = { id: "FND-x", about: ["API-post"], status: "accepted", decision: { status: "accepted" } };
  assert.equal(readiness(g, g.byId.get("FEAT-orders"), { drift, findings: [{ ...f, status: "open" }] }).items[11].grade, "missing");
  assert.equal(readiness(g, g.byId.get("FEAT-orders"), { drift, findings: [f] }).items[11].grade, "pass");
  assert.match(readiness(g, g.byId.get("FEAT-orders"), { drift, findings: [f], rebuild: true }).items[11].missing[0], /no rebuild decision/);
  assert.equal(readiness(g, g.byId.get("FEAT-orders"), { drift, findings: [{ ...f, decision: { status: "accepted", rebuild: "fix" } }], rebuild: true }).items[11].grade, "pass");
});

test("a feature that links to nothing passes nothing", () => {
  const g = new Graph([n("FEAT-empty", "Feature", "A monthly revenue report")]);
  const r = readiness(g, g.byId.get("FEAT-empty"), { findings: [] });
  assert.equal(r.score, 0);
});

test("readiness falls: the change's own feature stops accept, a neighbour only warns", () => {
  const before = readinessAll(new Graph(FULL));
  // the change drops the role on the API and the criterion on the rule
  const after = FULL.filter((x) => x.fm.id !== "AC-items").map((x) => (x.fm.id === "API-post" ? { ...x, fm: { ...x.fm, edges: { ...x.fm.edges, guarded_by: ["RULE-items"] } } } : x));
  const a = readinessAll(new Graph(after));
  const own = readinessFalls(before, a, ["API-post"]);
  assert.deepEqual(
    own.map((x) => [x.item, x.own]),
    [
      ["6 Roles for every guarded API", true],
      ["11 Acceptance criteria per rule and requirement", true],
    ],
  );
  assert.ok(readinessFalls(before, a, ["PAGE-elsewhere"]).every((x) => !x.own));
});
