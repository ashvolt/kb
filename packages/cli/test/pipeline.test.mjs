// Discovery to spec, end to end on examples/sample-app with a scripted model:
// static scan -> intake (BRD + meeting notes) -> features -> summaries -> verify + critique -> documents.
// A second run changes nothing; a model that answers garbage breaks nothing. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KbStore, getAutoBlock, writeManifest } from "@kbx/spec";
import { staticPlugin, intakePlugin, featuresPlugin, runDiscovery, enrichSummaries, writeUseCases, writeOverview, writeComponentSpecs, componentSpecProblem, SOURCES_DIR, summaryProblem, cleanSummary, parseUseCase, useCaseProblem } from "@kbx/discovery";
import { verifyKb } from "@kbx/verify";
import { generateDocs } from "@kbx/docs";

const SAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../examples/sample-app");

/** Answers by prompt kind, grounded in the sample app's real sources and code. */
function scripted() {
  return {
    name: "scripted",
    model: "v1",
    isLocal: true,
    ping: async () => true,
    complete: async ({ system, prompt }) => {
      if (system.startsWith("You turn business documents"))
        return JSON.stringify({
          items: prompt.includes("export all orders")
            ? [
                { type: "Feature", title: "Export orders to CSV", description: "The operations manager exports all orders.", quote: "The operations manager must be able to export all orders to CSV for the weekly finance review." },
                { type: "BusinessRule", title: "Only administrators delete orders", description: "Deleting is for admins.", parent: "Export orders to CSV", quote: "Only administrators may delete an order." },
                { type: "Stakeholder", title: "Finance", description: "Reviews orders weekly.", quote: "for the weekly finance review" },
              ]
            : [],
          questions: prompt.includes("approves refunds") ? ["Who approves refunds?"] : [],
        });
      if (system.startsWith("You check items")) return JSON.stringify({ quotes: [] });
      if (system.startsWith("You look at the parts"))
        return JSON.stringify({
          features: prompt.includes("[API-get-api-orders-export-csv]")
            ? [{ title: "Export orders to CSV", description: "Managers download orders.", members: ["API-get-api-orders-export-csv"], evidence: ["/api/orders/export/csv"], existing: "Export orders to CSV" }]
            : [],
        });
      if (system.startsWith("You write entries")) return "This item is part of the order handling of the shop. It works with the data the code shows and nothing more.";
      if (system.startsWith("You are a strict reviewer")) return '{"verdict":"supported","problems":[]}';
      if (system.startsWith("You write use cases"))
        return prompt.includes("Feature: Export orders to CSV")
          ? JSON.stringify({
              actor: "Operations manager",
              goal: "Download all orders for the weekly finance review.",
              preconditions: ["Signed in with the manager role"],
              trigger: "The manager asks for the export.",
              steps: ["The manager requests the export.", "The shop calls GET /api/orders/export/csv.", "The browser downloads the CSV file of all orders."],
              alternatives: ["Without the manager role the export is refused."],
              outcome: "The manager has a CSV of every order.",
            })
          : "{}";
      if (system.startsWith("You describe one screen")) {
        // quote the first action label the facts give, as a grounded writer would
        const label = prompt.match(/“([^”]+)”/)?.[1];
        return label ? `A person can use “${label}” here. The screen sends the request shown in the facts and shows what the code shows after it.` : "";
      }
      if (system.startsWith("You write the system overview"))
        return "The shop lets staff take and manage customer orders, keep the user list, bill orders through invoices and track stock in the inventory. Orders can be created, listed, deleted by administrators and exported to CSV for the weekly finance review. It keeps orders, users, invoices and stock items.";
      return "";
    },
  };
}

const garbage = () => ({ name: "garbage", model: "x", isLocal: true, ping: async () => true, complete: async () => "lol }{ ```not json``` As an AI I cannot" });

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-pipeline-"));
  await cp(SAMPLE, root, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx)$/.test(p) });
  const store = new KbStore(path.join(root, "kb"));
  const manifest = await writeManifest(store.root, { product: "sample-app" });
  await mkdir(path.join(store.root, SOURCES_DIR), { recursive: true });
  for (const f of ["orders-brd.md", "2026-11-30-planning.vtt"]) await cp(path.join(root, "intake", f), path.join(store.root, SOURCES_DIR, f));
  return { root, store, manifest, done: () => rm(root, { recursive: true, force: true }) };
}

