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
