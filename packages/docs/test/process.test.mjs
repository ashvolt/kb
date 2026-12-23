// The process flow of a feature: drawn from the code, marked by recordings, tests, checked rules and people's edits. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Graph, processModel, processMermaid, processNotes, renderDirective, runFlow } from "../dist/index.js";

const n = (id, type, title, edges = {}, attrs = {}, code = [], status = "draft") => ({ fm: { id, type, title, status, confidence: 0.5, origin: "discovery.static", edges, attrs, evidence: { code, runtime: [], sources: [] }, tags: [] }, body: "", path: `x/${id}.md` });

const recorded = (id, role, steps, extra = {}) => n(id, "UserFlow", id, { part_of: ["FEAT-cancel"] }, { source: "recording", role, steps, ...extra });

function kb({ runs = true, test = false, pageStatus = "draft" } = {}) {
  return [
    n("CAP-orders", "Capability", "Order management"),
    n("FEAT-cancel", "Feature", "Cancel an order", { part_of: ["CAP-orders"], realizes: ["CAP-orders"] }),
    n("FEAT-batch", "Feature", "Nightly batch", { part_of: ["CAP-orders"] }),
    n("PAGE-orders", "Page", "My orders", { implements: ["FEAT-cancel"], navigates_to: ["PAGE-detail"] }, { route: "/orders" }, [], pageStatus),
    n("PAGE-detail", "Page", "Order details", { implements: ["FEAT-cancel"] }, { route: "/orders/:id" }),
    n("ACT-view", "Interaction", "View", { part_of: ["PAGE-orders"], calls: ["API-get"], navigates_to: ["PAGE-detail"] }, { element: { label: "View" }, event: "click" }),
    n("ACT-sort", "Interaction", "Sort", { part_of: ["PAGE-orders"] }, { element: { label: "Sort" }, event: "click" }),
    n("ACT-cancel", "Interaction", "Cancel", { part_of: ["PAGE-detail"], calls: ["API-cancel"], navigates_to: ["PAGE-orders"] }, {
      element: { label: "Cancel order" },
      event: "click",
      validations: [{ field: "reason", rule: "required", message: "Please give a reason" }],
      reactions: [{ kind: "message", text: "Order cancelled", branch: "success" }, { kind: "message", text: "This order has already shipped", branch: "error" }],
    }),
    n("API-get", "Endpoint", "GET /api/orders/:id", { reads: ["ENT-order"] }, { method: "GET", path: "/api/orders/:id" }),
    n("API-cancel", "Endpoint", "POST /api/orders/:id/cancel", { writes: ["ENT-order", "ENT-refund"] }, { method: "POST", path: "/api/orders/:id/cancel", validation: [{ field: "status", rule: "not shipped", status: "409" }] }, ["src/orders/cancel.service.ts:12-48"]),
    n("ENT-order", "Entity", "Order", {}, { table: "orders", states: [{ field: "status", values: ["PLACED", "CANCELLED"], transitions: [{ to: "CANCELLED", from: ["PLACED"], by: "API-cancel" }] }] }),
    n("ENT-refund", "Entity", "Refund", {}, { table: "refunds" }),
    ...(runs
      ? [
          recorded("FLOW-customer", "Customer", [
            { n: 1, kind: "open", text: "open", page: "PAGE-orders" },
            { n: 2, kind: "click", text: "click “View”", interaction: "ACT-view", page: "PAGE-orders" },
            { n: 3, kind: "call", text: "call", endpoint: "API-get", causedBy: 2, status: 200, ms: 140 },
            { n: 4, kind: "open", text: "open", page: "PAGE-detail" },
            { n: 5, kind: "click", text: "click “Cancel order”", interaction: "ACT-cancel", page: "PAGE-detail" },
            { n: 6, kind: "call", text: "call", endpoint: "API-cancel", causedBy: 5, status: 200, ms: 1650 },
            { n: 7, kind: "open", text: "open", page: "PAGE-orders" },
            { n: 8, kind: "click", text: "click “Export”", page: "PAGE-orders" },
            { n: 9, kind: "call", text: "call", endpoint: "API-get", causedBy: 8, status: 200, ms: 90 },
          ]),
          recorded("FLOW-support", "Support agent", [
            { n: 1, kind: "open", text: "open", page: "PAGE-detail" },
            { n: 2, kind: "click", text: "click “Cancel order”", interaction: "ACT-cancel", page: "PAGE-detail" },
            { n: 3, kind: "call", text: "call", endpoint: "API-cancel", causedBy: 2, status: 409 },
          ]),
        ]
      : []),
    ...(test ? [n("FLOW-test", "UserFlow", "Test run: cancel", { part_of: ["FEAT-cancel"] }, { source: "trace", mode: "test", steps: [{ n: 1, kind: "open", text: "open", page: "PAGE-orders" }] })] : []),
  ];
}