async function pipeline({ root, store, manifest }, provider) {
  const llm = { for: () => provider };
  const workDir = path.join(root, ".kbx");
  const runs = await runDiscovery({
    plugins: [staticPlugin, intakePlugin, featuresPlugin],
    repo: root,
    kb: store,
    workDir,
    llm,
    options: { static: { exclude: ["runtime-demo.mjs", "intake/**"] } },
  });
  const enrich = await enrichSummaries({ store, repo: root, llm: provider });
  const usecases = await writeUseCases({ store, llm: provider });
  const overview = await writeOverview({ store, llm: provider });
  const specs = await writeComponentSpecs({ store, llm: provider });
  const verify = await verifyKb({ kb: store, repo: root, workDir, critique: true, llm, today: "2026-12-06" });
  const docs = await generateDocs({ store, manifest });
  return { runs, enrich, usecases, overview, specs, verify, docs };
}

async function snapshot(dir) {
  const out = {};
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out[path.relative(dir, p)] = await readFile(p, "utf8");
    }
  };
  await walk(dir);
  return out;
}

test("pipeline: code + documents become a grounded spec; a second run changes nothing", async () => {
  const ctx = await setup();
  try {
    const first = await pipeline(ctx, scripted());
    const byPlugin = Object.fromEntries(first.runs.map((r) => [r.plugin.id, r.result.stats]));
    assert.equal(byPlugin["discovery.static"].endpoints, 12);
    assert.equal(byPlugin["discovery.intake"].rejected, 0);

    const nodes = (await ctx.store.loadAll()).nodes;
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    // the document's feature and the code's export endpoint meet in one node
    assert.deepEqual(byId.get("API-get-api-orders-export-csv").fm.edges.implements, ["FEAT-export-orders-to-csv"]);
    assert.equal(byId.get("FEAT-export-orders-to-csv").fm.status, "proposed");
    assert.ok(byId.get("RULE-only-administrators-delete-orders"));
    assert.match(getAutoBlock(byId.get("SRC-2026-11-30-planning").body, "extracted"), /Who approves refunds\?/);
    assert.ok(first.enrich.enriched.length > 10, "summaries written");
    assert.equal(first.enrich.failed.length, 0);
    // a screen's actions and the tests are shown by name only: no model call for their summaries
    assert.ok(first.enrich.enriched.every((id) => !/^(ACT|TC)-/.test(id)), "no summaries for actions or tests");
    assert.ok(first.docs.written.includes("brd.md") || first.docs.written.some((f) => /brd/.test(f)), JSON.stringify(first.docs.written));
    const doc = (name) => readFile(path.join(ctx.store.root, "_docs", name), "utf8");
    assert.match(await doc("functional-spec.md"), /Export orders to CSV/);
    assert.match(await doc("functional-spec.md"), /Only administrators delete orders/);
    assert.match(await doc("brd.md"), /Finance/);
    assert.match(await doc("brd.md"), /## \d+\. Open questions\s+[^#]*Who approves refunds\?/, "open questions reach the BRD");
    assert.match(await doc("brd.md"), /Users and roles/);
    assert.match(await doc("lld.md"), /\/api\/orders\/export\/csv/);

    // documents with a body: use case, API interface, data dictionary, test scenarios, document control
    assert.deepEqual(first.usecases.written, ["FEAT-export-orders-to-csv"]);
    assert.equal(first.overview.written.length, 1);
    const fs = await doc("functional-spec.md");
    assert.match(fs, /\| \*\*Document\*\* \| Functional Specification \|/);
    assert.match(fs, /### Export orders to CSV[\s\S]*#### Use case[\s\S]*\*\*Actor:\*\* Operations manager|### Export orders to CSV[\s\S]*#### Use case[\s\S]*\*\*Actor:\*\* User/);
    assert.match(fs, /1\. The manager requests the export\./);
    assert.match(fs, /\*\*APIs\*\* \| \[GET \/api\/orders\/export\/csv\][^|]*\(access checked\)/);
    const lld = await doc("lld.md");
    assert.match(lld, /#### DELETE \/api\/orders\/:param[\s\S]*?\*\*Path parameters\*\* \| `id`[\s\S]*?\*\*Responses\*\* \| `204` No content[\s\S]*?\*\*Access check\*\* \| `requireRole\("admin"\)`/);
    assert.match(lld, /## 4\. Data dictionary[\s\S]*### Order/);
    const ts = await doc("test-strategy.md");
    assert.match(ts, /GET \/api\/orders\/:param\]\([^)]*\) \| unknown id \| 404 \| API/);
    assert.match(ts, /Export orders to CSV\]\([^)]*\) \| main flow of the use case/);
    assert.match(await doc("brd.md"), /What the system does \(from the code\)[\s\S]*The shop lets staff/);

    const before = await snapshot(ctx.store.root);
    const second = await pipeline(ctx, scripted());
    assert.equal(second.enrich.enriched.length, 0, "summaries are not rewritten");
    assert.equal(second.usecases.written.length, 0, "use cases are not rewritten");
    assert.equal(second.overview.written.length, 0);
    assert.equal(second.specs.written.length, 0, "component specs are not rewritten");
    const after = await snapshot(ctx.store.root);
    const changed = Object.keys({ ...before, ...after }).filter((f) => before[f] !== after[f]);
    assert.deepEqual(changed, [], "a rerun on unchanged code and documents is byte-identical");
  } finally {
    await ctx.done();
  }
});

