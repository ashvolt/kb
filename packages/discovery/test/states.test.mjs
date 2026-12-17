// Entity states: enum values from the Prisma schema, and the moves the code makes between them. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";

test("Prisma enums: a field typed with one gets its values and its default", async () => {
  const { extractPrisma } = await import("../dist/static/extractors/prisma.js");
  const facts = extractPrisma(
    "schema.prisma",
    `enum DocumentStatus {\n  DRAFT\n  // a comment\n  PENDING\n  COMPLETED\n}\nmodel Document {\n  id Int @id\n  status DocumentStatus @default(DRAFT)\n  kind DocumentStatus?\n}\n`,
  );
  const f = facts[0].fields;
  assert.deepEqual(f.find((x) => x.name === "status"), { name: "status", type: "DocumentStatus", values: ["DRAFT", "PENDING", "COMPLETED"], default: "DRAFT" });
  assert.deepEqual(f.find((x) => x.name === "kind").values, ["DRAFT", "PENDING", "COMPLETED"]);
  assert.equal(f.find((x) => x.name === "id").values, undefined);
});

test("enumUses: what code sets, and the state it checks first", async () => {
  const { enumUses } = await import("../dist/services/states.js");
  const enums = new Map([["S", ["A", "B", "C"]]]);
  const use = (code) => {
    const u = enumUses(code, enums).get("S");
    return u && { to: [...u.to].sort(), from: [...u.from].sort(), notFrom: [...u.notFrom].sort() };
  };
  // a where clause is a check; a data object after it is a move
  assert.deepEqual(use("db.doc.update({ where: { id: 1, status: S.A }, data: { status: S.B } })"), { to: ["B"], from: ["A"], notFrom: [] });
  // a condition object built for a where clause
  assert.deepEqual(use("let recipientCondition: any = { id: 1, status: S.A };\nawait db.r.updateMany({ where: recipientCondition, data: { status: S.B } })"), { to: ["B"], from: ["A"], notFrom: [] });
  // either value of a ternary; comparisons; a switch only shows a state
  assert.deepEqual(use("data: { status: n > 0 ? S.B : S.C }"), { to: ["B", "C"], from: [], notFrom: [] });
  assert.deepEqual(use("if (doc.status !== S.C) doc.status = S.B"), { to: ["B"], from: [], notFrom: ["C"] });
  assert.equal(use("switch (x) { case S.A: return 1 }\nfoo(S.B)"), undefined);
});

test("entityStates: moves per status field, checked or assumed from the declared order", async () => {
  const { entityStates } = await import("../dist/services/states.js");
  const entity = (id, fields) => ({ fm: { id, type: "Entity", title: id, attrs: { fields }, edges: {}, evidence: { code: [] } }, body: "" });
  const values = ["DRAFT", "PENDING", "COMPLETED"];
  const ents = [
    entity("ENT-doc", [
      { name: "status", type: "DocumentStatus", values, default: "'DRAFT'" },
      // a kind, not a state
      { name: "type", type: "FieldType", values: ["TEXT", "DATE"] },
    ]),
  ];
  const code = new Map([
    ["API-send", "await db.doc.update({ where: { id }, data: { status: DocumentStatus.PENDING } })"],
    ["API-sign", "await db.doc.update({ where: { id }, data: { status: left ? DocumentStatus.PENDING : DocumentStatus.COMPLETED } })"],
    ["API-reopen", "if (doc.status === DocumentStatus.COMPLETED) await db.doc.update({ data: { status: DocumentStatus.DRAFT } })"],
    ["CMP-type", "setField({ type: FieldType.DATE })"],
  ]);
  const [s] = entityStates(ents, code).get("ENT-doc");
  assert.equal(s.field, "status");
  assert.equal(s.initial, "DRAFT");
  assert.deepEqual(s.transitions, [
    { to: "DRAFT", from: ["COMPLETED"], by: "API-reopen" },
    { to: "PENDING", from: ["DRAFT"], by: "API-send", assumed: true },
    // setting PENDING or COMPLETED: signing a pending document (staying PENDING is no move)
    { to: "COMPLETED", from: ["PENDING"], by: "API-sign", assumed: true },
  ]);
  assert.equal(entityStates(ents, code).get("ENT-doc").length, 1);
});
