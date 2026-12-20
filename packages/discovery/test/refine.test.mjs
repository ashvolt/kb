// discover -p features, refine pass: each feature gets a kind from its code; navigation, display and technical
// ones are not features; a model proposes merges of pieces of one goal, judged by the code, the recorded
// sessions and a critic. New sessions recheck the cached merges without a model call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile, getAutoBlock } from "@kbx/spec";
import { featuresPlugin, runDiscovery, judgeMerge, parseMerges } from "../dist/index.js";

const FILES = {
  "pages/forgot-password.tsx": `export default function Forgot() {\n  const onSubmit = () => fetch("/api/auth/forgot-password", { method: "POST" });\n  return <form onSubmit={onSubmit}><input name="email" /></form>;\n}\n`,
  // the reset screen also offers "send the link again": it names the forgot-password API in its code
  // through a workspace package's barrel file, as monorepos do
  "packages/lib/package.json": JSON.stringify({ name: "@app/lib", main: "index.ts" }),
  "packages/lib/index.ts": `export * from "./api";\n`,
  "packages/lib/api/index.ts": `export { sendLink as resendLink } from "./send-link";\n`,
  "packages/lib/api/send-link.ts": `export const other = () => 1;\nexport const sendLink = (email) => fetch(\`/api/auth/forgot-password\`, { method: "POST", body: email });\n`,
  "pages/reset-password.tsx": `import { resendLink } from "@app/lib";\nexport default function Reset() {\n  const resend = () => resendLink(email);\n  const onSubmit = () => fetch("/api/auth/reset-password", { method: "POST" });\n  return <form onSubmit={onSubmit}><input name="password" /><button onClick={resend}>Resend</button></form>;\n}\n`,
  "pages/settings.tsx": `import Link from "next/link";\nexport default function Settings() {\n  return <ul><li><Link href="/settings/profile">Profile</Link></li><li><Link href="/settings/billing">Billing</Link></li></ul>;\n}\n`,
  "pages/api/health.ts": `export default (req, res) => res.json({ ok: true });\n`,
  "pages/api/auth/forgot.ts": `export default async (req, res) => res.end();\n`,
  "pages/api/auth/reset.ts": `export default async (req, res) => res.end();\n`,
};

const KB = [
  { id: "PRD-app", type: "Product", title: "App" },
  { id: "MOD-auth", type: "Module", title: "Auth" },
  { id: "MOD-settings", type: "Module", title: "Settings" },
  { id: "API-forgot", type: "Endpoint", title: "POST /api/auth/forgot-password", attrs: { method: "POST", path: "/api/auth/forgot-password" }, edges: { part_of: ["MOD-auth"] }, evidence: { code: ["pages/api/auth/forgot.ts#L1-L1"] } },
  { id: "API-reset", type: "Endpoint", title: "POST /api/auth/reset-password", attrs: { method: "POST", path: "/api/auth/reset-password" }, edges: { part_of: ["MOD-auth"] }, evidence: { code: ["pages/api/auth/reset.ts#L1-L1"] } },
  { id: "API-health", type: "Endpoint", title: "GET /api/health", attrs: { method: "GET", path: "/api/health" }, edges: { part_of: ["MOD-settings"] }, evidence: { code: ["pages/api/health.ts#L1-L1"] } },
  { id: "PAGE-forgot", type: "Page", title: "Forgot password", attrs: { route: "/forgot-password" }, edges: { part_of: ["MOD-auth"], calls: ["API-forgot"] }, evidence: { code: ["pages/forgot-password.tsx"] } },
  { id: "PAGE-reset", type: "Page", title: "Reset password", attrs: { route: "/reset-password/:token" }, edges: { part_of: ["MOD-auth"], calls: ["API-reset"] }, evidence: { code: ["pages/reset-password.tsx"] } },
  { id: "PAGE-settings", type: "Page", title: "Settings", attrs: { route: "/settings" }, edges: { part_of: ["MOD-settings"] }, evidence: { code: ["pages/settings.tsx"] } },
];

