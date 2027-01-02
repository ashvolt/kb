// modelOf / contractOf: the stack-neutral view every reader uses (build 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessRoles, contractOf, modelOf, neutralType } from "../dist/index.js";

const node = (type, attrs) => ({ fm: { id: "X", type, title: "X", status: "draft", confidence: 1, tags: [], attrs, edges: {}, evidence: { code: [], runtime: [], docs: [] } }, body: "", path: "x.md" });

test("neutral types: the code's words in one vocabulary", () => {
  const cases = [
    ["String", "mongoose", "string"],
    ["Date", "mongoose", "datetime"],
    ["DATE", "sql", "date"],
    ["TIMESTAMPTZ", "sql", "datetime"],
    ["NUMERIC(10, 2)", "sql", "decimal"],
    ["BigDecimal", "jpa", "decimal"],
    ["int", "jpa", "integer"],
    ["Schema.Types.ObjectId", "mongoose", "id"],
    ["List<String>", "jpa", "list"],
    ["Optional[int]", "sqlmodel", "integer"],
    ["VARCHAR(200)", "sql", "string"],
    ["Address", "jpa", "object"],
    [undefined, "sql", "unknown"],
  ];
  for (const [raw, fw, want] of cases) assert.equal(neutralType(raw, fw), want, `${raw} (${fw})`);
});

test("modelOf: made from older attributes, with the lifecycle from states and the first state from the default", () => {
  const n = node("Entity", {
    framework: "mongoose",
    fields: [{ name: "status", type: "String", values: ["pending", "paid"], default: "pending" }],
    states: [{ field: "status", values: ["pending", "paid"], transitions: [{ from: "pending", to: "paid" }] }],
  });
  const m = modelOf(n);
  assert.equal(m.implicitKey, "_id");
  assert.deepEqual(m.fields[0], { name: "status", type: "enum", required: false, values: ["pending", "paid"], default: "pending" });
  assert.deepEqual(m.lifecycle, [{ field: "status", initial: "pending", states: ["pending", "paid"], moves: [{ from: ["pending"], to: "paid" }] }]);

  // a person's lifecycle on attrs.model wins over the code's empty one
  const written = node("Entity", { model: { fields: m.fields, lifecycle: [{ field: "status", initial: "paid", states: ["paid"], moves: [{ from: [], to: "paid" }] }] }, states: [{ field: "status", values: ["pending", "paid"], transitions: [] }] });
  assert.deepEqual(modelOf(written).lifecycle[0], { field: "status", initial: "paid", states: ["paid"], moves: [{ from: [], to: "paid" }] });
});

test("contractOf: from older attributes; access as roles, refusals the handler does not write listed as not seen", () => {
  const c = contractOf(node("Endpoint", { method: "POST", request: { path: ["id"], body: ["items"] }, responses: [201], auth: ['requireRole("admin")'], validation: [{ field: "items", rule: "required", status: "422" }] }));
  assert.deepEqual(c.access, ["admin"]);
  assert.deepEqual(c.request.body, { fields: [{ name: "items", required: true }] });
  assert.deepEqual(c.responses.map((r) => [r.status, r.seen]), [[201, true], [401, false], [403, false], [422, false]]);
  assert.deepEqual(accessRoles(["authenticate()", "hasRole('ROLE_MANAGER')"]), ["MANAGER", "signed in"]);
});
