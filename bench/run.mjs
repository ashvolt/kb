#!/usr/bin/env node
// kbx benchmark: discovery -> spec with local models, scored against answer keys (bench/gold).
//
//   pnpm build
//   node bench/run.mjs --models qwen2.5:7b,qwen3:4b            # all stages, results in bench/results/
//   node bench/run.mjs --models qwen2.5:3b --stages features    # one stage
//   node bench/run.mjs --models qwen2.5:14b --timeout 15        # give up on a model call after 15 minutes
//   node bench/run.mjs --report                                 # rebuild the report from saved results
//
// Everything stays on this machine: models are called on the local Ollama (--base), the public test
// repositories are cloned once at pinned commits. Results of earlier runs are kept and merged, so models
// can be benchmarked one at a time.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KbStore, getAutoBlock, setAutoBlock, writeManifest } from "../packages/spec/dist/index.js";
import { staticPlugin, featuresPlugin, intakePlugin, runDiscovery, enrichSummaries, SOURCES_DIR } from "../packages/discovery/dist/index.js";
import { verifyKb } from "../packages/verify/dist/index.js";
import { OpenAICompatibleProvider } from "../packages/llm/dist/index.js";
import { writeReport } from "./report.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BENCH = path.join(ROOT, "bench");
const args = parseArgs(process.argv.slice(2));
const OUT = path.resolve(args.out ?? path.join(BENCH, "results"));
const RESULTS = path.join(OUT, "results.json");

const CORPORA = {
  shop: { kind: "local", src: path.join(ROOT, "examples/sample-app"), gold: "shop.json", exclude: ["runtime-demo.mjs", "intake/**"], features: true, intake: true, critique: true, summaries: true },
  "realworld-express": { kind: "git", url: "https://github.com/gothinkster/node-express-realworld-example-app.git", commit: "30b68e1e881462b2f4164ea09ab4c4f5699c7b0b", gold: "realworld.json", features: true, summaries: true },
  "realworld-fastapi": { kind: "git", url: "https://github.com/nsidnev/fastapi-realworld-example-app.git", commit: "029eb7781c60d5f563ee8990a0cbfb79b244538c", gold: "realworld.json" },
  "realworld-spring": { kind: "git", url: "https://github.com/gothinkster/spring-boot-realworld-example-app.git", commit: "ee17e31aafe733d98c4853c8b9a74d7f2f6c924a", gold: "realworld.json" },
};
const STAGES = ["static", "intake", "features", "summaries", "critique"];
const SUMMARY_NODES = 6; // per corpus: the first N answer-key endpoints found
const WORK = path.resolve(args.work ?? path.join(tmpdir(), "kbx-bench"));
// run folders are saved relative to the work folder: results.json holds no machine paths
const runDir = (kb) => path.resolve(WORK, kb);

if (args.report) {
  // summaries are re-scored from the saved KBs, so a stricter scorer applies to earlier runs too
  const saved = await loadResults();
  for (const r of saved) if (r.kb && path.isAbsolute(r.kb)) r.kb = path.relative(WORK, r.kb).split(path.sep).join("/");
  for (const r of saved.filter((x) => x.stage === "summaries" && x.metrics && x.kb && existsSync(runDir(x.kb)))) {
    const gold = JSON.parse(await readFile(path.join(BENCH, "gold", CORPORA[r.corpus].gold), "utf8"));
    const dir = runDir(r.kb);
    const nodes = (await new KbStore(path.join(dir, "kb")).loadAll()).nodes;
    r.metrics = { ...(await scoreSummaries(nodes, r.metrics.perNode.map((p) => p.id), dir, undefined, gold.summaryFacts)), failed: r.metrics.failed };
  }
  await mkdir(OUT, { recursive: true });
  await writeFile(RESULTS, JSON.stringify(saved, null, 2));
  await writeReport(OUT, saved);
  console.log(`report: ${path.join(OUT, "report.md")}`);
  process.exit(0);
}

