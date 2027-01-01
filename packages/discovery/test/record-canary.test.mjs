import { test } from "node:test";
import assert from "node:assert/strict";
import { seenValues } from "../dist/index.js";

test("the values a session saw, for the canary: typed, shown, sent and returned; not the app's own words nor what was never kept", () => {
  const details = {
    kbxDetails: 1,
    steps: [
      { n: 1, label: "Customer", value: "Jane Whitfield", ui: [{ what: "filled", name: "Customer", value: "Jane Whitfield" }] },
      { n: 2, title: "Orders", shows: ["Order SO-2027-00412 saved"] },
    ],
    calls: [{ step: 2, method: "POST", url: "/api/orders", startT: 0, request: { email: "jane@contoso.com", password: "(never kept)" }, response: { id: 7, status: "open", note: "call after 5pm" } }],
  };
  const known = new Set(["Customer", "Orders", "open"]);
  const v = seenValues(details, (s) => known.has(s));
  assert.deepEqual(v.sort(), ["Jane Whitfield", "Order SO-2027-00412 saved", "call after 5pm", "jane@contoso.com"].sort());
});
