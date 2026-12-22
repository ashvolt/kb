// Times in the record settings: milliseconds, or with a unit; a bare small number is refused, saying why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { msSetting } from "../dist/record-cmds.js";

test("record times: 30000, \"30s\", \"2m\", \"500ms\"; 30 and \"soon\" are refused", () => {
  assert.equal(msSetting(undefined, "settleMs"), undefined);
  assert.equal(msSetting(30000, "settleMs"), 30000);
  assert.equal(msSetting("30000", "settleMs"), 30000);
  assert.equal(msSetting("30s", "settleMs"), 30000);
  assert.equal(msSetting("2m", "settleMs"), 120000);
  assert.equal(msSetting("500ms", "settleMs"), 500);
  assert.throws(() => msSetting(30, "settleMs"), /record\.settleMs is in milliseconds: 30 is 30 ms\. For 30 seconds write 30000 or "30s"/);
  assert.throws(() => msSetting("soon", "settleMs"), /must be a time/);
});

test("record settings kbx does not know are found, with the name meant", async () => {
  const { unknownRecordKeys } = await import("../dist/record-cmds.js");
  assert.deepEqual(unknownRecordKeys({ settleMs: 1, readySelector: "x" }), []);
  assert.deepEqual(unknownRecordKeys({ settleMS: 30000, settle_ms: 1, settle: 2, colour: 1 }), [{ key: "settleMS", meant: "settleMs" }, { key: "settle_ms", meant: "settleMs" }, { key: "settle", meant: "settleMs" }, { key: "colour" }]);
});

test("a name written twice in one object of the config is found, with where", async () => {
  const { duplicateKeys } = await import("../dist/config.js");
  const text = `{
  "repo": "../app",
  "discovery": { "options": {
    "record": { "settleMs": 30000, "note": "a \\" quote", "list": [{ "a": 1 }, { "a": 2 }] },
    "record": { "readySelector": "text=Home" }
  } },
  "x": { "settleMs": 1 }
}`;
  assert.deepEqual(duplicateKeys(text), ["discovery.options.record"]);
  assert.deepEqual(duplicateKeys('{"a":1,"a":2}'), ["a"]);
  assert.deepEqual(duplicateKeys('{"a":{"b":1},"c":{"b":2}}'), []);
});
