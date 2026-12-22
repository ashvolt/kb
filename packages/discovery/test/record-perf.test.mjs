// How fast the screen answered each recorded step (StepPerf), from what the browser measured:
// unit checks on perfOf, then a real browser with a slow API, chained calls, a busy script, a layout
// shift and a download. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { perfOf, fileOf } from "../dist/record/perf.js";
import { recordSession } from "../dist/index.js";

const T = 1_800_000_000_000;

test("perfOf: ready when calls answered and the screen is quiet; busy when it never is; a load with its paints", () => {
  const steps = [
    { n: 1, kind: "open", t: 0, at: T, path: "/a" },
    { n: 2, kind: "click", t: 1000, at: T + 1000, target: { label: "Load" } },
    { n: 3, kind: "fill", t: 5000, at: T + 5000 },
    { n: 4, kind: "click", t: 6000, at: T + 6000, target: { label: "Clock" } },
    { n: 5, kind: "see", t: 9000, at: T + 9000, path: "/b" },
  ];
  const items = [
    { type: "nav", t: T - 400, ttfb: 120, dcl: 300, load: 380 },
    { type: "fcp", t: T - 150 },
    { type: "lcp", t: T + 100 },
    { type: "change", t: T + 50 },
    // step 2: its call answers at +1800, the screen changes until +2300, then a pause
    { type: "change", t: T + 1100 },
    { type: "change", t: T + 1900 },
    { type: "change", t: T + 2300 },
    { type: "change", t: T + 3500 }, // after 1.2 s of quiet: not part of the answer
    { type: "long", t: T + 1950, ms: 180 },
    { type: "long", t: T + 2100, ms: 60 },
    { type: "shift", t: T + 2200, v: 0.15 },
    { type: "res", t: T + 1950, ms: 400, bytes: 300_000, kind: "img", url: "http://x.test/files/42/big.png" },
    { type: "res", t: T + 1960, ms: 40, bytes: 1000, kind: "img", url: "https://cdn.example.com/a.png" },
    // step 4: changes every 500 ms until the next step
    ...Array.from({ length: 6 }, (_, i) => ({ type: "change", t: T + 6100 + i * 500 })),
  ];
  const ended = new Map([[steps[1], T + 1800]]);
  perfOf(steps, items, ended, { startedAt: T - 500, stoppedAt: T + 10_000, origin: "http://x.test" });
  assert.deepEqual(steps[0].perf.load, { ttfbMs: 120, fcpMs: 250, lcpMs: 500, domMs: 300, loadMs: 380 });
  assert.equal(steps[0].perf.readyMs, 450, "a load is ready from its start");
  const p = steps[1].perf;
  assert.equal(p.readyMs, 1300);
  assert.equal(p.busy, undefined);
  assert.deepEqual(p.longTasks, { count: 2, totalMs: 240, longestMs: 180 });
  assert.equal(p.shift, 0.15);
  assert.deepEqual(p.downloads, { count: 2, bytes: 301_000, slowest: { file: "/files/:param/big.png", kind: "img", ms: 400, bytes: 300_000 } });
  assert.equal(steps[2].perf, undefined, "typing is not waited for");
  assert.equal(steps[3].perf.busy, true, "still changing when the next step came");
  assert.equal(steps[4].perf, undefined, "nothing measured for the last screen");
  assert.equal(fileOf("https://cdn.example.com/x/y.js?v=1", "http://x.test"), "cdn.example.com");
});

async function browserAvailable() {
  try {
    const { chromium } = await import("playwright-core");
    for (const channel of [undefined, "msedge", "chrome"]) {
      try {
        const b = await chromium.launch({ channel });
        await b.close();
        return channel ?? "chromium";
      } catch {}
    }
  } catch {}
  return undefined;
}

test("recordSession: each step's ready time, chained calls, busy script, layout shift and downloads in a real browser", { timeout: 120_000 }, async (t) => {
  const browser = await browserAvailable();
  if (!browser) return t.skip("no browser for playwright-core");
  const html = `<!doctype html><html><head><title>Orders</title></head><body><h1>Orders</h1>
<button id="go">Show orders</button><div id="out"></div>
<script>
const $ = (x) => document.getElementById(x);
$("go").onclick = async () => {
  const a = await fetch("/api/slow").then((r) => r.json());
  const b = await fetch("/api/after").then((r) => r.json());
  const until = Date.now() + 160; while (Date.now() < until) {}
  const img = new Image(); img.src = "/img/big.png?x=" + Date.now(); document.body.prepend(img);
  $("out").innerHTML = "<p style='height:300px'>" + a.n + " " + b.n + "</p>";
};
</script></body></html>`;
  const server = http.createServer((req, res) => {
    const json = (v) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (req.url === "/api/slow") return setTimeout(() => json({ n: 1 }), 600);
    if (req.url === "/api/after") return setTimeout(() => json({ n: 2 }), 150);
    if (req.url.startsWith("/img/")) {
      // a 1x1 PNG padded to 200 kB, sent after a pause
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
      return setTimeout(() => res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" }).end(Buffer.concat([png, Buffer.alloc(200_000)])), 200);
    }
    res.writeHead(200, { "content-type": "text/html" }).end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const root = await mkdtemp(path.join(tmpdir(), "kbx-rec-perf-"));
  try {
    const r = await recordSession({
      title: "Orders",
      baseUrl: `http://127.0.0.1:${server.address().port}`,
      path: "/orders",
      repo: root,
      dir: path.join(root, "recordings"),
      browser,
      headless: true,
      video: false,
      settleMs: 3000,
      async drive(c) {
        await c.start();
        await c.page.waitForTimeout(300);
        await c.page.click("#go");
        await c.page.waitForSelector("#out p");
        await c.page.waitForTimeout(3000);
        await c.settle();
      },
    });
    const s = r.session;
    const json = JSON.stringify(s.steps, null, 1);
    const click = s.steps.find((x) => x.kind === "click");
    assert.ok(click?.perf, json);
    const p = click.perf;
    assert.ok(p.readyMs >= 750 && p.readyMs < 4000, `ready after both calls and the drawing: ${json}`);
    assert.equal(p.busy, undefined, json);
    assert.ok(p.longTasks && p.longTasks.longestMs >= 100, `the busy script: ${json}`);
    assert.ok(p.downloads && p.downloads.bytes >= 100_000 && p.downloads.slowest.file === "/img/big.png", `the image: ${json}`);
    assert.deepEqual(click.calls.map((c) => c.path), ["/api/slow", "/api/after"]);
    assert.ok(click.calls[1].startT >= click.calls[0].startT + click.calls[0].durationMs - 20, "one after the other");
    assert.doesNotMatch(JSON.stringify(s), /x=\d/, "no query string of a file");
  } finally {
    server.close();
    await rm(root, { recursive: true, force: true });
  }
});
