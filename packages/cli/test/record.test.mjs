// kbx record through the real binary, without a browser: listing sessions, importing them into the KB,
// and the checks before a browser opens. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSession, writeSession } from "@kbx/discovery";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(HERE, "../dist/bin.js");
const SAMPLE = path.resolve(HERE, "../../../examples/sample-app");

test("kbx record: --list, --import into a UserFlow, refusals before any browser opens", { timeout: 120_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-record-cli-"));
  const kbx = (...args) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", KBX_LLM: "" } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  try {
    await cp(SAMPLE, root, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx|kbx\.config\.json)$/.test(p) });
    let r = kbx("init");
    assert.equal(r.code, 0, r.out);
    await writeFile(path.join(root, "kbx.config.json"), JSON.stringify({ repo: ".", discovery: { plugins: ["static"], options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] } } } }));
    r = kbx("discover");
    assert.equal(r.code, 0, r.out);

    r = kbx("record", "--list");
    assert.match(r.out, /no sessions in/);
    r = kbx("journeys", "run", "--url", "http://localhost:9");
    assert.notEqual(r.code, 0);
    assert.match(r.out, /disposable test environment/);
    // with no model running it refuses; with one (a dev machine), the sample has no features with screens
    r = kbx("journeys", "generate");
    if (r.code !== 0) assert.match(r.out, /needs a model|is not reachable/);
    else assert.doesNotMatch(r.out, /✓ e2e/);
    r = kbx("record", "Orders");
    assert.notEqual(r.code, 0);
    assert.match(r.out, /where does the app run\?/);
    r = kbx("record", "Orders", "--url", "https://shop.example.com");
    assert.notEqual(r.code, 0);
    assert.match(r.out, /is not on this machine/);
    r = kbx("record", "Orders", "--url", "http://localhost:9", "--role", "admin");
    assert.match(r.out, /no role "admin"/);

    const T0 = Date.parse("2027-01-15T10:00:00Z");
    const dir = path.join(root, ".kbx", "recordings", "2027-01-15-view-orders");
    await mkdir(path.join(dir, "shots"), { recursive: true });
    await writeFile(path.join(dir, "shots", "001.jpg"), "jpeg");
    await writeSession(
      dir,
      buildSession({
        title: "View orders",
        baseUrl: "http://localhost:5173",
        startedAt: T0,
        stoppedAt: T0 + 5000,
        events: [{ kind: "route", t: T0, path: "/orders", title: "Orders" }],
        calls: [{ method: "GET", url: "http://localhost:3000/api/orders", resourceType: "fetch", t: T0 + 100, durationMs: 33, status: 200 }],
        shots: new Map([[0, "shots/001.jpg"]]),
      }),
    );
    r = kbx("record", "--list");
    assert.match(r.out, /○ 2027-01-15-view-orders View orders .*1 steps · 1 calls.*\(not imported\)/);
    r = kbx("record", "--import");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /discovery\.journeys/);
    assert.match(r.out, /sessions=1/);
    r = kbx("record", "--list");
    assert.match(r.out, /● 2027-01-15-view-orders .*→ FLOW-view-orders/);
    const shots = path.join(root, "kb", "_assets", "discovery.journeys", "flows", "FLOW-view-orders");
    assert.ok(!existsSync(shots), "screenshots show real data: not in the KB unless asked");
    const cfgFile = path.join(root, "kbx.config.json");
    const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
    cfg.discovery.options.record = { ...cfg.discovery.options.record, screenshotsInKb: true };
    await writeFile(cfgFile, JSON.stringify(cfg));
    r = kbx("record", "--import");
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(await readdir(shots), ["001.jpg"]);
    // kbx discover -p journeys reads the same folder
    r = kbx("discover", "-p", "journeys");
    assert.match(r.out, /sessions=1/);
    r = kbx("record", "--open", "2027-01-15-view-orders");
    assert.match(r.out, /has no raw trace/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
