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
import { staticPlugin, intakePlugin, featuresPlugin, runDiscovery, enrichSummaries, SOURCES_DIR, summaryProblem, cleanSummary } from "@kbx/discovery";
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
  const verify = await verifyKb({ kb: store, repo: root, workDir, critique: true, llm, today: "2026-12-06" });
  const docs = await generateDocs({ store, manifest });
  return { runs, enrich, verify, docs };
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
    assert.ok(first.docs.written.includes("brd.md") || first.docs.written.some((f) => /brd/.test(f)), JSON.stringify(first.docs.written));
    const doc = (name) => readFile(path.join(ctx.store.root, "_docs", name), "utf8");
    assert.match(await doc("functional-spec.md"), /Export orders to CSV/);
    assert.match(await doc("functional-spec.md"), /Only administrators delete orders/);
    assert.match(await doc("brd.md"), /Finance/);
    assert.match(await doc("brd.md"), /## 5\. Open questions\s+[^#]*Who approves refunds\?/, "open questions reach the BRD");
    assert.match(await doc("brd.md"), /Users and roles/);
    assert.match(await doc("lld.md"), /\/api\/orders\/export\/csv/);

    const before = await snapshot(ctx.store.root);
    const second = await pipeline(ctx, scripted());
    assert.equal(second.enrich.enriched.length, 0, "summaries are not rewritten");
    const after = await snapshot(ctx.store.root);
    const changed = Object.keys({ ...before, ...after }).filter((f) => before[f] !== after[f]);
    assert.deepEqual(changed, [], "a rerun on unchanged code and documents is byte-identical");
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
  } finally {
    await ctx.done();
  }
});

test("summary shape check", () => {
  assert.equal(summaryProblem("Deletes an order by id. Only admins may call it."), undefined);
  assert.match(summaryProblem('{"summary": "x"}'), /JSON/);
  assert.match(summaryProblem("- does a thing\n- and another thing here now"), /list/);
  assert.match(summaryProblem("As an AI language model I cannot see the code here."), /refusal/);
  assert.match(summaryProblem("Too short."), /short/);
  assert.match(summaryProblem("This module is probably used for billing and appears to be incomplete."), /guesses/);
  assert.equal(
    cleanSummary("Here is a summary of the given endpoint: Lists users for the [Users page](../ux/pages/PAGE-users.md)."),
    "Lists users for the Users page.",
  );
});