const FEATURES = {
  Auth: [
    { title: "Request password reset", description: "Ask for a reset link by email.", members: ["PAGE-forgot", "API-forgot"], evidence: ["/api/auth/forgot-password"] },
    { title: "Reset password", description: "Choose a new password from the link.", members: ["PAGE-reset", "API-reset"], evidence: ["/api/auth/reset-password"] },
  ],
  Settings: [
    { title: "Navigate to settings", description: "Open the settings pages.", members: ["PAGE-settings"], evidence: ["/settings"] },
    { title: "Check service health", description: "Report that the service is up.", members: ["API-health"], evidence: ["/api/health"] },
  ],
};
const MERGE = { merges: [{ title: "Reset a forgotten password", description: "Ask for a link, then choose a new password.", features: ["FEAT-request-password-reset", "FEAT-reset-password"] }] };

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-refine-"));
  for (const [f, src] of Object.entries(FILES)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), src);
  }
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", KB);
  return { root, store };
}

function fake(answer) {
  const prompts = [];
  return {
    prompts,
    llm: {
      name: "fake",
      isLocal: true,
      ping: async () => true,
      complete: async ({ system, prompt }) => {
        prompts.push({ system, prompt });
        return "```json\n" + JSON.stringify(answer(system, prompt)) + "\n```";
      },
    },
  };
}
const genAnswer = (system, prompt) => {
  if (/You tidy/.test(system)) return MERGE;
  const mod = prompt.match(/^Module: (\w+)/)?.[1];
  return { features: prompt.includes("not in any feature yet") ? [] : (FEATURES[mod] ?? []) };
};
const router = (gen, crit) => ({ for: (task) => (task === "generate" ? gen : task === "critique" ? crit : undefined) });
const flow = (id, pages) => ({ id, type: "UserFlow", title: id, attrs: { source: "recording", mode: "manual" }, edges: { navigates_to: pages } });

test("parseMerges tolerates prose and drops empty merges", () => {
  assert.deepEqual(parseMerges('ok {"merges":[{"title":" A ","features":["F1","F2"]},{"title":"B","features":[]}]}'), [{ title: "A", description: "", features: ["F1", "F2"] }]);
});