const models = (args.models ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const stages = (args.stages ?? STAGES.join(",")).split(",").map((s) => s.trim());
const base = args.base ?? "http://localhost:11434/v1";
if (!models.length && !stages.includes("static")) fail("--models is required (comma-separated Ollama model names)");

const results = await loadResults();
const save = async () => {
  await mkdir(OUT, { recursive: true });
  await writeFile(RESULTS, JSON.stringify(results, null, 2));
  await writeReport(OUT, results);
};

// ---------------------------------------------------------------- sources + static baseline (no model)
await mkdir(WORK, { recursive: true });
const baseline = {};
for (const [name, c] of Object.entries(CORPORA)) {
  const src = path.join(WORK, "src", name);
  if (c.kind === "git") await gitAt(c.url, c.commit, src);
  else if (!existsSync(src)) await cp(c.src, src, { recursive: true, filter: (p) => !/[\\/](node_modules|kb|\.kbx|\.git)$/.test(p) });
  const dir = path.join(WORK, "base", name);
  await rm(dir, { recursive: true, force: true });
  await cp(src, dir, { recursive: true, filter: (p) => !/[\\/](node_modules|\.git)$/.test(p) });
  const store = new KbStore(path.join(dir, "kb"));
  await writeManifest(store.root, { product: name });
  const t0 = Date.now();
  const [r] = await runDiscovery({ plugins: [staticPlugin], repo: dir, kb: store, workDir: path.join(dir, ".kbx"), options: { static: { exclude: c.exclude ?? [] } } });
  const gold = JSON.parse(await readFile(path.join(BENCH, "gold", c.gold), "utf8"));
  if (c.intake) {
    await mkdir(path.join(store.root, SOURCES_DIR), { recursive: true });
    for (const s of gold.intake.sources) await cp(path.join(c.src, "intake", s), path.join(store.root, SOURCES_DIR, s));
  }
  baseline[name] = { dir, gold };
  if (stages.includes("static")) {
    const nodes = (await store.loadAll()).nodes;
    put({ model: "(none)", corpus: name, stage: "static", seconds: (Date.now() - t0) / 1000, metrics: scoreStatic(nodes, gold), stats: r.result.stats });
  }
}
await save();

// ---------------------------------------------------------------- per model
for (const model of models) {
  const slug = model.replace(/[^\w.-]+/g, "_");
  const provider = new OpenAICompatibleProvider("bench", {
    baseUrl: base,
    model,
    ...(args.timeout ? { timeoutMs: Number(args.timeout) * 60_000 } : {}), // minutes per model call
    ...(/^qwen3/.test(model) ? { think: false } : {}),
  });
  const meter = metered(provider);
  const llm = { for: () => meter.provider };
  if (!(await provider.ping())) fail(`${base} is not reachable (ollama serve)`);

  for (const [name, c] of Object.entries(CORPORA)) {
    const { gold } = baseline[name];
    const stage = async (id, fn) => {
      if (!stages.includes(id) || !c[id]) return;
      const dir = path.join(WORK, "runs", slug, name, id);
      await rm(dir, { recursive: true, force: true });
      await cp(baseline[name].dir, dir, { recursive: true });
      const store = new KbStore(path.join(dir, "kb"));
      meter.reset();
      const t0 = Date.now();
      let metrics;
      let error;
      try {
        metrics = await fn({ dir, store });
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      const row = { model, corpus: name, stage: id, seconds: (Date.now() - t0) / 1000, calls: meter.calls, failedCalls: meter.failed, metrics, error, kb: path.relative(WORK, dir).split(path.sep).join("/") };
      put(row);
      await save();
      console.log(`${model} ${name} ${id}: ${error ? `ERROR ${error}` : JSON.stringify(metrics?.score ?? metrics)} (${row.seconds.toFixed(0)} s, ${meter.calls} calls)`);
    };

    await stage("intake", async ({ dir, store }) => {
      const [r] = await runDiscovery({ plugins: [intakePlugin], repo: dir, kb: store, workDir: path.join(dir, ".kbx"), llm });
      return scoreIntake((await store.loadAll()).nodes, gold.intake, r.result.stats);
    });
    await stage("features", async ({ dir, store }) => {
      const [r] = await runDiscovery({ plugins: [featuresPlugin], repo: dir, kb: store, workDir: path.join(dir, ".kbx"), llm });
      return scoreFeatures((await store.loadAll()).nodes, gold, r.result.stats);
    });
    await stage("summaries", async ({ dir, store }) => {
      const nodes = (await store.loadAll()).nodes;
      const ids = gold.endpoints.map((e) => endpointNode(nodes, e)?.fm.id).filter(Boolean).slice(0, SUMMARY_NODES);
      const er = await enrichSummaries({ store, repo: dir, llm: meter.provider, only: ids });
      return scoreSummaries((await store.loadAll()).nodes, ids, dir, er, gold.summaryFacts);
    });
    await stage("critique", async ({ dir, store }) => scoreCritique(store, dir, llm, JSON.parse(await readFile(path.join(BENCH, "gold", "critique.json"), "utf8"))));
  }
}
await save();
console.log(`results: ${RESULTS}\nreport:  ${path.join(OUT, "report.md")}`);

// ================================================================ scoring

/** "GET '/api/orders/:param'" -> "GET /orders/:param": quotes and a leading /api are ignored. */
function normEndpoint(s) {
  return s.replace(/'/g, "").replace(/\s+/, " ").replace(/ \/api(?=\/|$)/, " ").replace(/ $/, " /").trim();
}
function endpointNode(nodes, e) {
  const want = normEndpoint(e);
  return nodes.find((n) => n.fm.type === "Endpoint" && n.fm.status !== "stale" && normEndpoint(n.fm.title) === want);
}

function scoreStatic(nodes, gold) {
  const found = new Set(nodes.filter((n) => n.fm.type === "Endpoint" && n.fm.status !== "stale").map((n) => normEndpoint(n.fm.title)));
  const want = gold.endpoints.map(normEndpoint);
  const infra = new Set((gold.infra ?? []).map(normEndpoint));
  const hit = want.filter((e) => found.has(e));
  const extra = [...found].filter((e) => !want.includes(e) && !infra.has(e));
  const recall = hit.length / want.length;
  const precision = hit.length / Math.max(1, hit.length + extra.length);
  return { score: round(f1(precision, recall)), recall: round(recall), precision: round(precision), missed: want.filter((e) => !found.has(e)), extra };
}

function words(s) {
  return (s ?? "").toLowerCase().replace(/[^\p{L}\p{N},]+/gu, " ").split(" ").filter(Boolean);
}
function mentions(text, stem) {
  return words(text).some((w) => w.startsWith(stem.toLowerCase()));
}

function scoreIntake(nodes, key, stats) {
  const items = nodes.filter((n) => n.fm.origin === "discovery.intake" && n.fm.type !== "Source");
  const text = (n) => `${n.fm.title} ${getAutoBlock(n.body, "summary") ?? ""}`;
  const matches = (n, g, typed) => (!typed || g.types.includes(n.fm.type)) && (g.all ? g.all.every((s) => mentions(text(n), s)) : g.any.some((s) => mentions(text(n), s)));
  const found = key.items.map((g) => ({ id: g.id, typed: items.find((n) => matches(n, g, true)), loose: items.find((n) => matches(n, g, false)) }));
  const recall = found.filter((f) => f.typed).length / key.items.length;
  const looseRecall = found.filter((f) => f.loose).length / key.items.length;
  const ok = items.filter((n) => key.items.some((g) => matches(n, g, false)) || key.allowed.includes(n.fm.type));
  const precision = items.length ? ok.length / items.length : 0;
  // an open decision must stay a question, not become a requirement
  const sources = nodes.filter((n) => n.fm.type === "Source").map((n) => getAutoBlock(n.body, "extracted") ?? "").join("\n");
  const questionKept = key.openQuestions.every((q) => q.any.some((s) => new RegExp(`${s}[^\\n]*\\?`, "i").test(sources)));
  const wrongRequirement = items.filter((n) => ["Requirement", "BusinessRule", "Feature"].includes(n.fm.type) && key.notRequirements.some((q) => q.any.some((s) => mentions(text(n), s))));
  const score = f1(precision, recall) * (wrongRequirement.length ? 0.9 : 1);
  return {
    score: round(score),
    recall: round(recall),
    looseRecall: round(looseRecall),
    precision: round(precision),
    proposed: items.length,
    rejected: stats?.rejected ?? 0,
    questionKept,
    decisionAsRequirement: wrongRequirement.map((n) => n.fm.title),
    missed: found.filter((f) => !f.typed).map((f) => (f.loose ? `${f.id} (found as ${f.loose.fm.type})` : f.id)),
    unexpected: items.filter((n) => !ok.includes(n)).map((n) => `${n.fm.type}: ${n.fm.title}`),
    items: items.map((n) => `${n.fm.type}: ${n.fm.title}`).sort(),
  };
}

function scoreFeatures(nodes, gold, stats) {
  const infra = new Set((gold.infra ?? []).map(normEndpoint));
  const goldOf = new Map();
  for (const g of gold.features) for (const e of g.endpoints) goldOf.set(normEndpoint(e), g.id);
  const area = (e) => e.split(" ")[1]?.split("/")[1]?.replace(/s$/, "") ?? "";
  const feats = nodes.filter((n) => n.fm.type === "Feature" && n.fm.origin === "discovery.features" && n.fm.status === "proposed");
  const rows = feats.map((f) => {
    const members = nodes.filter((n) => (n.fm.edges.implements ?? []).includes(f.fm.id));
    const eps = members.filter((n) => n.fm.type === "Endpoint").map((n) => normEndpoint(n.fm.title));
    const groups = [...new Set(eps.map((e) => goldOf.get(e)).filter(Boolean))];
    const areas = new Set(eps.filter((e) => !infra.has(e)).map(area));
    const ok = groups.length > 0 || (eps.every((e) => !infra.has(e)) && members.some((n) => n.fm.type !== "Endpoint"));
    return { title: f.fm.title, endpoints: eps, groups, ok, mixed: areas.size > 1 };
  });
  const hitGroups = new Set(rows.flatMap((r) => r.groups));
  const linked = new Set(rows.flatMap((r) => r.endpoints));
  const goldEps = [...goldOf.keys()];
  const recall = hitGroups.size / gold.features.length;
  const precision = rows.length ? rows.filter((r) => r.ok).reduce((s, r) => s + (r.mixed ? 0.5 : 1), 0) / rows.length : 0;
  return {
    score: round(f1(precision, recall)),
    recall: round(recall),
    precision: round(precision),
    endpointCoverage: round(goldEps.filter((e) => linked.has(e)).length / goldEps.length),
    proposed: rows.length,
    rejected: stats?.rejected ?? 0,
    missedGroups: gold.features.filter((g) => !hitGroups.has(g.id)).map((g) => g.title),
    features: rows.map((r) => `${r.title}${r.ok ? "" : " ✗"}${r.mixed ? " (mixes areas)" : ""}: ${r.endpoints.join(", ") || "(no endpoints)"}`),
  };
}

/**
 * Per summary: the key facts from the answer key (weight 3), plus rules over the code: roles and login named
 * when the code requires them, no invented roles, permissions or status codes, no guessing, no wrapping.
 */
async function scoreSummaries(nodes, ids, repo, er, facts = {}) {
  const ROLE_WORDS = ["admin", "administrator", "manager", "staff", "owner", "moderator"];
  const per = [];
  for (const id of ids) {
    const n = nodes.find((x) => x.fm.id === id);
    const s = getAutoBlock(n?.body ?? "", "summary") ?? "";
    const want = Object.entries(facts).find(([k]) => k !== "_note" && n && normEndpoint(k) === normEndpoint(n.fm.title))?.[1] ?? [];
    const factHits = want.filter((alts) => alts.some((a) => s.toLowerCase().includes(a.toLowerCase())));
    const factRecall = want.length ? factHits.length / want.length : 1;
    let code = "";
    for (const ref of n?.fm.evidence.code ?? []) {
      const m = ref.match(/^(.*)#L(\d+)-L(\d+)$/);
      const file = await readFile(path.join(repo, m ? m[1] : ref), "utf8").catch(() => "");
      code += m ? file.split(/\r?\n/).slice(Number(m[2]) - 1, Number(m[3]) + 2).join("\n") : file;
    }
    const lc = code.toLowerCase();
    const roles = [...code.matchAll(/requireRole\(\s*["'](\w+)["']/g)].map((x) => x[1].toLowerCase());
    const auth = /auth\.required|requireAuth|@PreAuthorize|Depends\(get_current_user/i.test(code);
    const checks = {
      written: s.length > 0 && !/^_Not summarised/.test(s),
      lengthOk: words(s).length >= 12 && words(s).length <= 160,
      noIdPlaceholder: !/:param/.test(s),
      rolesMentioned: roles.every((r) => mentions(s, r.slice(0, 5))),
      authMentioned: !auth || /log(ged)?[ -]?in|authenticat|token|sign(ed)?[ -]?in|current user/i.test(s),
      noInventedRole: ROLE_WORDS.filter((w) => mentions(s, w)).every((w) => lc.includes(w.slice(0, 5))),
      noInventedStatus: [...s.matchAll(/\b([1-5]\d\d)\b/g)].every((x) => code.includes(x[1])),
      // a claim about access control the code does not make (negated sentences such as "checks no role" are fine)
      noInventedPermission:
        roles.length > 0 || auth || /role|permission|authori[sz]|isAdmin|guard/i.test(code)
          ? true
          : !s.split(/(?<=[.!?])\s+/).some((x) => !/\b(no|not|without|none|any)\b/i.test(x) && /\b(roles?|permissions?|authori[sz]ed|admins?|administrators?|only (?:\w+ ){0,2}can)\b/i.test(x)),
      noGuessing: !/\b(likely|probably|presumably|possibly|seems to|appears to|might be|may be used)\b/i.test(s),
      clean: !/^(here is|here's|summary:)|\]\(|```|^#/im.test(s),
    };
    const vals = Object.values(checks);
    const ok = vals.filter(Boolean).length;
    const score = checks.written ? (ok + 3 * factRecall) / (vals.length + 3) : 0;
    per.push({
      id,
      score,
      factRecall,
      missedFacts: want.filter((alts) => !factHits.includes(alts)).map((alts) => alts[0]),
      failed: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
      summary: s,
    });
  }
  const score = per.length ? per.reduce((a, p) => a + p.score, 0) / per.length : 0;
  return { score: round(score), nodes: per.length, failed: er?.failed?.length ?? 0, factRecall: round(per.reduce((a, p) => a + p.factRecall, 0) / Math.max(1, per.length)), perNode: per };
}

async function scoreCritique(store, repo, llm, key) {
  const outcomes = [];
  for (const c of key.cases) {
    const nodes = (await store.loadAll()).nodes;
    const n = endpointNode(nodes, c.node);
    if (!n) {
      outcomes.push({ node: c.node, variant: "-", expected: "-", got: "node not found", correct: false });
      continue;
    }
    for (const v of [{ error: "none", text: c.good }, ...c.bad]) {
      const cur = (await store.loadAll()).nodes.find((x) => x.fm.id === n.fm.id);
      await store.write({ ...cur, body: setAutoBlock(cur.body, "summary", v.text) });
      const r = await verifyKb({ kb: store, repo, workDir: path.join(repo, ".kbx"), critique: true, critiqueGate: "partly", llm, dryRun: true }); // the critic's own judgement, not the default gate
      const check = r.results.find((x) => x.id === n.fm.id)?.checks.find((x) => x.check === "critique");
      const got = !check ? "not critiqued" : check.outcome === "pass" ? "supported" : check.outcome === "info" ? "no verdict" : "flagged";
      const expected = v.error === "none" ? "supported" : "flagged";
      outcomes.push({ node: c.node, variant: v.error, expected, got, correct: got === expected, message: check?.message });
    }
  }
  const good = outcomes.filter((o) => o.expected === "supported");
  const bad = outcomes.filter((o) => o.expected === "flagged");
  const goodPass = good.filter((o) => o.correct).length / Math.max(1, good.length);
  const badCaught = bad.filter((o) => o.correct).length / Math.max(1, bad.length);
  return { score: round((goodPass + badCaught) / 2), goodPassed: round(goodPass), badCaught: round(badCaught), noVerdict: outcomes.filter((o) => o.got === "no verdict").length, outcomes };
}

// ================================================================ helpers

function f1(p, r) {
  return p + r ? (2 * p * r) / (p + r) : 0;
}
function round(x) {
  return Math.round(x * 1000) / 1000;
}
function put(row) {
  const i = results.findIndex((r) => r.model === row.model && r.corpus === row.corpus && r.stage === row.stage);
  row.at = new Date().toISOString();
  if (i >= 0) results[i] = row;
  else results.push(row);
}
async function loadResults() {
  return JSON.parse(await readFile(RESULTS, "utf8").catch(() => "[]"));
}
function metered(p) {
  const m = {
    calls: 0,
    failed: 0,
    reset() {
      m.calls = 0;
      m.failed = 0;
    },
    provider: {
      name: p.name,
      model: p.model,
      isLocal: p.isLocal,
      ping: () => p.ping(),
      complete: async (req) => {
        m.calls++;
        try {
          return await p.complete(req);
        } catch (e) {
          m.failed++;
          throw e;
        }
      },
    },
  };
  return m;
}
async function gitAt(url, commit, dir) {
  if (existsSync(path.join(dir, ".git"))) {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
    if (head === commit) return;
  }
  await rm(dir, { recursive: true, force: true });
  execFileSync("git", ["clone", "--quiet", url, dir], { stdio: "inherit" });
  execFileSync("git", ["checkout", "--quiet", commit], { cwd: dir, stdio: "inherit" });
}
function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    const k = a[i].replace(/^--/, "");
    if (a[i + 1] === undefined || a[i + 1].startsWith("--")) o[k] = true;
    else o[k] = a[++i];
  }
  return o;
}
function fail(m) {
  console.error(m);
  process.exit(1);
}
