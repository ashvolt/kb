import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, callPhrase } from "../dist/index.js";

const flow = (steps, attrs = {}) => ({ fm: { id: "FLOW-x", type: "UserFlow", title: "X", status: "draft", attrs: { source: "recording", steps, ...attrs }, edges: {}, evidence: {} }, body: "", path: "x.md" });

test("business steps: named from the buttons, the data sent and the fields, with no model", () => {
  const steps = [
    { n: 1, kind: "open", text: "open /signin", screen: "Sign in" },
    { n: 2, kind: "fill", text: "fill “Email”", value: "a***@x.com" },
    { n: 3, kind: "fill", text: "fill “Password”" },
    { n: 4, kind: "submit", text: "submit “Sign in”" },
    { n: 5, kind: "call", text: "POST /api/auth/login (200)", status: 200, causedBy: 4 },
    { n: 6, kind: "see", text: "arrive at /documents", screen: "Documents" },
    { n: 7, kind: "click", text: "click “Add”", ui: [{ what: "dialog-open", name: "New document" }] },
    { n: 8, kind: "fill", text: "fill “Title”", value: "Lease" },
    { n: 9, kind: "click", text: "click “Save”" },
    { n: 10, kind: "call", text: "POST /api/documents (201)", status: 201, causedBy: 9 },
    { n: 11, kind: "click", text: "click “Send”" },
    { n: 12, kind: "call", text: "POST /api/documents/:id/send (500)", status: 500, causedBy: 11 },
    { n: 13, kind: "see", text: "arrive at /settings", screen: "Settings" },
    { n: 14, kind: "see", text: "arrive at /settings/billing", screen: "Billing" },
  ];
  const r = buildReport(flow(steps), new Map());
  assert.deepEqual(
    r.parts.map((p) => [p.title, p.by, p.steps.map((s) => s.n)]),
    [
      ["Sign in", "auto", [1, 2, 3, 4]],
      ["Create document", "auto", [5, 6, 7, 8]],
      ["Send document", "auto", [9]],
      ["Go through Settings, Billing", "auto", [10, 11]],
    ],
  );
  assert.equal(r.parts[0].detail, "On Sign in: enters Email, Password; clicks “Sign in”; asks the app to sign in");
  assert.match(r.parts[2].failed, /POST \/api\/documents\/:id\/send: error 500/);
  assert.equal(r.parts[1].failed, undefined);
});

test("business steps: the person's marks win; the same step twice in a row is one", () => {
  const marked = buildReport(flow([
    { n: 1, kind: "open", text: "open /a", screen: "A", mark: "Start here" },
    { n: 2, kind: "click", text: "click “Go”" },
  ]), new Map());
  assert.deepEqual(marked.parts.map((p) => [p.title, p.by]), [["Start here", "mark"]]);
  const twice = buildReport(flow([
    { n: 1, kind: "open", text: "open /a", screen: "Recipients" },
    { n: 2, kind: "click", text: "click “Add recipient”" },
    { n: 3, kind: "call", text: "POST /api/recipients (201)", causedBy: 2 },
    { n: 4, kind: "click", text: "click “Add recipient”" },
    { n: 5, kind: "call", text: "POST /api/recipients (201)", causedBy: 4 },
  ]), new Map());
  assert.deepEqual(twice.parts.map((p) => [p.title, p.steps.length]), [["Add recipient", 3]]);
});

test("callPhrase: what a call that sends data does", () => {
  assert.equal(callPhrase("POST", "/api/documents/:id/send"), "Send document");
  assert.equal(callPhrase("POST", "/api/trpc/document.createDocument"), "Create document");
  assert.equal(callPhrase("POST", "/api/teams/:id/invites"), "Add invite to team");
  assert.equal(callPhrase("DELETE", "/api/documents/:id"), "Delete document");
  assert.equal(callPhrase("PATCH", "/api/users"), "Update user");
  assert.equal(callPhrase("POST", "/api/auth/logout"), "Sign out");
});