test("refine: kinds from the code, pieces of one goal merged, navigation and technical parts are not features", async () => {
  const { root, store } = await setup();
  try {
    const gen = fake(genAnswer);
    const critic = fake(() => ({ verdict: "accept", why: "one task" }));
    const [run] = await runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router(gen.llm, critic.llm) });
    const tidy = gen.prompts.find((p) => /You tidy/.test(p.system));
    assert.ok(tidy, "asked for merges");
    assert.match(tidy.prompt, /\[FEAT-navigate-to-settings\] "Navigate to settings" \(NOT A FEATURE: navigation/);
    assert.match(tidy.prompt, /\[FEAT-reset-password\] "Reset password" \(access;.*APIs POST \/api\/auth\/reset-password, POST \/api\/auth\/forgot-password|APIs POST \/api\/auth\/forgot-password, POST \/api\/auth\/reset-password/);
    assert.doesNotMatch(tidy.prompt, /session/i, "sessions stay out of the prompt");
    assert.match(critic.prompts[0].prompt, /Shared in the code: same API \/api\/auth\/forgot-password/);

    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    const merged = by.get("FEAT-reset-a-forgotten-password");
    assert.equal(merged.fm.status, "proposed");
    assert.equal(merged.fm.attrs.kind, "access");
    assert.deepEqual(merged.fm.edges.part_of, ["MOD-auth"]);
    assert.match(getAutoBlock(merged.body, "merged"), /"Request password reset", "Reset password"[\s\S]*\*\*Code\*\*: same API[\s\S]*\*\*Recorded sessions\*\*: none use these parts yet[\s\S]*\*\*Critic model\*\*: accepted \(one task\)/);
    for (const m of ["PAGE-forgot", "PAGE-reset", "API-forgot", "API-reset"]) assert.deepEqual(by.get(m).fm.edges.implements, ["FEAT-reset-a-forgotten-password"], m);
    for (const gone of ["FEAT-request-password-reset", "FEAT-reset-password", "FEAT-navigate-to-settings", "FEAT-check-service-health"]) assert.equal(by.get(gone), undefined, gone);
    assert.equal(by.get("PAGE-settings").fm.edges.implements, undefined);
    assert.match(getAutoBlock(by.get("MOD-settings").body, "feature-proposals"), /Not features[\s\S]*Check service health: technical[\s\S]*Navigate to settings: navigation only/);
    assert.equal(run.result.stats.merged, 1);
    assert.equal(run.result.stats["not-features"], 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refine: recorded sessions that never use the pieces together undo a proposed merge, with no new model call", async () => {
  const { root, store } = await setup();
  try {
    const workDir = path.join(root, ".kbx");
    await runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir, llm: router(fake(genAnswer).llm, fake(() => ({ verdict: "accept" })).llm) });
    // two sessions: one only asked for a link, the other only reset a password
    await reconcile(store, "discovery.journeys", [flow("FLOW-a", ["PAGE-forgot"]), flow("FLOW-b", ["PAGE-reset"])]);
    const gen = fake(genAnswer);
    const critic = fake(() => ({ verdict: "accept" }));
    await runDiscovery({ plugins: [featuresPlugin], repo: root, kb: store, workDir, llm: router(gen.llm, critic.llm) });
    assert.equal(gen.prompts.length, 0, "answers came from the cache");
    assert.equal(critic.prompts.length, 0, "a rejected merge is not shown to the critic");
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    assert.equal(by.get("FEAT-reset-a-forgotten-password").fm.status, "stale");
    assert.equal(by.get("FEAT-request-password-reset").fm.status, "proposed");
    assert.match(getAutoBlock(by.get("MOD-auth").body, "feature-proposals"), /merge "Reset a forgotten password": used in 2 recorded session\(s\), but never in the same one/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("judgeMerge: a person's action and a system's are never one feature", () => {
  const shape = (id, kind, endpoints) => ({ id, title: id, summary: "", members: new Set([id]), pages: new Set(), endpoints: new Set(endpoints), writes: new Set(), reads: new Set(), journeys: new Set(), signals: {}, kind, because: "", navTitle: false });
  const shapes = new Map([
    ["FEAT-a", shape("FEAT-a", "change", ["API-x"])],
    ["FEAT-b", shape("FEAT-b", "system", ["API-x"])],
  ]);
  const v = judgeMerge({ title: "Do x", description: "", features: ["FEAT-a", "FEAT-b"] }, shapes, new Map(), () => false, new Map());
  assert.match(v.why, /system action with a person's/);
});

test("strongTie: a part only two features use ties them; a widget many features use does not", async () => {
  const { strongTie } = await import("../dist/index.js");
  const shape = (id, title, members) => ({ id, title, summary: "", members: new Set(members), pages: new Set(), endpoints: new Set(), writes: new Set(), reads: new Set(["ENT-doc"]), journeys: new Set(), signals: {}, kind: "change", because: "", navTitle: false });
  const byId = new Map(["CMP-viewer", "CMP-fields"].map((id) => [id, { fm: { id, type: "Component", title: id, attrs: {}, edges: {} } }]));
  const shapes = new Map([
    ["F1", shape("F1", "Place fields", ["CMP-viewer", "CMP-fields"])],
    ["F2", shape("F2", "Delete a field", ["CMP-viewer", "CMP-fields"])],
    ["F3", shape("F3", "Sign a document", ["CMP-viewer"])],
    ["F4", shape("F4", "Send a document", ["CMP-viewer"])],
  ]);
  assert.match(strongTie(shapes.get("F1"), shapes.get("F2"), shapes, new Map(), () => false, byId), /same part CMP-fields/);
  assert.equal(strongTie(shapes.get("F1"), shapes.get("F3"), shapes, new Map(), () => false, byId), undefined);
});

test("pairsWithin: a rejected big merge still points at a nearly-same-title pair tied by a write API", async () => {
  const { pairsWithin } = await import("../dist/index.js");
  const shape = (id, title, endpoints) => ({ id, title, summary: "", members: new Set([`CMP-${id}`]), pages: new Set(), endpoints: new Set(endpoints), writes: new Set(), reads: new Set(), journeys: new Set(), signals: {}, kind: "workflow", because: "", navTitle: false });
  const ep = (id, method, route) => [id, { fm: { id, type: "Endpoint", title: id, attrs: { method, path: route }, edges: {} } }];
  const byId = new Map([ep("API-sign", "POST", "/api/documents/:param/sign"), ep("API-send", "POST", "/api/documents/:param/send")]);
  const shapes = new Map([
    ["FEAT-sign-a-document", shape("FEAT-sign-a-document", "Sign a document", ["API-sign"])],
    ["FEAT-sign-documents", shape("FEAT-sign-documents", "Sign documents", ["API-sign"])],
    ["FEAT-send-a-document", shape("FEAT-send-a-document", "Send a document", ["API-sign", "API-send"])],
  ]);
  assert.deepEqual(pairsWithin([...shapes.keys()], shapes, new Map(), () => false, byId), [["FEAT-sign-a-document", "FEAT-sign-documents"]], "send shares the API but not the title");
  // the partner need not be in the rejected merge
  assert.deepEqual(pairsWithin(["FEAT-send-a-document", "FEAT-sign-documents"], shapes, new Map(), () => false, byId), [["FEAT-sign-a-document", "FEAT-sign-documents"]]);
});

test("callsIn: the API a piece of code calls, with its method, also when the path is built in pieces", async () => {
  const { callsIn } = await import("../dist/features/refine.js");
  const ep = (id, method, p) => ({ fm: { id, type: "Endpoint", title: `${method} ${p}`, status: "draft", attrs: { method, path: p }, tags: [], edges: {}, evidence: { code: [] } }, body: "" });
  const eps = [
    ep("LIST", "GET", "/api/documents"),
    ep("CREATE", "POST", "/api/documents"),
    ep("FIELDS", "POST", "/api/documents/:id/fields"),
    ep("DEL", "DELETE", "/api/documents/:id/fields/:fid"),
    ep("RESET", "POST", "/api/auth/reset-password"),
    ep("AUTH", "ANY", "/api/auth/:param"),
  ];
  const code = [
    'fetch("/api/documents/" + doc.id + "/fields?token=" + token, { method: "POST" })',
    'fetch("/api/documents/" + 0 + "/fields/" + field.id, {\n  method: "DELETE",\n})',
    'await axios.post("/api/auth/reset-password", body)',
  ].join("\n");
  assert.deepEqual([...callsIn(code, eps)].sort(), ["DEL", "FIELDS", "RESET"]);
  assert.deepEqual([...callsIn('const r = await fetch("/api/documents")', eps)], ["LIST"]);
});

test("shapeOf: a title that only leads somewhere, code that redirects and no API part is navigation, even when the page reads", async () => {
  const { shapeOf, SourceCache } = await import("../dist/index.js");
  const root = await mkdtemp(path.join(tmpdir(), "kbx-nav-"));
  try {
    await mkdir(path.join(root, "pages"), { recursive: true });
    await writeFile(path.join(root, "pages/index.tsx"), "export async function getServerSideProps(ctx) {\n  const session = await getSession(ctx);\n  return { redirect: { destination: session ? '/dashboard' : '/login' } };\n}\n");
    const page = { fm: { id: "PAGE-home", type: "Page", title: "Redirect Page", status: "draft", attrs: { route: "/" }, edges: {}, evidence: { code: ["pages/index.tsx#L1-L4"], runtime: [], sources: [] } }, body: "" };
    const nodes = [page];
    const byId = new Map(nodes.map((n) => [n.fm.id, n]));
    const src = new SourceCache(root);
    const nav = await shapeOf({ id: "FEAT-redirect", title: "Redirect users based on session", description: "", members: ["PAGE-home"] }, nodes, byId, src, []);
    assert.equal(nav.kind, "navigation");
    const named = await shapeOf({ id: "FEAT-home", title: "See the dashboard", description: "", members: ["PAGE-home"] }, nodes, byId, src, []);
    assert.notEqual(named.kind, "navigation", "the rule needs the title to say it only leads somewhere");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