const box = (m, id) => m.boxes.find((b) => b.id === id);
const linked = (m, from, to, label) => m.links.some((l) => l.from === from && l.to === to && (label === undefined || l.label === label));
const tech = { view: "technical" };

test("the business process: who does what, the system's checks, what it changes, the outcomes; no screens, no clicks", () => {
  const m = processModel(new Graph(kb({ runs: false })), "FEAT-cancel");
  assert.equal(m.view, "business");
  assert.ok(m.boxes.every((b) => b.state === "code"), "from the code alone: all dashed");
  assert.deepEqual(m.boxes.map((b) => b.kind).filter((k) => k === "screen"), [], "no screens");
  assert.equal(box(m, "V_ACT_cancel"), undefined, "the form's own check is the user guide's");
  assert.equal(box(m, "P_ACT_view"), undefined, "a step that only looks data up is not a business step when something is saved");
  assert.equal(box(m, "start").label, "Wants to cancel an order");
  assert.equal(box(m, "P_ACT_cancel").label, "Cancel order");
  assert.equal(box(m, "P_ACT_cancel").lane, "User");
  assert.equal(box(m, "E_ACT_cancel_API_cancel").label, "Saves the order and the refund");
  assert.equal(box(m, "E_ACT_cancel_API_cancel").lane, "The system");
  // the server's acceptance comes first, then the save, then the success
  assert.ok(linked(m, "start", "P_ACT_cancel"));
  assert.ok(linked(m, "P_ACT_cancel", "D_API_cancel_ACT_cancel"));
  assert.ok(linked(m, "D_API_cancel_ACT_cancel", "E_ACT_cancel_API_cancel", "yes"));
  assert.ok(linked(m, "D_API_cancel_ACT_cancel", "X_API_cancel_ACT_cancel", "no"));
  assert.equal(box(m, "X_API_cancel_ACT_cancel").kind, "outcome");
  assert.equal(box(m, "X_API_cancel_ACT_cancel").label, "Refused: This order has already shipped");
  assert.equal(box(m, "M_ACT_cancel").kind, "outcome");
  assert.equal(box(m, "M_ACT_cancel").label, "Order cancelled");
  // what changes, with the state the code moves it to
  assert.equal(box(m, "O_E_ACT_cancel_API_cancel_ENT_order").label, "Order: cancelled");
  assert.equal(box(m, "O_E_ACT_cancel_API_cancel_ENT_refund").label, "Refund");
  assert.ok(m.links.find((l) => l.to === "O_E_ACT_cancel_API_cancel_ENT_order").assoc);
  const mmd = processMermaid(m);
  assert.match(mmd, /^flowchart LR/);
  assert.match(mmd, /subgraph lane_the_system\["The system"\]/);
  assert.match(mmd, /E_ACT_cancel_API_cancel -\.- O_E_ACT_cancel_API_cancel_ENT_order/);
  assert.doesNotMatch(mmd, /\/api\/|\/orders|Clicks|ms"/);
  assert.equal(processModel(new Graph(kb()), "FEAT-batch"), undefined, "no screen: no process");
});

test("the technical process: screens, clicks, form checks, routes, API, tables, the refusal's status and timings", () => {
  const m = processModel(new Graph(kb()), "FEAT-cancel", tech);
  assert.equal(box(m, "A_ACT_cancel").label, "Clicks “Cancel order”");
  assert.equal(box(m, "X_ACT_cancel_v").label, "Shows “Please give a reason”");
  assert.equal(box(m, "A_ACT_sort"), undefined, "a click that calls nothing, goes nowhere and checks nothing is not a step");
  assert.match(box(m, "S_PAGE_detail").label, /\/orders\/:id/);
  assert.match(box(m, "E_ACT_view_API_get").label, /^Loads Order<br\/><small>GET \/api\/orders\/:id<\/small>$/);
  assert.match(box(m, "E_ACT_cancel_API_cancel").label, /POST \/api\/orders\/:id\/cancel; writes orders, refunds/);
  assert.match(box(m, "V_ACT_cancel").label, /reason required/);
  assert.match(box(m, "X_API_cancel_ACT_cancel").label, /HTTP 409/);
  const mmd = processMermaid(m);
  assert.match(mmd, /^flowchart TD/);
  assert.match(mmd, /"yes, 1\.6 s"/);
  assert.match(mmd, /"140 ms"/);
});

test("recordings mark what happened, add what the code did not show, time the answers and name the next paths", () => {
  const m = processModel(new Graph(kb()), "FEAT-cancel", { ...tech, slowMs: 1000 });
  assert.equal(m.coverage.runs, 2);
  assert.equal(box(m, "S_PAGE_detail").seen, 2);
  assert.equal(box(m, "A_ACT_cancel").state, "seen");
  // the save went through once: its checks passed and the success path was taken
  assert.equal(box(m, "V_ACT_cancel").state, "seen");
  assert.equal(box(m, "M_ACT_cancel").state, "seen");
  // refused once (409)
  assert.equal(box(m, "X_API_cancel_ACT_cancel").state, "seen");
  // the form check never failed in a recording: dashed, and the path to record next
  assert.equal(box(m, "X_ACT_cancel_v").state, "code");
  assert.deepEqual(m.unseen.map((u) => u.box), ["X_ACT_cancel_v"]);
  assert.match(processNotes(m), /record these next\): _Valid\? \(reason required\) → no: Shows “Please give a reason”_/);
  // an action the code did not show, that reached the server
  const rec = m.boxes.find((b) => b.id.startsWith("A_rec_PAGE_orders_export"));
  assert.equal(rec.label, "Clicks “Export”");
  assert.equal(rec.state, "seen");
  assert.ok(m.links.find((l) => l.to === "E_ACT_cancel_API_cancel").slow);
  assert.match(processMermaid(m), /linkStyle \d+ stroke:#c0392b/);

  // the business view: each role in its lane, the same step for both; the refusal seen, the success seen
  const b = processModel(new Graph(kb()), "FEAT-cancel");
  assert.equal(box(b, "P_ACT_cancel").lane, "Customer");
  assert.equal(box(b, "P_ACT_cancel").seen, 1);
  assert.equal(box(b, "P_ACT_cancel__support_agent").lane, "Support agent");
  assert.ok(linked(b, "P_ACT_cancel__support_agent", "D_API_cancel_ACT_cancel"));
  assert.equal(box(b, "X_API_cancel_ACT_cancel").state, "seen");
  assert.equal(box(b, "M_ACT_cancel").state, "seen");
  assert.deepEqual(b.unseen, []);
  assert.match(processMermaid(b), /subgraph lane_customer\["Customer"\][\s\S]*subgraph lane_support_agent/);
});

test("tests count apart; checked rules become decisions with their lines", () => {
  const claims = { "FLOW-customer": { claims: [{ text: "Only orders paid by card get a refund.", kind: "rule", at: "src/orders/cancel.service.ts:30-36" }, { text: "Loads the order.", kind: "step", at: "src/orders/cancel.service.ts:12" }] } };
  const m = processModel(new Graph(kb({ test: true })), "FEAT-cancel", { claims, ...tech });
  assert.equal(box(m, "S_PAGE_orders").tested, 1);
  const rule = m.boxes.find((b) => b.id.startsWith("R_E_ACT_cancel_API_cancel_only_orders"));
  assert.equal(rule.kind, "decision");
  assert.equal(rule.code, "src/orders/cancel.service.ts:30-36");
  assert.match(rule.label, /Only orders paid by card get a refund<br\/><small>src\/orders\/cancel\.service\.ts:30-36<\/small>/);
  assert.ok(linked(m, "E_ACT_cancel_API_cancel", rule.id));
  assert.ok(linked(m, rule.id, "D_API_cancel_ACT_cancel"));
  assert.equal(m.boxes.filter((b) => b.id.startsWith("R_")).length, 1, "a plain step is not a decision");
  // business: the rule without its lines, after the save
  const b = processModel(new Graph(kb({ test: true })), "FEAT-cancel", { claims });
  const r = b.boxes.find((x) => x.id === rule.id);
  assert.equal(r.label, "Only orders paid by card get a refund");
  assert.ok(linked(b, "E_ACT_cancel_API_cancel", rule.id));
  assert.ok(linked(b, rule.id, "M_ACT_cancel", "yes"));
});

test("people's edits and the model's names are kept; boxes that lost their page are out of date", () => {
  const data = {
    edits: {
      "FEAT-cancel": {
        rename: { P_ACT_cancel: "Asks to cancel the order" },
        hide: ["O_E_ACT_cancel_API_cancel_ENT_refund"],
        add: [{ id: "U_refund_mail", label: "Emails the refund", after: "E_ACT_cancel_API_cancel" }],
        confirmed: { D_API_cancel_ACT_cancel: { by: "Business analyst", at: "2026-12-20" } },
        snapshot: ["start", "P_ACT_cancel"],
      },
    },
    names: { "FEAT-cancel": { names: { E_ACT_cancel_API_cancel: "Records the cancellation", P_ACT_cancel: "ignored: a person renamed it" } } },
  };
  const m = processModel(new Graph(kb({ runs: false })), "FEAT-cancel", { data });
  assert.equal(box(m, "P_ACT_cancel").label, "Asks to cancel the order");
  assert.equal(box(m, "P_ACT_cancel").state, "edited");
  assert.equal(box(m, "E_ACT_cancel_API_cancel").label, "Records the cancellation");
  assert.equal(box(m, "O_E_ACT_cancel_API_cancel_ENT_refund"), undefined);
  assert.equal(box(m, "U_refund_mail").state, "edited");
  assert.ok(linked(m, "E_ACT_cancel_API_cancel", "U_refund_mail"));
  assert.equal(box(m, "D_API_cancel_ACT_cancel").state, "confirmed");
  assert.ok(box(m, "E_ACT_cancel_API_cancel").fresh);
  assert.ok(!box(m, "P_ACT_cancel").fresh);
  // a box whose page is retired turns orange
  const old = processModel(new Graph(kb({ runs: false }).map((x) => (x.fm.id === "API-cancel" ? { ...x, fm: { ...x.fm, status: "deprecated" } } : x))), "FEAT-cancel");
  assert.equal(box(old, "E_ACT_cancel_API_cancel").state, "stale");
  // an edit whose box is gone is out of date
  const gone = processModel(new Graph(kb()), "FEAT-cancel", { data: { edits: { "FEAT-cancel": { rename: { P_ACT_gone: "x" } } }, names: {} } });
  assert.deepEqual(gone.outdated, ["P_ACT_gone"]);
  // the technical view keeps the code's names, not the model's
  assert.equal(box(processModel(new Graph(kb()), "FEAT-cancel", { data, ...tech }), "E_ACT_cancel_API_cancel").label.split("<br/>")[0], "Saves Order, Refund");
});

test("readable: at most maxBoxes, actions that save kept first", () => {
  const m = processModel(new Graph(kb()), "FEAT-cancel", { ...tech, maxBoxes: 10 });
  assert.ok(m.boxes.length <= 10);
  assert.ok(m.hidden > 0);
  assert.ok(box(m, "E_ACT_cancel_API_cancel"));
  assert.match(processNotes(m), /left out to keep it readable/);
});

test("the process block: a feature's diagram, each feature of a capability, links for the studio", () => {
  const g = new Graph(kb());
  const link = (x) => `[${x.fm.title}](${x.path})`;
  const one = renderDirective({ process: "this" }, { g, link, self: g.byId.get("FEAT-cancel") });
  assert.match(one, /^```mermaid\nflowchart LR/);
  assert.match(one, /%% kbx-links \{"P_ACT_cancel":"ACT-cancel"/);
  assert.match(one, /steps seen\*\* in 2 recordings/);
  const cap = renderDirective({ process: "this" }, { g, link, self: g.byId.get("CAP-orders") });
  assert.match(cap, /^\*\*\[Cancel an order\]\(x\/FEAT-cancel\.md\)\*\*/);
  assert.doesNotMatch(cap, /Nightly batch/);
  assert.equal(renderDirective({ process: "FEAT-batch", empty: "none" }, { g, link }), "none");
  assert.match(renderDirective({ process: "this", view: "technical" }, { g, link, self: g.byId.get("FEAT-cancel") }), /POST \/api\/orders/);
  assert.throws(() => renderDirective({ process: "this" }, { g, link }), /per-node template/);
});

test("a workflow report draws the business steps of its run, a step that did not work in red", () => {
  const flow = runFlow({ start: "My orders", end: "My orders", parts: [{ title: "Open an order", steps: [] }, { title: "Cancel it", failed: "POST failed (409)", steps: [] }] });
  assert.match(flow, /^flowchart TD\n  start\(\["My orders"\]\)\n  p0\("1\. Open an order"\)\n  p1\("2\. Cancel it"\):::failed/);
  assert.match(flow, /start --> p0\n  p0 --> p1\n  p1 --> done/);
});

test("the user guide: the best recording as instructions, never the values typed; what to do when it says no", async () => {
  const { guideMarkdown, instruction } = await import("../dist/index.js");
  assert.equal(instruction({ kind: "fill", action: "Enters “b***@acme.com” in “Email”", field: "Email", shows: [] }), "Fill in **Email**");
  assert.equal(instruction({ kind: "click", action: "Clicks “Cancel order”", shows: [] }), "Click “Cancel order”");
  assert.equal(instruction({ kind: "open", action: "Starts on My orders", shows: [] }), "Open **My orders**");
  assert.equal(instruction({ kind: "see", action: "Arrives at Order details", shows: [] }), undefined);
  const nodes = kb();
  // the customer's recording worked; support's was refused: the guide teaches from the customer's
  const withValues = nodes.map((x) => (x.fm.id === "FLOW-customer" ? { ...x, fm: { ...x.fm, attrs: { ...x.fm.attrs, steps: [...x.fm.attrs.steps.slice(0, 4), { n: 41, kind: "fill", text: "fill “Reason”", value: "c***@x.com", page: "PAGE-detail" }, ...x.fm.attrs.steps.slice(4)] } } } : x));
  const g = new Graph(withValues);
  const link = (x) => `[${x.fm.title}](${x.path})`;
  const guide = guideMarkdown(g, "FEAT-cancel", link);
  assert.match(guide, /^_From a recording as Customer \(\[FLOW-customer\]\(x\/FLOW-customer\.md\)\)\. The values typed there are not shown/);
  assert.match(guide, /1\. Open \*\*My orders\*\*\./);
  assert.match(guide, /Click “View”\./);
  assert.match(guide, /Fill in \*\*Reason\*\*\./);
  assert.match(guide, /Click “Cancel order”\./);
  assert.doesNotMatch(guide, /c\*\*\*@x\.com|@/);
  assert.match(guide, /\*\*If something goes wrong\*\*/);
  assert.match(guide, /- The app shows “Please give a reason”: a field is missing or wrong \(reason required\)\. Correct it and try again\./);
  assert.match(guide, /- The app shows “This order has already shipped”: the system does not accept it \(status not shipped\)\. This is a rule of the business/);
  // not recorded yet: from the code, said so
  const code = guideMarkdown(new Graph(kb({ runs: false })), "FEAT-cancel", link);
  assert.match(code, /^_Not recorded yet: these steps are read from the code/);
  assert.match(code, /1\. Open \*\*My orders\*\*\.\n2\. Click “View”\./);
  assert.equal(guideMarkdown(g, "FEAT-batch", link), undefined);
});

test("the domain: a capability's journey, its business objects' life, and SIPOC", async () => {
  const { journey, lifecycle, sipoc } = await import("../dist/index.js");
  const nodes = [
    ...kb(),
    n("FEAT-place", "Feature", "Place an order", { part_of: ["CAP-orders"], realizes: ["CAP-orders"] }),
    n("PAGE-cart", "Page", "Cart", { implements: ["FEAT-place"], navigates_to: ["PAGE-orders"] }),
    n("ACT-buy", "Interaction", "Buy", { part_of: ["PAGE-cart"], calls: ["API-place"] }, { element: { label: "Buy" }, event: "click" }),
    n("API-place", "Endpoint", "POST /api/orders", { writes: ["ENT-order"] }, { method: "POST", path: "/api/orders" }),
    n("API-report", "Endpoint", "GET /api/reports", { reads: ["ENT-order"] }),
    n("CAP-reports", "Capability", "Reporting"),
    n("FEAT-report", "Feature", "See the sales", { part_of: ["CAP-reports"] }),
    n("PAGE-report", "Page", "Sales", { implements: ["FEAT-report"], calls: ["API-report"] }),
  ];
  const g = new Graph(nodes);
  const [j] = journey(g, "CAP-orders");
  // the cart leads to the order list (code), so placing comes before cancelling; cancel was recorded, place was not
  assert.match(j.body, /^flowchart LR\n  start\(\["Order management"\]\)/);
  assert.match(j.body, /FEAT_place\("Place an order"\):::code/);
  assert.match(j.body, /FEAT_cancel\("Cancel an order"\):::seen/);
  assert.match(j.body, /start --> FEAT_place\n/);
  assert.doesNotMatch(j.body, /start --> FEAT_cancel/);
  assert.match(j.body, /FEAT_place -\.-> FEAT_cancel/);
  assert.match(j.body, /FEAT_cancel --> done/);
  assert.doesNotMatch(j.body, /Nightly batch/, "no screen: not a step of a people journey");
  assert.equal(journey(g, "CAP-reports").length, 0, "one feature: no journey");
  assert.equal(lifecycle(g, "CAP-orders").length, 1, "moved by an API its features reach through an action");
  assert.equal(lifecycle(g, "CAP-reports").length, 0);

  const [life] = lifecycle(g);
  assert.equal(life.caption, "**Order**: its status");
  assert.match(life.body, /PLACED: Placed\n  CANCELLED: Cancelled/);
  assert.match(life.body, /PLACED --> CANCELLED: Cancel an order \(Customer, Support agent\)/);
  assert.doesNotMatch(life.body, /\/api\//);

  const link = (x) => `[${x.fm.title}](${x.path})`;
  const s = sipoc(g, "CAP-orders", link);
  assert.match(s, /\| \*\*Suppliers\*\*: who provides the input \| Customer, Support agent \|/);
  assert.match(s, /\| \*\*Process\*\*: the steps \| \[Place an order\]\(x\/FEAT-place\.md\) → \[Cancel an order\]\(x\/FEAT-cancel\.md\) → \[Nightly batch\]\(x\/FEAT-batch\.md\) \|/);
  assert.match(s, /\| \*\*Outputs\*\*: what comes out \| Order, Refund \|/);
  assert.match(s, /\| \*\*Customers\*\*: who uses the result \| Customer, Support agent, \[Reporting\]\(x\/CAP-reports\.md\) \|/);
});

test("kbx verify: edits that lost their box, retired pages, what is new, what is still to record", async () => {
  const { checkProcesses } = await import("../dist/index.js");
  const nodes = kb().map((x) => (x.fm.id === "API-get" ? { ...x, fm: { ...x.fm, status: "deprecated" } } : x));
  const data = { edits: { "FEAT-cancel": { rename: { P_ACT_gone: "x" }, snapshot: ["start", "P_ACT_cancel"] } }, names: {} };
  const [c] = checkProcesses(new Graph(nodes), { data });
  assert.equal(c.feature, "FEAT-cancel");
  assert.deepEqual(c.outdated, ["P_ACT_gone"]);
  assert.ok(c.fresh.includes("Saves the order and the refund"));
  assert.ok(c.snapshot.includes("E_ACT_cancel_API_cancel"));
  assert.equal(checkProcesses(new Graph(nodes)).length, 1, "a feature without a screen has nothing to check");
  // the technical boxes are not in the snapshot: the business diagram is the one people edit
  assert.ok(!c.snapshot.some((id) => id.startsWith("S_")));
});
