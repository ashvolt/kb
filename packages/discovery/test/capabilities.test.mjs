// discover -p capabilities: a model groups features into capabilities; the code and recorded journeys judge
// the grouping, a critic model accepts or rejects it, rejected groupings are asked about once more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile, getAutoBlock } from "@kbx/spec";
import { capabilitiesPlugin, parseCapabilities, similarTitles, runDiscovery } from "../dist/index.js";

const KB = [
  { id: "PRD-app", type: "Product", title: "Signing app" },
  { id: "MOD-documents", type: "Module", title: "Documents" },
  { id: "MOD-billing", type: "Module", title: "Billing" },
  { id: "ENT-document", type: "Entity", title: "Document" },
  { id: "ENT-recipient", type: "Entity", title: "Recipient" },
  { id: "ENT-subscription", type: "Entity", title: "Subscription" },
  { id: "API-upload", type: "Endpoint", title: "POST /api/documents", attrs: { method: "POST", path: "/api/documents" }, edges: { writes: ["ENT-document"], implements: ["FEAT-upload-a-document"] } },
  { id: "API-recipients", type: "Endpoint", title: "POST /api/documents/:id/recipients", attrs: { method: "POST", path: "/api/documents/:id/recipients" }, edges: { reads: ["ENT-document"], writes: ["ENT-recipient"], implements: ["FEAT-add-signers", "FEAT-manage-recipients"] } },
  { id: "API-sign", type: "Endpoint", title: "POST /api/documents/:id/sign", attrs: { method: "POST", path: "/api/documents/:id/sign" }, edges: { reads: ["ENT-recipient"], writes: ["ENT-document"], implements: ["FEAT-sign-a-document"] } },
  { id: "API-plan", type: "Endpoint", title: "POST /api/stripe/plan", attrs: { method: "POST", path: "/api/stripe/plan" }, edges: { writes: ["ENT-subscription"], implements: ["FEAT-change-plan"] } },
  { id: "PAGE-recipients", type: "Page", title: "Recipients", attrs: { route: "/documents/:id/recipients" }, edges: { implements: ["FEAT-add-signers"] } },
  { id: "FEAT-upload-a-document", type: "Feature", title: "Upload a document", edges: { part_of: ["MOD-documents"] } },
  { id: "FEAT-add-signers", type: "Feature", title: "Add signers", edges: { part_of: ["MOD-documents"] } },
  { id: "FEAT-manage-recipients", type: "Feature", title: "Manage document recipients", edges: { part_of: ["MOD-documents"] } },
  { id: "FEAT-sign-a-document", type: "Feature", title: "Sign a document", edges: { part_of: ["MOD-documents"] } },
  { id: "FEAT-change-plan", type: "Feature", title: "Change subscription plan", edges: { part_of: ["MOD-billing"] } },
];
// a recorded journey: upload, then add signers
const FLOW = { id: "FLOW-send", type: "UserFlow", title: "Send for signing", attrs: { source: "recording", mode: "manual" }, edges: { navigates_to: ["PAGE-recipients"], calls: ["API-upload", "API-recipients"] } };

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-cap-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", KB);
  await reconcile(store, "discovery.journeys", [FLOW]);
  return { root, store };
}

function fake(answers) {
  const prompts = [];
  return {
    prompts,
    llm: {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async ({ system, prompt }) => {
        prompts.push({ system, prompt });
        const a = answers(system, prompt, prompts.length);
        return "```json\n" + JSON.stringify(a) + "\n```";
      },
    },
  };
}
const router = (gen, crit) => ({ for: (task) => (task === "generate" ? gen : task === "critique" ? crit : undefined) });

test("parse: capabilities and duplicate pairs from a chatty answer", () => {
  const p = parseCapabilities('Sure!\n{"capabilities":[{"title":"Signing","description":"x","features":["FEAT-a"," FEAT-b"]}],"duplicates":[["FEAT-a","FEAT-b"],["FEAT-c"]]}');
  assert.deepEqual(p.capabilities, [{ title: "Signing", description: "x", features: ["FEAT-a", "FEAT-b"], existing: undefined }]);
  assert.deepEqual(p.duplicates, [["FEAT-a", "FEAT-b"]]);
});

