// Waiting for a page to load and paint: a late script, a spinner, an API call after it, the ready mark.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { recordSession, runtimeBrowser } from "../dist/index.js";

const slowApp = () =>
  new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      const later = (ms, f) => setTimeout(f, ms);
      if (req.url === "/chunk.js")
        return later(700, () =>
          res.writeHead(200, { "content-type": "text/javascript" }).end(`setTimeout(async () => {
  const d = await (await fetch("/api/orders")).json();
  setTimeout(() => { document.querySelector(".spinner").remove(); document.querySelector("main").innerHTML = "<h1 id=done>" + d.n + " orders</h1>"; }, 300);
}, 200);`),
        );
      if (req.url === "/api/orders") return later(400, () => res.writeHead(200, { "content-type": "application/json" }).end('{"n":3}'));
      if (req.url === "/poll") return; // a long poll that never answers: not waited for
      res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>x</title><div class="spinner" style="width:20px;height:20px">…</div><main></main>
<script>fetch("/poll").catch(() => {}); setTimeout(() => { const s = document.createElement("script"); s.src = "/chunk.js"; document.head.append(s); }, 100);</script>`);
    });
    s.listen(0, "127.0.0.1", () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });

test("settle waits for the late script, the API call, the spinner and the paint; not for a long poll", { timeout: 90_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  const app = await slowApp();
  const root = await mkdtemp(path.join(tmpdir(), "kbx-settle-"));
  try {
    const seen = {};
    await recordSession({
      title: "Slow", baseUrl: app.url, repo: root, dir: path.join(root, "rec"), headless: true, video: false, browser,
      async drive(c) {
        await c.start();
        await c.page.goto(app.url, { waitUntil: "domcontentloaded" });
        const t0 = Date.now();
        await c.settle();
        seen.ms = Date.now() - t0;
        seen.text = await c.page.textContent("main");
        seen.spinner = await c.page.locator(".spinner").count();
      },
    });
    assert.equal(seen.text, "3 orders", "painted before settle returned");
    assert.equal(seen.spinner, 0);
    assert.ok(seen.ms < 8_000, `the long poll is not waited for (${seen.ms} ms)`);

    // a ready mark that never comes: waited for up to settleMs, then on
    const r = {};
    await recordSession({
      title: "Ready", baseUrl: app.url, repo: root, dir: path.join(root, "rec2"), headless: true, video: false, browser, settleMs: 3_000, readySelector: "#never",
      async drive(c) {
        await c.start();
        await c.page.goto(app.url, { waitUntil: "domcontentloaded" });
        const t0 = Date.now();
        await c.settle();
        r.ms = Date.now() - t0;
      },
    });
    assert.ok(r.ms >= 2_900 && r.ms < 6_000, `capped at settleMs (${r.ms} ms)`);
  } finally {
    app.s.closeAllConnections();
    app.s.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
