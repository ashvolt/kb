// kbx privacy and the real-data mode through the real binary, without a browser. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(HERE, "../dist/bin.js");
const SAMPLE = path.resolve(HERE, "../../../examples/sample-app");
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";

test("real data: detected, raw capture off, logins outside the repo; kbx privacy scans, logs, purges and logs out", { timeout: 120_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-privacy-"));
  const local = await mkdtemp(path.join(tmpdir(), "kbx-localappdata-"));
  const kbx = (...args) => {
    const r = spawnSync(process.execPath, [BIN, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", KBX_LLM: "", LOCALAPPDATA: local } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const config = (extra) => writeFile(path.join(root, "kbx.config.json"), JSON.stringify({ repo: ".", discovery: { plugins: ["static"], options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] }, ...extra } } }));
  try {
    await cp(SAMPLE, root, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx|kbx\.config\.json)$/.test(p) });
    let r = kbx("init");
    assert.equal(r.code, 0, r.out);
    await config({});
    r = kbx("discover");
    assert.equal(r.code, 0, r.out);

    // on this machine: test data
    r = kbx("privacy");
    assert.match(r.out, /^test data \(the app runs on this machine\)/);
    assert.match(r.out, new RegExp(path.join(".kbx", "auth").replace(/\\/g, "\\\\")));

    // the app elsewhere: real data, logins outside the repository
    await config({ record: { baseUrl: "https://orders.contoso.com" } });
    r = kbx("privacy");
    assert.match(r.out, /^real data \(the app runs at orders\.contoso\.com/);
    assert.match(r.out, /raw capture off/);
    assert.ok(r.out.includes(path.join(local, "kbx", "auth")), r.out);
    // a Microsoft login says the same
    await config({ record: { baseUrl: "http://localhost:4200", loginOrigins: ["https://login.microsoftonline.com"] } });
    assert.match(kbx("privacy").out, /^real data \(people log in with Microsoft/);
    // the KB may not get real values from real data
    await config({ record: { baseUrl: "http://localhost:4200", loginOrigins: ["https://login.microsoftonline.com"], valuesInKb: "real" } });
    r = kbx("record", "--list");
    assert.notEqual(r.code, 0);
    assert.match(r.out, /valuesInKb is "real", but this app holds real data/);
    // said in so many words: test data
    await writeFile(path.join(root, "kbx.config.json"), JSON.stringify({ repo: ".", data: "test", discovery: { plugins: ["static"], options: { record: { baseUrl: "https://orders.contoso.com" } } } }));
    assert.match(kbx("privacy").out, /^test data \("data": "test"/);

    // the KB scanned as if it were sent
    await writeFile(path.join(root, "kbx.config.json"), JSON.stringify({ repo: ".", data: "real", privacy: { allow: ["help@acme.io"] }, discovery: { plugins: ["static"], options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] } } } }));
    r = kbx("privacy", "scan");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /✓ \d+ file\(s\): no secrets/);
    const page = path.join(root, "kb", "notes.md");
    await writeFile(page, `# Notes\n\nAsk help@acme.io or jane@contoso.com.\n\nToken: ${JWT}\n\nCustomer Jane Whitfield called.\n`);
    r = kbx("privacy", "canary", "add", "Jane Whitfield");
    assert.match(r.out, /1 value\(s\) added/);
    assert.ok(!(await readFile(path.join(root, ".kbx", "canary.json"), "utf8")).includes("Whitfield"));
    r = kbx("privacy", "scan");
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /kb[\\/]notes\.md:5 a JWT token/);
    assert.match(r.out, /kb[\\/]notes\.md:7 recorded value J\*\*\*/);
    assert.match(r.out, /kb[\\/]notes\.md:3 e-mail address j\*\*\*@c\*\*\*/);
    assert.doesNotMatch(r.out, /help@acme|Whitfield|eyJhbGci/);
    await rm(page);

    // what leaves is logged: an OpenAPI file made to be passed on
    assert.match(kbx("privacy", "log").out, /nothing has left this machine/);
    r = kbx("export", "openapi");
    assert.equal(r.code, 0, r.out);
    r = kbx("privacy", "log");
    assert.match(r.out, /file openapi \d+ B [0-9a-f]{12} sent/);
    const lines = kbx("privacy", "log", "--json").out.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].real, true);

    // raw files older than privacy.keepRawDays, and saved logins
    const shot = path.join(root, ".kbx", "recordings", "2026-01-01-orders", "shots", "001.jpg");
    const fresh = path.join(root, ".kbx", "recordings", "2026-01-01-orders", "shots", "002.jpg");
    await mkdir(path.dirname(shot), { recursive: true });
    await writeFile(shot, "x");
    await writeFile(fresh, "x");
    const old = new Date(Date.now() - 10 * 86_400_000);
    await utimes(shot, old, old);
    r = kbx("privacy", "purge");
    assert.match(r.out, /1 file\(s\) removed from 1 recording\(s\)/);
    assert.ok(!existsSync(shot) && existsSync(fresh));
    const inRepo = path.join(root, ".kbx", "auth", "admin.json");
    await mkdir(path.dirname(inRepo), { recursive: true });
    await writeFile(inRepo, "{}");
    r = kbx("privacy", "logout");
    assert.match(r.out, /1 saved login\(s\) removed/);
    assert.ok(!existsSync(inRepo));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(local, { recursive: true, force: true });
  }
});