test("a grouping the code and the journeys support is proposed; a mixed one is rejected and asked again; duplicates need overlapping code", async () => {
  const { root, store } = await setup();
  try {
    const gen = fake((system, prompt, n) => {
      if (!/Not accepted/.test(prompt))
        return {
          capabilities: [
            { title: "Document signing", description: "Prepare documents and get them signed.", features: ["FEAT-upload-a-document", "FEAT-add-signers", "FEAT-manage-recipients", "FEAT-sign-a-document"] },
            // billing and nothing else in common: the titles' words are nowhere in it
            { title: "Platform operations", description: "", features: ["FEAT-change-plan", "FEAT-nope"] },
          ],
          duplicates: [["FEAT-add-signers", "FEAT-manage-recipients"], ["FEAT-upload-a-document", "FEAT-change-plan"]],
        };
      return { capabilities: [{ title: "Billing", description: "Plans and payments.", features: ["FEAT-change-plan"] }], duplicates: [] };
    });
    const critic = fake(() => ({ verdict: "accept", why: "one purpose" }));
    const [run] = await runDiscovery({ plugins: [capabilitiesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router(gen.llm, critic.llm) });
    assert.equal(gen.prompts.length, 2, "asked again once");
    assert.match(gen.prompts[0].prompt, /\[FEAT-upload-a-document\] "Upload a document".*data: Document.*used together with FEAT-add-signers/);
    assert.match(gen.prompts[1].prompt, /Platform operations: the title's words do not appear/);
    assert.equal(critic.prompts.length, 2);
    assert.match(critic.prompts[0].prompt, /Runtime evidence: recorded journeys use (some|most) of these features together/);
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    const cap = by.get("CAP-document-signing");
    assert.equal(cap.fm.status, "proposed");
    assert.deepEqual(cap.fm.edges.part_of, ["PRD-app"]);
    assert.match(getAutoBlock(cap.body, "inferred"), /\*\*Code\*\*: 100%[\s\S]*\*\*Recorded journeys\*\*: \d+%[\s\S]*\*\*Critic model\*\*: accepted \(one purpose\)/);
    for (const f of ["FEAT-upload-a-document", "FEAT-add-signers", "FEAT-manage-recipients", "FEAT-sign-a-document"]) assert.deepEqual(by.get(f).fm.edges.realizes, ["CAP-document-signing"], f);
    assert.deepEqual(by.get("FEAT-change-plan").fm.edges.realizes, ["CAP-billing"]);
    // same endpoint: a duplicate; upload vs plan share nothing: not one
    assert.match(getAutoBlock(by.get("FEAT-add-signers").body, "duplicate"), /Manage document recipients.*API-recipients/);
    assert.equal(getAutoBlock(by.get("FEAT-change-plan").body, "duplicate"), undefined);
    assert.match(getAutoBlock(by.get("PRD-app").body, "capability-proposals"), /Document signing[\s\S]*Not proposed[\s\S]*Platform operations/);
    assert.equal(run.result.stats.duplicates, 1);
    // one more recording of the same journey: the evidence is the same kind, so no model is asked again
    await reconcile(store, "discovery.journeys", [FLOW, { ...FLOW, id: "FLOW-send-again", title: "Send for signing again" }]);
    const asked = [gen.prompts.length, critic.prompts.length];
    await runDiscovery({ plugins: [capabilitiesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router(gen.llm, critic.llm) });
    assert.deepEqual([gen.prompts.length, critic.prompts.length], asked, "cached: the prompts did not change");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the critic can reject a grouping; a feature tied to nothing in its group is left out", async () => {
  const { root, store } = await setup();
  try {
    const gen = fake(() => ({
      capabilities: [{ title: "Document signing", description: "", features: ["FEAT-upload-a-document", "FEAT-add-signers", "FEAT-change-plan"] }],
      duplicates: [],
    }));
    const critic = fake(() => ({ verdict: "reject", why: "uploading a document and adding signers are separate goals" }));
    await runDiscovery({ plugins: [capabilitiesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: { capabilities: { repair: false } }, llm: router(gen.llm, critic.llm) });
    assert.match(critic.prompts[0].prompt, /"Add signers" \(data: Document, Recipient[\s\S]*"Upload a document"/);
    assert.doesNotMatch(critic.prompts[0].prompt, /Change subscription plan/, "the untied feature was left out before the critic");
    const { nodes } = await store.loadAll();
    assert.equal(nodes.find((n) => n.fm.type === "Capability"), undefined);
    assert.match(getAutoBlock(nodes.find((n) => n.fm.id === "PRD-app").body, "capability-proposals"), /critic: uploading a document and adding signers are separate goals/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("similar titles: near-identical feature titles become duplicate candidates", () => {
  const f = (id, title) => ({ fm: { id, title } });
  const pairs = similarTitles([f("A", "Sign up"), f("B", "Sign up for an account"), f("C", "Sign a document"), f("D", "Sign documents"), f("E", "Forgot Password"), f("F", "Reset password")]);
  assert.deepEqual(pairs, [["A", "B"], ["C", "D"]]);
});

test("a capability in too many workflows is sent back to be split, then marked; areas group 10 or more capabilities", async () => {
  const { root, store } = await setup();
  try {
    await reconcile(store, "discovery.journeys", [FLOW, { ...FLOW, id: "FLOW-send-again", title: "Send for signing again" }]);
    await reconcile(store, "discovery.intake", [
      { id: "CAP-contracts", type: "Capability", title: "Contracts" },
      { id: "CAP-invoicing", type: "Capability", title: "Invoicing" },
    ]);
    const gen = fake((system, prompt) => {
      if (/business areas/.test(system))
        return {
          areas: [
            { title: "Sales", description: "Selling.", capabilities: ["CAP-document-preparation", "CAP-contracts"] },
            { title: "Finance", description: "Money.", capabilities: ["Billing", "[Invoicing]", "CAP-nope"] },
            { title: "Contracts", description: "Same name as a capability.", capabilities: ["CAP-contracts", "CAP-billing"] },
          ],
        };
      if (!/Not accepted/.test(prompt))
        return { capabilities: [{ title: "Document signing", description: "x", features: ["FEAT-upload-a-document", "FEAT-add-signers", "FEAT-manage-recipients", "FEAT-sign-a-document"] }, { title: "Billing", description: "Plans.", features: ["FEAT-change-plan"] }], duplicates: [] };
      return { capabilities: [{ title: "Document preparation", description: "Upload and add signers.", features: ["FEAT-upload-a-document", "FEAT-add-signers"] }], duplicates: [] };
    });
    const [run] = await runDiscovery({ plugins: [capabilitiesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router(gen.llm), options: { [capabilitiesPlugin.id]: { splitAbove: 1, areasFrom: 3 } } });
    const asked = gen.prompts.map((p) => p.prompt);
    assert.match(asked[1], /Document signing: too big: its features take part in 2 workflows \(more than 1\); split it/);
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    assert.equal(by.get("CAP-document-signing"), undefined, "the big one is not proposed");
    assert.match(getAutoBlock(by.get("CAP-document-preparation").body, "split"), /2 recorded or tested workflows, more than 1/);
    assert.match(asked[2], /\[CAP-contracts\] "Contracts"[\s\S]*\[CAP-document-preparation\] "Document preparation"/);
    assert.equal(by.get("AREA-sales").fm.status, "proposed");
    assert.deepEqual(by.get("AREA-sales").fm.edges.part_of, ["PRD-app"]);
    assert.deepEqual(by.get("CAP-document-preparation").fm.edges.part_of, ["AREA-sales", "PRD-app"]);
    assert.deepEqual(by.get("CAP-contracts").fm.edges.part_of, ["AREA-sales"], "a capability from a document gets the link only");
    assert.deepEqual(by.get("CAP-invoicing").fm.edges.part_of, ["AREA-finance"]);
    assert.equal(by.get("AREA-contracts"), undefined, "an area named like a capability is refused");
    assert.equal(run.result.stats.areas, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