test("use cases: one repair round after a refusal; an outdated use case is replaced by a note when the answer stays refused", async () => {
  const ctx = await setup();
  try {
    await pipeline(ctx, scripted());
    const page = async () => readFile(path.join(ctx.store.root, "functional", "features", "FEAT-export-orders-to-csv.md"), "utf8");
    const invented = JSON.stringify({ actor: "User", steps: ["Open the 'Download Center' section.", "Ask for the CSV export."] });
    const fixed = JSON.stringify({ actor: "User", steps: ["Request the CSV export with GET /api/orders/export/csv.", "Receive the file of all orders."] });
    const prompts = [];
    const repairing = { complete: async ({ prompt }) => (prompts.push(prompt), prompts.length === 1 ? invented : fixed) };
    const r1 = await writeUseCases({ store: ctx.store, llm: repairing, force: true, only: ["FEAT-export-orders-to-csv"] });
    assert.deepEqual(r1.written, ["FEAT-export-orders-to-csv"]);
    assert.match(prompts[1], /refused \(names "Download Center"/, "the second call says why");
    assert.match(await page(), /Receive the file of all orders/);

    const stubborn = { complete: async () => invented };
    const r2 = await writeUseCases({ store: ctx.store, llm: stubborn, force: true, only: ["FEAT-export-orders-to-csv"] });
    assert.equal(r2.failed.length, 1);
    const body = await page();
    assert.doesNotMatch(body, /Receive the file of all orders|Download Center' section/, "no outdated or refused text left");
    assert.match(body, /_No use case yet: the model's last answer was refused/);
    const r3 = await writeUseCases({ store: ctx.store, llm: repairing, only: ["FEAT-export-orders-to-csv"] });
    assert.equal(r3.current.length, 0, "a refused note is retried on the next run");
  } finally {
    await ctx.done();
  }
});

test("pipeline: a model that answers garbage breaks nothing and writes nothing it said", async () => {
  const ctx = await setup();
  try {
    const r = await pipeline(ctx, garbage());
    const nodes = (await ctx.store.loadAll()).nodes;
    assert.equal(nodes.filter((n) => n.fm.type === "Endpoint").length, 12, "the code scan is untouched");
    assert.equal(nodes.filter((n) => n.fm.origin === "discovery.intake" && n.fm.type !== "Source").length, 0, "no proposals from garbage");
    assert.equal(nodes.filter((n) => n.fm.type === "Feature").length, 0);
    assert.equal(r.enrich.enriched.length, 0);
    assert.ok(r.enrich.failed.length > 10 && r.enrich.failed.every((f) => /answer not used/.test(f.error)));
    assert.ok(nodes.every((n) => !/lol|As an AI/.test(n.body)), "no garbage in the KB");
    assert.equal(r.overview.written.length, 0);
    assert.match(r.overview.failed[0].error, /answer not used/);
  } finally {
    await ctx.done();
  }
});

test("enrich: a refused summary is asked again once with the reason, so it does not fail every run", async () => {
  const ctx = await setup();
  try {
    const base = scripted();
    let retries = 0;
    const guessing = {
      ...base,
      complete: async (req) => {
        if (!req.system.startsWith("You write entries")) return base.complete(req);
        if (/was refused \(guesses/.test(req.prompt)) return (retries++, base.complete(req));
        return "This item probably handles the orders of the shop for its staff.";
      },
    };
    const r = await pipeline(ctx, guessing);
    assert.ok(r.enrich.enriched.length > 10);
    assert.equal(r.enrich.failed.length, 0);
    assert.equal(retries, r.enrich.enriched.length, "one repair call per summary");
  } finally {
    await ctx.done();
  }
});

test("use case checks: invented roles dropped, unlinked paths and guesses rejected, must touch the feature", () => {
  const members = [{ fm: { title: "GET /api/orders/export/csv", attrs: {} } }];
  const facts = { members, rules: [], criteria: [], paths: new Set(["/api/orders/export/csv"]) };
  const ok = parseUseCase('Sure: {"actor":"Administrator","steps":["Open the orders screen.","Ask for the CSV export."],"alternatives":[],"preconditions":[]}');
  assert.equal(useCaseProblem(ok, facts, ["Operations manager"]), undefined);
  assert.equal(ok.actor, "User", "a role the KB does not have is not kept");
  const bad = (steps) => useCaseProblem(parseUseCase(JSON.stringify({ actor: "User", steps })), facts, []);
  assert.match(bad(["Open it.", "Call /api/admin/purge to export."]), /names \/api\/admin\/purge/);
  assert.match(bad(["The user probably exports.", "Then the CSV export runs."]), /guesses/);
  assert.match(bad(["Open the dashboard.", "Look at the numbers."]), /do not mention any screen or API/);
  assert.match(bad(["Only one export step."]), /fewer than 2 steps/);
  assert.equal(useCaseProblem(parseUseCase("not json"), facts, []), "not the requested JSON");
  // invented screen elements and status codes the APIs never return
  const strict = { ...facts, codes: new Set([200, 401, 403]), text: 'Feature: Export orders to CSV\n- Endpoint "GET /api/orders/export/csv"' };
  const check = (uc) => useCaseProblem(parseUseCase(JSON.stringify({ actor: "User", ...uc })), strict, []);
  assert.match(check({ steps: ["Open the 'Download Center' section.", "Ask for the CSV export."] }), /names "Download Center", which is not in the facts/);
  assert.match(check({ steps: ["Request the CSV export.", "Receive the file."], alternatives: ["Unknown order: 404"] }), /status code 404/);
  assert.equal(check({ steps: ["Request the CSV export with GET /api/orders/export/csv.", "Receive the file."], alternatives: ["Without the manager role: 403"] }), undefined);
});

test("component specs: written from actions, checked, critiqued, and in the UI spec", async () => {
  const ctx = await setup();
  try {
    const r = await pipeline(ctx, scripted());
    assert.ok(r.specs.written.length > 0, "at least one component with actions gets a description");
    assert.equal(r.specs.failed.length, 0);
    const id = r.specs.written[0];
    const n = (await ctx.store.loadAll()).nodes.find((x) => x.fm.id === id);
    assert.match(n.body, /## How it works/);
    assert.match(n.body, /A person can use “/);
    const res = r.verify.results.find((x) => x.id === id);
    assert.ok(res.checks.some((c) => c.check === "critique" && /^description is supported by the actions found in the code/.test(c.message)), "the critic checked the description");
    const ui = await readFile(path.join(ctx.store.root, "_docs", "ui-spec.md"), "utf8");
    assert.match(ui, /A person can use “/, "the description is in the UI spec");
  } finally {
    await ctx.done();
  }
});

test("component spec checks: prose only, names and paths from the facts", () => {
  const facts = 'Component: OrderForm\n- “Save order” (submit): checks quantity (at least 1); sends POST /api/orders; on success shows “Order saved”; _no message when it fails_.';
  assert.equal(componentSpecProblem("A person fills in the order and presses “Save order”. The quantity must be at least 1. On success the screen shows “Order saved”; no message is shown when it fails.", facts), undefined);
  assert.match(componentSpecProblem("A person presses “Submit order” and the order is saved to the server right away.", facts), /names "Submit order"/);
  // punctuation inside the quotes belongs to the sentence
  assert.equal(componentSpecProblem("A person fills in the order and presses “Save order,” then the screen shows “Order saved.” The quantity must be at least 1.", facts), undefined);
  assert.match(componentSpecProblem("Pressing “Save order” sends the order to /api/v2/orders for saving right away.", facts), /names \/api\/v2\/orders/);
  assert.match(componentSpecProblem("Pressing “Save order” sends the order; a 409 is returned when it already exists here.", facts), /status code 409/);
  assert.match(componentSpecProblem("- Save order\n- Cancel", facts), /list/);
  assert.match(componentSpecProblem("The form probably validates the quantity before sending the order to the server.", facts), /guesses/);
});

test("summary shape check", () => {
  assert.equal(summaryProblem("Deletes an order by id. Only admins may call it."), undefined);
  assert.match(summaryProblem('{"summary": "x"}'), /JSON/);
  assert.match(summaryProblem("- does a thing\n- and another thing here now"), /list/);
  assert.match(summaryProblem("As an AI language model I cannot see the code here."), /refusal/);
  assert.match(summaryProblem("Too short."), /short/);
  assert.match(summaryProblem("Lists the orders of the signed-in user and lets them open one, which then shows the"), /cut off/);
  assert.match(summaryProblem("This module is probably used for billing and appears to be incomplete."), /guesses/);
  assert.equal(
    cleanSummary("Here is a summary of the given endpoint: Lists users for the [Users page](../ux/pages/PAGE-users.md)."),
    "Lists users for the Users page.",
  );
});
