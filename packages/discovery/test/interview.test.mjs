// Guided interview: gap-driven questions, answers replayed deterministically into proposed nodes.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock, reconcile } from "@kbx/spec";
import { INTERVIEW_FILE, answerLines, applyInterview, openQuestions, parseTranscript, readAnswers, recordAnswer, resolveChoices } from "../dist/index.js";

const keys = async (store) => openQuestions((await store.loadAll()).nodes, await readAnswers(store)).map((q) => q.key);
const get = async (store, id) => (await store.loadAll()).nodes.find((n) => n.fm.id === id);
const answer = async (store, key, text) => {
  const q = openQuestions((await store.loadAll()).nodes, await readAnswers(store)).find((x) => x.key === key);
  assert.ok(q, `question ${key} is open`);
  await recordAnswer(store, q, resolveChoices(q, text));
  return applyInterview(store, { today: "2026-12-06" });
};

test("answer lines: bullets, numbering, 'Title: description', none", () => {
  assert.deepEqual(answerLines("- Store manager: runs the shop\n2. Customer\nnone\n\n"), [
    { title: "Store manager", description: "runs the shop" },
    { title: "Customer", description: "" },
  ]);
  assert.deepEqual(parseTranscript("<!-- q:a -->\n### A?\nx\n<!-- /q -->\n<!-- q:a -->\n### A?\n_(nothing)_\n<!-- /q -->"), [{ key: "a", question: "A?", text: "" }], "the later answer wins");
});

test("interview: gap-driven questions become proposed nodes; replay is stable; other owners only get links", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-interview-"));
  try {
    const store = new KbStore(root);
    // a feature from intake that the interview will meet again
    await reconcile(store, "discovery.intake", [{ id: "FEAT-export-orders", type: "Feature", title: "Export orders", status: "proposed", blocks: { summary: { heading: "Summary", content: "From the BRD." } } }]);

    assert.deepEqual((await keys(store)).slice(0, 4), ["product-name", "product", "roles", "capabilities"]);
    await answer(store, "product-name", "Order portal");
    await answer(store, "product", "Lets shops take orders online.");
    await answer(store, "roles", "- Store manager: runs the shop\n- Customer");
    const r = await answer(store, "capabilities", "Order management: taking and tracking orders");
    assert.ok(r.created.includes("CAP-order-management"));

    const prd = await get(store, "PRD-order-portal");
    assert.equal(prd.fm.status, "proposed");
    assert.equal(prd.fm.origin, "discovery.interview");
    assert.equal(getAutoBlock(prd.body, "summary"), "Lets shops take orders online.");
    assert.deepEqual((await get(store, "ROLE-store-manager")).fm.edges, { part_of: ["PRD-order-portal"], sourced_from: ["SRC-interview"] });
    assert.equal(getAutoBlock((await get(store, "ROLE-store-manager")).body, "summary"), "runs the shop");

    // follow-ups: the new capability needs features; the intake feature needs roles and acceptance criteria
    const open = await keys(store);
    assert.ok(open.includes("features:CAP-order-management"));
    assert.ok(open.includes("who:FEAT-export-orders") && open.includes("ac:FEAT-export-orders"));
    await answer(store, "features:CAP-order-management", "Cancel an order: before it ships\nExport orders");
    const cancel = await get(store, "FEAT-cancel-an-order");
    assert.deepEqual(cancel.fm.edges.realizes, ["CAP-order-management"]);
    const exp = await get(store, "FEAT-export-orders");
    assert.equal(exp.fm.origin, "discovery.intake");
    assert.deepEqual(exp.fm.edges.realizes, ["CAP-order-management"], "linked, not taken over");
    assert.equal(getAutoBlock(exp.body, "summary"), "From the BRD.");

    // roles by number or by a new name; numbers are stored as names
    const who = openQuestions((await store.loadAll()).nodes, await readAnswers(store)).find((q) => q.key === "who:FEAT-cancel-an-order");
    assert.deepEqual(who.choices, ["Customer", "Store manager"]);
    await answer(store, "who:FEAT-cancel-an-order", "1, Finance clerk");
    assert.match(await readFile(store.abs(INTERVIEW_FILE), "utf8"), /### Who can use "Cancel an order"\?\nCustomer\nFinance clerk\n/);
    assert.deepEqual((await get(store, "FEAT-cancel-an-order")).fm.edges.guarded_by, ["ROLE-customer", "ROLE-finance-clerk"]);
    assert.equal((await get(store, "ROLE-finance-clerk")).fm.status, "proposed");

    await answer(store, "ac:FEAT-cancel-an-order", "Given an order that has not shipped, when the customer cancels it, then it is marked cancelled.");
    const ac = (await store.loadAll()).nodes.find((n) => n.fm.type === "AcceptanceCriteria");
    assert.deepEqual(ac.fm.attrs, { given: "an order that has not shipped", when: "the customer cancels it", then: "it is marked cancelled" });
    assert.deepEqual(ac.fm.edges.part_of, ["FEAT-cancel-an-order"]);
    assert.equal(ac.fm.id, "AC-cancel-an-order-given-an-order-that-has-not-shipped-when", "feature + first 8 words");
    // long criteria: the id is capped, but ends on a whole word
    const long = "Given administrators synchronising international warehouse reconciliation spreadsheets nightly, when exporting, then it succeeds";
    await answer(store, "ac:FEAT-export-orders", long);
    const longAc = (await store.loadAll()).nodes.find((n) => n.fm.type === "AcceptanceCriteria" && n.fm.edges.part_of?.includes("FEAT-export-orders"));
    const words = new Set(`export orders ${long}`.toLowerCase().split(/[^a-z]+/));
    assert.ok(longAc.fm.id.length <= 83, longAc.fm.id);
    for (const w of longAc.fm.id.slice(3).split("-")) assert.ok(words.has(w), `whole word: ${w} in ${longAc.fm.id}`);
    await answer(store, "rules:FEAT-cancel-an-order", "");
    const left = await keys(store);
    assert.ok(!left.some((k) => k.endsWith(":FEAT-cancel-an-order")), "answered questions (even with nothing) are not asked again");

    // replaying the whole transcript changes nothing
    const again = await applyInterview(store, { today: "2026-12-07" });
    assert.deepEqual([again.created.length, again.updated.length, again.stale.length], [0, 0, 0]);
    assert.equal((await get(store, "SRC-interview")).fm.status, "verified");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
