// The speed (SLA) report from recorded sessions: levels, causes, one finding per problem, the newest
// walk of a screen, NFR targets, and decisions kept across runs. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { causesOf, levelOf, serialChain, slaMarkdown, slaReport, DEFAULT_SLA } from "../dist/index.js";

const node = (id, type, attrs = {}, edges = {}) => ({ fm: { id, type, title: id, status: "draft", attrs, edges, evidence: {} }, body: "", path: `${id}.md` });
const session = (title, mode, startedAt, steps, extra = {}) => ({ kbxSession: 1, title, mode, role: "user", startedAt, durationMs: 60_000, marks: [], steps, background: [], ...extra });
const call = (method, path, startT, durationMs, more = {}) => ({ method, path, startT, durationMs, ...more });

const nodes = [
  node("API-get-api-orders", "Endpoint", { method: "GET", path: "/api/orders" }),
  node("API-get-api-report", "Endpoint", { method: "GET", path: "/api/report" }),
  node("NFR-report", "NFR", { target: "p95 < 3 s" }, { constrains: ["API-get-api-report"] }),
  node("PAGE-orders", "Page", { route: "/orders" }),
  node("FLOW-checkout", "UserFlow", {}, {}),
];
nodes[4].fm.evidence.runtime = ["recorded in .kbx/recordings/2026-12-20-checkout/checkout.kbx-session.json"];

test("levels: over twice the target is high, over is medium, close is low", () => {
  assert.equal(levelOf(2100, 1000), "high");
  assert.equal(levelOf(1001, 1000), "medium");
  assert.equal(levelOf(800, 1000), "low");
  assert.equal(levelOf(799, 1000), undefined);
});

test("causes: calls one after another, a slow server, repeats, the browser busy, drawing after the data", () => {
  const calls = [call("GET", "/api/a", 1000, 600), call("GET", "/api/b", 1610, 300), call("GET", "/api/me", 1000, 50), call("GET", "/api/me", 1100, 50)];
  assert.deepEqual(serialChain(calls).map((c) => c.path), ["/api/a", "/api/b"]);
  const s = { n: 2, kind: "click", t: 1000, calls, perf: { readyMs: 2000, longTasks: { count: 3, totalMs: 450, longestMs: 250 }, downloads: { count: 3, bytes: 2_500_000, slowest: { file: "/big.js", ms: 900, bytes: 2_000_000 } } } };
  const { causes, fixes } = causesOf(s, DEFAULT_SLA);
  const all = causes.join("\n");
  assert.match(all, /2 calls one after another \(GET \/api\/a → GET \/api\/b\)/);
  assert.match(all, /waiting for the server: GET \/api\/a took 600 ms/);
  assert.match(all, /GET \/api\/me asked 2 times/);
  assert.match(all, /downloads: 2\.5 MB in 3 file\(s\), the slowest \/big\.js/);
  assert.match(all, /kept the browser busy 450 ms/);
  assert.match(all, /kept changing 1\.1 s after the last answer/);
  assert.match(fixes[0], /at the same time/);
});

