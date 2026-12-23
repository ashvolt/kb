// Links in generated documents point only at what exists. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { unlinkMissing } from "../dist/index.js";

test("a link to a document that is not written becomes plain text; links that exist, web links and images stay", () => {
  const have = new Set(["_docs/brd.md", "business/products/PRD-x.md"]);
  const md = [
    "[BRD](brd.md) and [Product BRD](application/brd.md#scope)",
    "[Product](../business/products/PRD-x.md), [web](https://example.com/a.md), ![pic](missing.md)",
    "[up and out](../../outside.md)",
  ].join("\n");
  const out = unlinkMissing(md, "_docs/book.md", (p) => have.has(p));
  assert.match(out, /\[BRD\]\(brd\.md\)/);
  assert.match(out, /Product BRD \(not written yet\)/);
  assert.match(out, /\[Product\]\(\.\.\/business\/products\/PRD-x\.md\)/);
  assert.match(out, /\[web\]\(https:\/\/example\.com\/a\.md\)/);
  assert.match(out, /!\[pic\]\(missing\.md\)/);
  assert.match(out, /\[up and out\]\(\.\.\/\.\.\/outside\.md\)/, "outside the KB: not judged");
});
