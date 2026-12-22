// kbx understand: a model reads the code of each workflow; every claim names its file and lines and is checked
// against the code. Secrets are masked before anything is shown; tests, .env files and paths outside the repo never are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { checkClaim, codeFor, offFacts, followImport, globsToRegex, maskSecrets, mergeRanges, parseRef, refusal, understand, understandTargets, workspacePackages } from "../dist/index.js";

// built from parts, so this file holds no secret-shaped text
const LIVE_KEY = ["sk", "live", "4eC39HqLyjWDarjtT1zdp7dc9x"].join("_");
const DB_PASS = ["Zq8", "vR2", "xP9", "mK4"].join("");

const API = [
  "import { db } from '../lib/db';",
  "import { canSend } from '../lib/rules';",
  `const stripe = new Stripe("${LIVE_KEY}");`,
  "export async function POST(req, session) {",
  "  if (!session) throw new Error('unauthorized');",
  "  const doc = await db.document.create({ data: { title: req.body.title } });",
  "  if (!canSend(doc)) return { status: 409 };",
  "  await mail.send(doc.ownerEmail);",
  "  return { status: 201, doc };",
  "}",
].join("\n");
const RULES = ["export function canSend(doc) {", "  return doc.recipients.length > 0 && doc.recipients.length <= 10;", "}"].join("\n");
const PAGE = ["export default function Send() {", "  return <button onClick={send}>Send</button>;", "}"].join("\n");

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-understand-"));
  const repo = path.join(root, "repo");
  for (const [f, text] of [
    ["src/api/documents.ts", API],
    ["src/lib/rules.ts", RULES],
    ["src/pages/send.tsx", PAGE],
    ["e2e/send.spec.ts", "test('send', async () => { /* TEST_ONLY_TEXT */ });"],
    [".env", `DATABASE_URL=postgres://app:${DB_PASS}@localhost/app`],
  ]) {
    await mkdir(path.dirname(path.join(repo, f)), { recursive: true });
    await writeFile(path.join(repo, f), text, "utf8");
  }
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", [
    { id: "API-send", type: "Endpoint", title: "POST /api/documents", edges: { implements: ["FEAT-send"], writes: ["ENT-document"] }, evidence: { code: ["src/api/documents.ts#L1-L10", ".env#L1"] } },
    { id: "ENT-document", type: "Entity", title: "Document", evidence: { code: ["src/api/documents.ts#L6"] } },
    { id: "PAGE-send", type: "Page", title: "Send", attrs: { route: "/send" }, edges: { implements: ["FEAT-send"] }, evidence: { code: ["src/pages/send.tsx#L1-L3"] } },
    { id: "FEAT-send", type: "Feature", title: "Send a document", edges: { realizes: ["CAP-signing"] } },
    { id: "FEAT-plan", type: "Feature", title: "Change plan", edges: { realizes: ["CAP-billing"] } },
    { id: "CAP-signing", type: "Capability", title: "Document signing" },
    { id: "CAP-billing", type: "Capability", title: "Billing" },
  ]);
  await reconcile(store, "discovery.journeys", [
    { id: "FLOW-send", type: "UserFlow", title: "Send for signing", attrs: { mode: "manual", steps: [{ n: 1, kind: "open", text: "open /send", page: "PAGE-send" }] }, edges: { navigates_to: ["PAGE-send"], calls: ["API-send"] }, evidence: { code: ["e2e/send.spec.ts#L1"] } },
  ]);
  const { nodes } = await store.loadAll();
  for (const n of nodes) if (n.fm.id === "CAP-signing") (n.fm.status = "approved"), await store.write(n);
  return { root, repo, store };
}

function fake(answer) {
  const prompts = [];
  return {
    prompts,
    llm: { name: "fake", model: "m1", isLocal: true, ping: async () => true, complete: async ({ system, prompt }) => (prompts.push({ system, prompt }), JSON.stringify(answer(system, prompt, prompts.length))) },
  };
}

