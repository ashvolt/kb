// The studio's interview backend: same transcript and rules as `kbx interview`.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { studioInterview } from "../dist/studio-interview.js";

test("studio interview: product name prefilled, open questions only, required answers, choices stored as names", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-siv-"));
  try {
    const store = new KbStore(root);
    const iv = studioInterview(store, { productName: "Order portal" });
    const s1 = await iv.state();
    assert.equal(s1.answered, 1, "the name from kbx init answers the first question");
    assert.equal(s1.questions[0].key, "product");
    assert.ok((await store.loadAll()).nodes.some((n) => n.fm.id === "PRD-order-portal"));

    await assert.rejects(iv.answer("roles", " "), /needs an answer/);
    await assert.rejects(iv.answer("ac:FEAT-nope", "x"), /no longer open/);
    assert.deepEqual((await iv.answer("roles", "Store manager: runs the shop\nCustomer")).created, ["ROLE-customer", "ROLE-store-manager"]);
    await iv.answer("capabilities", "Order management");
    await iv.answer("features:CAP-order-management", "Cancel an order");
    const who = (await iv.state()).questions.find((q) => q.key === "who:FEAT-cancel-an-order");
    assert.deepEqual(who.choices, ["Customer", "Store manager"]);
    await iv.answer(who.key, "2");
    assert.match(await readFile(store.abs("_assets/interview/answers.md"), "utf8"), /### Who can use "Cancel an order"\?\nStore manager\n/);
    assert.deepEqual((await iv.answer("nfr", "")).created, [], "optional questions accept nothing");
    assert.ok(!(await iv.state()).questions.some((q) => q.key === "nfr"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
