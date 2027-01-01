import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addCanary, canaryFileOf, EgressBlocked, egressDirOf, guardMany, guardOutgoing, mayQuote, readEgress, scanOutgoing, setEgress } from "../dist/index.js";

const work = () => mkdtempSync(path.join(tmpdir(), "kbx-egress-"));
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";

test("a secret stops the hand-over on any data, naming the line and the kind, never the value; the refusal is logged", () => {
  const w = work();
  setEgress({ workAbs: w, real: false });
  try {
    assert.throws(
      () => guardOutgoing(`# Orders\n\nAuthorization header:\n${JWT}\n`, { to: "kiro", task: "model call: summarize" }),
      (e) => e instanceof EgressBlocked && /line 4: a JWT token/.test(e.message) && !e.message.includes(JWT.slice(0, 20)),
    );
    const log = readEgress(w);
    assert.equal(log.length, 1);
    assert.deepEqual(log[0].blocked, [{ kind: "secret", what: "a JWT token", line: 4 }]);
    assert.ok(!readFileSync(path.join(egressDirOf(w), readdirSync(egressDirOf(w))[0]), "utf8").includes(JWT.slice(0, 20)));
  } finally {
    setEgress(undefined);
  }
});

test("connection strings: a real password stops it, a placeholder does not", () => {
  assert.equal(scanOutgoing("DATABASE_URL=postgres://app:s3cr3tPw@db:5432/shop").hits[0]?.what, "a password in a connection string");
  assert.equal(scanOutgoing("Server=db;Database=shop;User Id=app;Password=Hunter22;").hits[0]?.what, "a password in a connection string");
  assert.equal(scanOutgoing("postgres://app:${DB_PASSWORD}@db/shop and postgres://user:password@localhost/x").hits.length, 0);
  assert.equal(scanOutgoing("const password = req.body.password;").hits.length, 0);
});

test("personal data: masked with its shape on real data, counted on test data; example addresses and allowed text pass", () => {
  const text = "Contact jane.doe@contoso.com or +44 20 7946 0958. Demo: demo@example.com. Support: help@acme.io. IBAN GB82 WEST 1234 5698 7654 32, not GB00 1111 2222 3333 44. Card 4111 1111 1111 1111.";
  const real = scanOutgoing(text, { real: true, allow: ["help@acme.io"] });
  assert.match(real.text, /j\*\*\*@c\*\*\*/);
  assert.match(real.text, /\+## ## #### ####/);
  assert.match(real.text, /demo@example\.com/);
  assert.match(real.text, /help@acme\.io/);
  assert.match(real.text, /GB## #### #### #### #### ##/);
  assert.match(real.text, /GB00 1111 2222 3333 44/, "an IBAN that fails its check is not one");
  assert.match(real.text, /#### #### #### ####/);
  assert.deepEqual(real.hits.map((h) => h.kind).sort(), ["card", "email", "iban", "phone"]);
  const testData = scanOutgoing(text, { real: false });
  assert.equal(testData.text, text);
  assert.equal(testData.hits.length, 5);
});

test("a GUID counts only when it names a login tenant, app or group: record ids pass", () => {
  const g = "8f14e45f-ceea-467a-9f1a-3b1c2d4e5f60";
  assert.equal(scanOutgoing(`issueId: ${g}`, { real: true }).hits.length, 0);
  const r = scanOutgoing(`authority: https://login.microsoftonline.com/${g}\nclientId: "${g}"`, { real: true });
  assert.equal(r.hits.length, 2);
  assert.ok(!r.text.includes(g));
  assert.match(r.text, /xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx/);
});

test("the canary: values a recording saw are kept as salted hashes and stop any text that holds them", () => {
  const w = work();
  const n = addCanary(canaryFileOf(w), ["Jane Whitfield", "SO-2027-00412", "shipped", "ok", "/api/orders"]);
  assert.equal(n, 2, "status words, short words and routes are not somebody's data");
  const file = readFileSync(canaryFileOf(w), "utf8");
  assert.ok(!/whitfield|00412/i.test(file), "no value in the canary file");
  assert.equal(addCanary(canaryFileOf(w), ["Jane Whitfield"]), 0);
  setEgress({ workAbs: w, real: true });
  try {
    assert.throws(
      () => guardOutgoing("| Customer | Order |\n|---|---|\n| Jane  Whitfield | open |", { to: "builder", task: "work pack ST-1" }),
      (e) => e instanceof EgressBlocked && /line 3: a value recorded from the app \(J\*\*\*\)/.test(e.message) && !/Whitfield/.test(e.message),
    );
    assert.throws(() => guardOutgoing('{"order":"so-2027-00412"}', { to: "acme.atlassian.net", task: "POST /rest/api" }), EgressBlocked);
    // the app's own words and other text pass
    assert.equal(guardOutgoing("Status moves from open to shipped.", { to: "kiro", task: "t" }), "Status moves from open to shipped.");
    const log = readEgress(w);
    assert.deepEqual(log.map((e) => !!e.blocked), [true, true, false]);
    assert.ok(log.every((e) => /^[0-9a-f]{64}$/.test(e.sha256) && e.real === true));
  } finally {
    setEgress(undefined);
  }
});

test("several texts that leave together: one log line, each masked", () => {
  const w = work();
  setEgress({ workAbs: w, real: true });
  try {
    const out = guardMany(["a jane@contoso.com", "b bob@fabrikam.com"], { to: "file", task: "document: Book" });
    assert.deepEqual(out, ["a j***@c***", "b b***@f***"]);
    const log = readEgress(w);
    assert.equal(log.length, 1);
    assert.deepEqual(log[0].masked, { email: 2 });
    assert.ok(!JSON.stringify(log).includes("contoso"));
  } finally {
    setEgress(undefined);
  }
});

test("files quoted in a pack: never secrets files; on real data no seed, fixture or dump files", () => {
  for (const f of [".env", "api/.env.production", "certs/server.pem", "config/secrets.yaml", ".kbx/auth/admin.json", "src/local.settings.json"]) assert.equal(mayQuote(f, false), false, f);
  for (const f of ["db/seeds/customers.ts", "test/fixtures/orders.json", "dump.sql", "data/export.csv"]) {
    assert.equal(mayQuote(f, true), false, f);
    assert.equal(mayQuote(f, false), true, f);
  }
  assert.equal(mayQuote("src/orders/service.ts", true), true);
});