test("understand: secrets masked, line count kept", () => {
  const text = [`key = "${LIVE_KEY}"`, `url = "postgres://app:${DB_PASS}@db/app"`, "-----BEGIN RSA PRIVATE KEY-----", "MIIEowIBAAKCAQEA", "-----END RSA PRIVATE KEY-----", "plain"].join("\n");
  const m = maskSecrets(text);
  assert.equal(m.split("\n").length, 6);
  assert.ok(!m.includes(LIVE_KEY) && !m.includes(DB_PASS) && !m.includes("MIIEowIBAAKCAQEA"), m);
  assert.match(m, /postgres:\/\/app:\[masked\]@db\/app/);
  assert.equal(m.split("\n")[5], "plain");
});

test("understand: references, refusals and ranges", () => {
  assert.deepEqual(parseRef("a/b.ts#L10-L20"), { file: "a/b.ts", from: 10, to: 20 });
  assert.deepEqual(parseRef("a/b.ts#L7"), { file: "a/b.ts", from: 7, to: 7 });
  assert.deepEqual(parseRef("a/b.ts"), { file: "a/b.ts", from: undefined, to: undefined });
  assert.match(refusal("../x.ts"), /outside/);
  assert.match(refusal("C:/x.ts"), /outside/);
  assert.match(refusal("apps/web/.env.local"), /secrets/);
  assert.match(refusal("certs/server.pem"), /secrets/);
  assert.match(refusal("node_modules/a/index.js"), /dependency/);
  assert.match(refusal("kb/x.md", globsToRegex(["kb/**"])), /excluded/);
  assert.equal(refusal("src/a.ts"), undefined);
  assert.deepEqual(mergeRanges([[30, 40], [1, 10], [12, 20]]), [[1, 20], [30, 40]]);
});

test("understand: a claim is kept only where its quote is on its lines", () => {
  const shown = { lines: new Map([["a.ts", new Set([1, 2, 3, 4, 5])]]), text: new Map([["a.ts", ["x", "if (!session) throw new Error('no');", "y", "db.save(doc)", "z"]]]) };
  assert.equal(checkClaim({ text: "Only signed-in users may send.", kind: "permission", at: "a.ts:2", quote: "if (!session)" }, shown).claim?.at, "a.ts:2");
  assert.equal(checkClaim({ text: "The document is saved to the database.", kind: "data", at: "a.ts:1", quote: "db.save(doc)" }, shown).claim?.at, "a.ts:4", "a miscounted line moves to where the quote is");
  assert.match(checkClaim({ text: "An email is sent to the owner.", at: "a.ts:2", quote: "mail.send" }, shown).why, /not on/);
  assert.match(checkClaim({ text: "It reads the settings file here.", at: "b.ts:1", quote: "readFile(cfg)" }, shown).why, /not shown/);
  // layout and quote marks do not count; "..." stands for code left out; the first place that holds it wins
  const multi = { lines: new Map([["h.ts", new Set([1, 2, 3, 4, 5, 6])], ["g.ts", new Set([1])]]), text: new Map([["h.ts", ["x", "  return res.status(500).json({", "    success: false,", '    message: "Subscriptions are not enabled",', "  });", "y"]], ["g.ts", ["z"]]]) };
  const q = "return res.status(500).json({ success: false, message: 'Subscriptions are not enabled' });";
  assert.equal(checkClaim({ text: "Without subscriptions turned on it fails.", kind: "error", at: "g.ts:1, h.ts:2", quote: q }, multi).claim?.at, "h.ts:2-5");
  assert.equal(checkClaim({ text: "Without subscriptions turned on it fails.", at: "h.ts:6", quote: q }, multi).claim?.at, "h.ts:2-5");
  assert.equal(checkClaim({ text: "Without subscriptions turned on it fails.", at: "h.ts:2-5", quote: "res.status(500) ... 'Subscriptions are not enabled'" }, multi).claim?.at, "h.ts:2-4");
  assert.match(checkClaim({ text: "Without subscriptions turned on it fails.", at: "h.ts:2-5", quote: "res.status(500) ... 'Plans are not enabled'" }, multi).why, /not on/);
  assert.match(checkClaim({ text: "It probably retries three times.", at: "a.ts:2", quote: "if (!session)" }, shown).why, /guess/);
  assert.match(checkClaim({ text: "Something happens in this file.", at: "a.ts", quote: "x" }, shown).why, /no file and lines/);
});

