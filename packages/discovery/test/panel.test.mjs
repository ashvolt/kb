// The recording panel: visible over the app's own dialog and transforms, never inside the app's elements,
// inside the window, draggable, in the same place on the next page, put back when the app removes it;
// its clicks never reach the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { recordSession, runtimeBrowser } from "../dist/index.js";

const PAGE = `<!doctype html><html style="transform:translateZ(0);filter:contrast(1)"><title>x</title>
<body style="margin:0"><h1>App</h1>
<dialog id=d style="width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#eef">A modal of the app</dialog>
<script>window.appClicks = 0; document.addEventListener("click", () => window.appClicks++); document.getElementById("d").showModal();</script>`;

/** The panel's box, found by what is under each point (its shadow root is closed). */
const findPanel = () => {
  const host = document.querySelector("kbx-recorder");
  if (!host) return null;
  let box = null;
  for (let y = 0; y < innerHeight; y += 4)
    for (let x = 0; x < innerWidth; x += 4)
      if (document.elementFromPoint(x, y) === host) box = box ? { l: Math.min(box.l, x), t: Math.min(box.t, y), r: Math.max(box.r, x), b: Math.max(box.b, y) } : { l: x, t: y, r: x, b: y };
  return box;
};

test("the panel is on top of the app, inside the window, draggable, kept where it was put, and its clicks stay its own", { timeout: 90_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  const s = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(PAGE));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const root = await mkdtemp(path.join(tmpdir(), "kbx-panel-"));
  const seen = {};
  try {
    await recordSession({
      title: "Panel", mode: "manual", baseUrl: url, repo: root, dir: path.join(root, "rec"), headless: true, video: false, browser: { name: browser, viewport: { width: 900, height: 600 } }, settleMs: 300,
      async drive(c) {
        const pg = c.page;
        await pg.goto(url);
        await pg.waitForTimeout(1500);
        // drawn over the app's modal: its corner looks unlike an empty corner of the modal (the modal keeps the clicks)
        const corner = (x, y) => pg.screenshot({ clip: { x, y, width: 280, height: 130 } });
        seen.overModal = !(await corner(900 - 290, 600 - 140)).equals(await corner(900 - 290, 40));
        // nothing of kbx inside the app's own elements
        seen.places = await pg.evaluate(() => ({
          hosts: [...document.querySelectorAll("kbx-recorder")].map((h) => h.parentNode === document.documentElement),
          inDialog: document.getElementById("d").children.length,
          inBody: [...document.body.children].map((e) => e.tagName.toLowerCase()),
        }));
        // the modal keeps clicks to itself: Ctrl+Alt+R starts
        await pg.keyboard.press("Control+Alt+KeyR");
        await pg.waitForTimeout(800);
        seen.recording = c.recording;
        // the app closes its dialog: the panel takes clicks again, and they stay its own
        await pg.evaluate(() => document.getElementById("d").close());
        await pg.waitForTimeout(300);
        const h = await pg.evaluate(findPanel);
        seen.first = h;
        await pg.mouse.click(h.l + 100, h.t + 14);
        await pg.waitForTimeout(300);
        seen.appClicks = await pg.evaluate(() => window.appClicks);
        // dragged by its title line to the top left (recording, it is taller: found again)
        const b = await pg.evaluate(findPanel);
        seen.grab = b;
        await pg.mouse.move(b.l + 60, b.t + 14);
        await pg.mouse.down();
        await pg.mouse.move(200, 150, { steps: 8 });
        await pg.mouse.up();
        await pg.waitForTimeout(300);
        seen.dragged = await pg.evaluate(findPanel);
        // the next page shows it there too
        await pg.goto(url + "/two");
        await pg.waitForTimeout(1500);
        // the app's modal keeps clicks inside it: closed, the panel can be dragged again
        await pg.evaluate(() => document.getElementById("d").close());
        await pg.waitForTimeout(300);
        seen.next = await pg.evaluate(findPanel);
        // dragged far out of the window: it stays inside
        const n = seen.next;
        await pg.mouse.move(n.l + 60, n.t + 14);
        await pg.mouse.down();
        await pg.mouse.move(5000, 5000, { steps: 8 });
        await pg.mouse.up();
        await pg.waitForTimeout(300);
        seen.clamped = await pg.evaluate(findPanel);
        // the app clears what is beside its body: the panel comes back
        await pg.evaluate(() => [...document.documentElement.children].filter((e) => e !== document.head && e !== document.body).forEach((e) => e.remove()));
        await pg.waitForTimeout(1500);
        seen.back = await pg.evaluate(findPanel);
        await c.stop();
      },
    });
    const { dragged, next, clamped, back } = seen;
    assert.ok(seen.overModal, "seen over the app's modal dialog and its transformed page");
    assert.ok(seen.first && seen.first.l >= 0 && seen.first.t >= 0 && seen.first.r < 900 && seen.first.b < 600, JSON.stringify(seen.first));
    assert.deepEqual(seen.places, { hosts: [true], inDialog: 0, inBody: ["h1", "dialog", "script"] }, "the panel is never inside the app's elements");
    assert.equal(seen.recording, true, "Ctrl+Alt+R starts while the app's dialog is open");
    assert.equal(seen.appClicks, 0, "the app never saw the panel's click");
    assert.ok(Math.abs(dragged.l - (200 - 60)) < 12 && Math.abs(dragged.t - (150 - 14)) < 12, JSON.stringify([seen.grab, dragged]));
    assert.ok(Math.abs(next.l - dragged.l) <= 4 && Math.abs(next.t - dragged.t) <= 4, `same place on the next page: ${JSON.stringify([dragged, next])}`);
    assert.ok(clamped.r < 900 && clamped.b < 600 && clamped.r > 800 && clamped.b > 500, `inside the window: ${JSON.stringify(clamped)}`);
    assert.ok(back, "put back after the app removed it");
  } finally {
    s.closeAllConnections();
    s.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test("Stop is quick: the screenshots still waiting when it is pressed are dropped", { timeout: 90_000 }, async (t) => {
  const { browser } = await runtimeBrowser();
  if (!browser) return t.skip("no browser for playwright-core");
  // a page that keeps changing after each click, so each screenshot first waits for it to settle
  const busy = `<!doctype html><title>x</title><body><button id=b>Add</button><ul id=l></ul>
<script>document.getElementById("b").onclick = () => { let n = 0; const t = setInterval(() => { const li = document.createElement("li"); li.textContent = "row " + Date.now(); document.getElementById("l").append(li); if (++n > 20) clearInterval(t); }, 60); };</script>`;
  const s = http.createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(busy));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const root = await mkdtemp(path.join(tmpdir(), "kbx-stop-"));
  let pressed = 0;
  try {
    const r = await recordSession({
      title: "Stop", mode: "manual", baseUrl: url, repo: root, dir: path.join(root, "rec"), headless: true, video: false, trace: false, browser: { name: browser }, settleMs: 3000,
      async drive(c) {
        const pg = c.page;
        await pg.goto(url);
        await pg.waitForTimeout(800);
        await pg.keyboard.press("Control+Alt+KeyR");
        await pg.waitForTimeout(500);
        for (let i = 0; i < 12; i++) await pg.click("#b");
        pressed = Date.now();
        await pg.keyboard.press("Control+Alt+KeyR");
        await pg.waitForTimeout(10_000);
      },
    });
    const took = Date.now() - pressed;
    const shots = r.session.steps.filter((x) => x.shot).length;
    assert.equal(r.stoppedBy, "panel");
    assert.ok(shots < 12, `queued screenshots dropped after Stop (${shots} kept)`);
    assert.ok(took < 8_000, `stopped in ${took} ms`);
  } finally {
    s.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
