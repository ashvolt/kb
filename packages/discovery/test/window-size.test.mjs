// The page's size: the window's in a window someone looks at (maximized, unless set), 1280×800 headless.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pageOptions, windowArgs } from "../dist/index.js";

test("a visible window is a normal browser window; headless pages keep one size", () => {
  assert.equal(pageOptions({}, false).viewport, null, "visible: the page follows the window");
  assert.deepEqual(pageOptions({}).viewport, { width: 1280, height: 800 }, "headless: same size each run");
  assert.deepEqual(pageOptions({ viewport: { width: 1440, height: 900 } }, false).viewport, { width: 1440, height: 900 }, "a set size is kept");
  assert.equal(pageOptions({ viewport: "window" }).viewport, null);
  assert.deepEqual(windowArgs({}, false), ["--start-maximized"], "visible: opens maximized");
  assert.deepEqual(windowArgs({}, true), [], "headless: no window");
  assert.deepEqual(windowArgs({ viewport: { width: 1440, height: 900 } }, false), [], "a set size: the window is not maximized");
  assert.deepEqual(windowArgs({ args: ["--window-size=1600,900"] }, false), ["--window-size=1600,900"], "the person's own window switch wins");
  assert.deepEqual(windowArgs({ args: ["--lang=en"] }, false), ["--lang=en", "--start-maximized"]);
});