test("report: failures critical in a person's workflow, slow calls and screens ranked, one finding per repeated call, NFR target", () => {
  const checkout = session("Checkout", "manual", "2026-12-20T10:00:00Z", [
    { n: 1, kind: "open", t: 0, path: "/orders", perf: { readyMs: 400 }, calls: [call("GET", "/api/orders", 10, 2500), call("GET", "/api/me", 20, 40), call("GET", "/api/me", 30, 40), call("GET", "/api/me", 40, 40)] },
    { n: 2, kind: "click", t: 5000, target: { label: "Pay" }, perf: { readyMs: 3000, shift: 0.3 }, calls: [call("POST", "/api/pay", 5010, 120, { status: 500 })] },
    { n: 3, kind: "click", t: 9000, target: { label: "Report" }, perf: { readyMs: 900 }, calls: [call("GET", "/api/report", 9010, 2300)] },
  ]);
  // an older recording of the same workflow does not count
  const old = session("Checkout", "manual", "2026-12-01T10:00:00Z", [{ n: 1, kind: "open", t: 0, path: "/orders", calls: [call("GET", "/api/old", 0, 9000)] }]);
  const walkOld = session("Walk: Orders", "auto", "2026-12-19T10:00:00Z", [{ n: 1, kind: "open", t: 0, path: "/list", perf: { readyMs: 5000 } }]);
  const walkNew = session("Walk: Orders", "auto", "2026-12-21T10:00:00Z", [
    { n: 1, kind: "open", t: 0, path: "/list", perf: { readyMs: 300 }, calls: [call("GET", "/api/me", 0, 30), call("GET", "/api/me", 5, 30), call("GET", "/api/me", 9, 30), call("GET", "/api/me", 12, 30)] },
  ]);
  const r = slaReport({ nodes, sessions: [{ name: "2026-12-20-checkout", session: checkout }, { name: "2026-12-01-checkout", session: old }, { name: "w1", session: walkOld }, { name: "w2", session: walkNew }], now: new Date("2026-12-22T00:00:00Z") });
  const by = (kind) => r.findings.filter((f) => f.kind === kind);
  assert.equal(r.sessions, 2, "the newest Checkout and the newest walk (the older walk shows nothing the newer does not)");

  const failed = by("failed");
  assert.equal(failed.length, 1);
  assert.equal(failed[0].level, "critical");
  assert.deepEqual(failed[0].workflows, [{ title: "Checkout", id: "FLOW-checkout", mode: "manual" }]);
  assert.deepEqual(failed[0].evidence, [{ session: "2026-12-20-checkout", step: 2, what: '"Pay" on /orders' }]);

  const api = by("slow-api");
  assert.deepEqual(api.map((f) => [f.subject, f.level, f.targetMs, f.targetFrom]), [["GET /api/orders", "high", 1000, "sla.apiMs"]], "GET /api/report is within its NFR's 3 s");
  assert.equal(api[0].endpoint, "API-get-api-orders");
  assert.ok(!r.findings.some((f) => f.subject.includes("/api/old")));

  const screen = by("slow-screen");
  assert.deepEqual(screen.map((f) => [f.subject, f.level]), [['"Pay" on /orders', "medium"]]);
  assert.equal(screen[0].page, "PAGE-orders");
  assert.ok(!r.findings.some((f) => f.ms === 5000), "the older walk of /list is left out");

  const rep = by("repeated-call");
  assert.equal(rep.length, 1, "one finding for GET /api/me");
  assert.equal(rep[0].title, "GET /api/me asked up to 4 times per screen, on 2 screens");
  assert.deepEqual(rep[0].causes, ["/list: 4 times, 120 ms in all", "/orders: 3 times, 120 ms in all"]);
  assert.equal(by("layout-shift").length, 0, "the slow Pay screen holds its shift as a cause");
  assert.match(screen[0].causes.join(" "), /moved by itself/);

  assert.deepEqual(r.counts, { critical: 1, high: 1, medium: 2, low: 0 });
  assert.equal(r.findings[0].level, "critical", "most severe first");
  const md = slaMarkdown(r);
  assert.match(md, /Local measurement/);
  assert.match(md, /## Critical \(1\)/);
  assert.match(md, /\| Checkout \(FLOW-checkout\) \(user\) \| 2026-12-20 \| 3 \| 4\.3 s \|/);
  assert.doesNotMatch(md, /\[\[/);

  // a person's level and status are kept; a decided finding the recordings no longer show stays, not seen
  const id = rep[0].id;
  const again = slaReport({ nodes, sessions: [{ name: "2026-12-20-checkout", session: checkout }, { name: "w2", session: walkNew }], decisions: { [id]: { level: "low", status: "accepted", note: "known", at: "x" }, [failed[0].id]: { status: "fixed", at: "x" } }, previous: r });
  const kept = again.findings.find((f) => f.id === id);
  assert.deepEqual([kept.level, kept.measured, kept.status, kept.note], ["low", "medium", "accepted", "known"]);
  assert.equal(again.counts.critical, 0, "a fixed finding is not counted");
  const gone = slaReport({ nodes, sessions: [], decisions: { [id]: { status: "accepted", at: "x" } }, previous: again });
  assert.deepEqual(gone.findings.map((f) => [f.id, f.seen]), [[id, false]]);
  assert.match(slaMarkdown(gone), /## Not in the latest recordings/);
});
