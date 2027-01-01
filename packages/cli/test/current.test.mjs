// kbx check --current through the real binary: the admin/owner drift from the third review panel.
// A regression test that must never fail. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(HERE, "../dist/bin.js");
const SAMPLE = path.resolve(HERE, "../../../examples/sample-app");

test("kbx check --current: a role changed in the code fails the check with the page and the change; the pin and 'facts as of' follow the code", { timeout: 180_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-current-cli-"));
  const run = (cmd, ...args) => spawnSync(cmd, args, { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", KBX_LLM: "" } });
  const kbx = (...args) => {
    const r = run(process.execPath, BIN, ...args);
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const git = (...args) => run("git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "core.autocrlf=false", ...args);
  try {
    await cp(SAMPLE, root, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx|kbx\.config\.json)$/.test(p) });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "app");
    const head = git("rev-parse", "HEAD").stdout.trim();
    assert.equal(kbx("init").code, 0);
    await writeFile(path.join(root, "kbx.config.json"), JSON.stringify({ repo: ".", discovery: { plugins: ["static"], options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] } } } }));
    let r = kbx("discover");
    assert.equal(r.code, 0, r.out);
    const pin = JSON.parse(await readFile(path.join(root, "kb/_meta/pin.json"), "utf8"));
    assert.equal(pin.commit, head);
    assert.equal(pin.dirty, undefined, "the KB beside the code does not make the code dirty");
    assert.ok(pin.files["backend/src/routes/orders.ts"]);
    const book = await readFile(path.join(root, "kb/_docs/book.md"), "utf8");
    assert.match(book, new RegExp(`\\*Facts from the code as of commit ${head.slice(0, 10)}\\.\\*`));

    r = kbx("check", "--current");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /✓ the KB is true to the code now \(facts as of commit/);

    // the drift the rebuild trial copied: the KB says admin, the code now says owner
    const file = path.join(root, "backend/src/routes/orders.ts");
    await writeFile(file, (await readFile(file, "utf8")).replace('requireRole("admin")', 'requireRole("owner")'));
    r = kbx("check", "--current");
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /✗ 1 page\(s\) say something the code no longer shows/);
    assert.match(r.out, /API-delete-api-orders-by-id/);
    assert.match(r.out, /auth: \+ requireRole\("owner"\); − requireRole\("admin"\)/);
    assert.match(r.out, /since the pin, 1 cited file\(s\) changed.*orders\.ts/);
    // the check wrote nothing
    assert.equal(JSON.parse(await readFile(path.join(root, "kb/_meta/pin.json"), "utf8")).files["backend/src/routes/orders.ts"], pin.files["backend/src/routes/orders.ts"]);

    // a comment changes the file, not a fact: passes, says the pin lags; --strict fails
    git("checkout", "--", "backend/src/routes/orders.ts");
    await writeFile(file, (await readFile(file, "utf8")) + "\n// reviewed\n");
    r = kbx("check", "--current");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /the pin lags/);
    assert.equal(kbx("check", "--current", "--strict").code, 1);

    // read again: current, and the pin says the code is not committed
    await writeFile(file, (await readFile(file, "utf8")).replace('requireRole("admin")', 'requireRole("owner")'));
    assert.equal(kbx("discover").code, 0);
    r = kbx("check", "--current", "--strict");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /facts as of commit [0-9a-f]{10} with changes not committed/);
    assert.match(await readFile(path.join(root, "kb/_docs/book.md"), "utf8"), /with changes not committed\.\*/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