test("understand: approved capabilities only; claims checked; files asked for once; pages and cache", async () => {
  const { root, repo, store } = await setup();
  try {
    const { nodes } = await store.loadAll();
    const t = understandTargets(nodes);
    assert.deepEqual(t.targets.map((x) => x.capability.fm.id), ["CAP-signing"]);
    assert.deepEqual(t.targets[0].workflows.map((w) => w.id), ["FLOW-send"]);
    assert.match(t.skipped.find((s) => s.id === "CAP-billing").why, /not approved/);

    const writer = fake((system, prompt, n) => {
      if (n === 1)
        return {
          claims: [{ text: "Only a signed-in user may send a document.", kind: "permission", at: "src/api/documents.ts:5", quote: "if (!session) throw new Error('unauthorized');" }],
          need: ["src/lib/rules.ts", ".env", "../outside.txt"],
        };
      return {
        claims: [
          { text: "Only a signed-in user may send a document.", kind: "permission", at: "src/api/documents.ts:5", quote: "if (!session) throw new Error('unauthorized');" },
          { text: "Sending creates a document with the title given.", kind: "data", at: "src/api/documents.ts:2", quote: "db.document.create({ data: { title: req.body.title } })" },
          { text: "A document can be sent to one to ten recipients.", kind: "rule", at: "src/lib/rules.ts:2", quote: "doc.recipients.length > 0 && doc.recipients.length <= 10" },
          { text: "The owner gets an email when the document is sent.", kind: "integration", at: "src/api/documents.ts:8", quote: "await mail.send(doc.ownerEmail);" },
          { text: "Payments are refunded automatically after a failure.", kind: "rule", at: "src/api/documents.ts:6", quote: "stripe.refunds.create" },
          { text: "The database password is set in the settings file.", kind: "data", at: ".env:1", quote: "DATABASE_URL" },
        ],
        need: [],
      };
    });
    const critic = fake(() => ({ unsupported: [{ n: 4, why: "the line sends mail but does not say when" }] }));
    const r = await understand({ store, repo, llm: writer.llm, critic: critic.llm, workDir: path.join(root, ".kbx") });

    // what the model saw
    const first = writer.prompts[0].prompt;
    assert.match(first, /5\| {3}if \(!session\) throw new Error\('unauthorized'\);/);
    assert.match(first, /\[masked\]/);
    const all = writer.prompts.map((p) => p.prompt).join("\n") + critic.prompts.map((p) => p.prompt).join("\n");
    assert.ok(!all.includes(LIVE_KEY), "the live key never reaches the model");
    assert.ok(!all.includes(DB_PASS), "the .env file is never shown");
    assert.ok(!all.includes("TEST_ONLY_TEXT"), "tests are not the application's code");
    assert.match(writer.prompts[1].prompt, /### src\/lib\/rules\.ts\n1\| export function canSend/);

    const w = r.understanding.workflows["FLOW-send"];
    assert.deepEqual(w.asked, [{ file: "src/lib/rules.ts", sent: true }, { file: ".env", sent: false, why: "may hold secrets" }, { file: "../outside.txt", sent: false, why: "outside the repository" }]);
    assert.deepEqual(w.claims.map((c) => c.at), ["src/api/documents.ts:5", "src/api/documents.ts:6", "src/lib/rules.ts:2"]);
    assert.deepEqual(w.dropped.map((d) => d.why.split(" ")[0]), ["its", "cites", "the"]);
    assert.match(w.dropped[2].why, /^the critic: the line sends mail/);
    assert.deepEqual(r.understanding.capabilities, [{ id: "CAP-signing", title: "Document signing", workflows: ["FLOW-send"] }]);

    const after = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    assert.match(after.get("FLOW-send").body, /## How it works in the code[\s\S]*\*\*Rule\.\*\* A document can be sent to one to ten recipients\. \(`src\/lib\/rules\.ts:2`\)/);
    assert.match(after.get("CAP-signing").body, /### Send for signing/);
    assert.ok(!after.get("CAP-billing").body.includes("How it works"));

    // the same code again: earlier answers are reused, the claims checked again
    const calls = writer.prompts.length;
    const again = await understand({ store, repo, llm: writer.llm, critic: critic.llm, workDir: path.join(root, ".kbx") });
    assert.equal(writer.prompts.length, calls);
    assert.equal(again.understanding.workflows["FLOW-send"].claims.length, 3);
    // the code moved: a claim whose quote is gone is dropped
    await writeFile(path.join(repo, "src/lib/rules.ts"), RULES.replace("<= 10", "<= 20"), "utf8");
    const moved = await understand({ store, repo, llm: writer.llm, workDir: path.join(root, ".kbx") });
    assert.ok(!moved.understanding.workflows["FLOW-send"].claims.some((c) => c.file === "src/lib/rules.ts"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("understand: a critic's reason that names what the lines do not hold does not count", () => {
  const facts = 'If subscriptions are off it fails.\nreturn res.status(500).json({ message: "Subscriptions are not enabled" });';
  assert.deepEqual(offFacts("it returns a 403 error instead", facts), ["403"]);
  assert.deepEqual(offFacts("`res.redirect` is used, not json", facts), ["res.redirect"]);
  assert.deepEqual(offFacts("the status is 500 but no message is sent", facts), []);
});

test("understand: a re-export is followed into the package that holds the code; migrations left out", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-understand-follow-"));
  try {
    const files = {
      "packages/lib/package.json": JSON.stringify({ name: "@acme/lib" }),
      "packages/lib/stripe/handler.ts": "import { rules } from './rules';\nexport function handler(req) {\n  return rules(req);\n}",
      "packages/lib/stripe/rules.ts": "export const rules = (req) => req.user?.isAdmin;",
      "apps/web/api/checkout.ts": "export { handler as default } from '@acme/lib/stripe/handler';",
      "db/migrations/001_init/migration.sql": "CREATE TABLE subscription (id int);",
      "db/schema.prisma": "model Subscription {\n  id Int @id\n}",
    };
    for (const [f, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), text, "utf8");
    }
    const packages = await workspacePackages(root);
    assert.equal(packages.get("@acme/lib"), "packages/lib");
    const exists = (f) => Object.hasOwn(files, f);
    assert.equal(followImport("apps/web/api/checkout.ts", "@acme/lib/stripe/handler", packages, exists), "packages/lib/stripe/handler.ts");
    assert.equal(followImport("packages/lib/stripe/handler.ts", "./rules", packages, exists), "packages/lib/stripe/rules.ts");
    assert.equal(followImport("a.ts", "react", packages, exists), undefined);
    const byId = new Map([
      ["API-checkout", { fm: { id: "API-checkout", type: "Endpoint", title: "POST /api/checkout", evidence: { code: ["apps/web/api/checkout.ts#L1"] } } }],
      ["ENT-sub", { fm: { id: "ENT-sub", type: "Entity", title: "Subscription", evidence: { code: ["db/migrations/001_init/migration.sql#L1", "db/schema.prisma#L1-L3"] } } }],
    ]);
    const shown = await codeFor(["API-checkout", "ENT-sub"], byId, root, { maxLines: 200, exclude: [], packages });
    assert.deepEqual([...shown.text.keys()], ["apps/web/api/checkout.ts", "packages/lib/stripe/handler.ts", "packages/lib/stripe/rules.ts", "db/schema.prisma"]);
    assert.match(shown.excerpt, /### packages\/lib\/stripe\/handler\.ts \(imported by apps\/web\/api\/checkout\.ts\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
