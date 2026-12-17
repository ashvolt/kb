// discover -p modules: areas cut by URL are grouped into modules. The repo's declared modules first; otherwise
// the code groups areas by weighted ties, a model names each group, a critic judges it; technical areas go to
// Platform; areas in an approved module are seeds that new areas join.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile, getAutoBlock } from "@kbx/spec";
import { modulesPlugin, runDiscovery, clusterAreas, topModuleOf } from "../dist/index.js";

const FILES = {
  "packages/lib/package.json": JSON.stringify({ name: "@app/lib", main: "index.ts" }),
  "packages/lib/index.ts": `export { signup } from "./signup";\n`,
  "packages/lib/signup.ts": `export const signup = (data) => fetch("/api/auth/signup", { method: "POST", body: JSON.stringify(data) });\n`,
  // the page only wraps a component; the component calls the helper
  "pages/signup.tsx": `import SignupForm from "../components/signup-form";\nexport default function Page() {\n  return <SignupForm />;\n}\n`,
  "components/signup-form.tsx": `import { signup } from "@app/lib";\nexport default function SignupForm() {\n  return <form onSubmit={() => signup({})}></form>;\n}\n`,
  "pages/forgot.tsx": `export default function Forgot() {\n  return <form onSubmit={() => fetch("/api/auth/forgot", { method: "POST" })}></form>;\n}\n`,
  "pages/dashboard.tsx": `export default function Dashboard() {\n  const load = () => fetch("/api/documents");\n  return <div onClick={load} />;\n}\n`,
  "pages/logout.tsx": `export default function Logout() {\n  return <form onSubmit={() => fetch("/api/auth/forgot", { method: "POST" })}></form>;\n}\n`,
  "pages/api/x.ts": `export default () => 1;\n`,
};

const S = "discovery.static";
const KB = [
  { id: "PRD-app", type: "Product", title: "App" },
  ...["auth", "signup", "sessions", "documents", "dashboard", "errors", "health"].map((r) => ({ id: `MOD-${r}`, type: "Module", title: r[0].toUpperCase() + r.slice(1), attrs: { resource: r }, edges: { part_of: ["PRD-app"] } })),
  { id: "API-signup", type: "Endpoint", title: "POST /api/auth/signup", attrs: { method: "POST", path: "/api/auth/signup" }, edges: { part_of: ["MOD-auth"] }, evidence: { code: ["pages/api/x.ts"] } },
  { id: "API-forgot", type: "Endpoint", title: "POST /api/auth/forgot", attrs: { method: "POST", path: "/api/auth/forgot" }, edges: { part_of: ["MOD-auth"] }, evidence: { code: ["pages/api/x.ts"] } },
  { id: "PAGE-forgot", type: "Page", title: "Forgot", attrs: { route: "/forgot" }, edges: { part_of: ["MOD-auth"] }, evidence: { code: ["pages/forgot.tsx"] } },
  { id: "PAGE-signup", type: "Page", title: "Signup", attrs: { route: "/signup" }, edges: { part_of: ["MOD-signup"] }, evidence: { code: ["pages/signup.tsx"] } },
  { id: "ENT-session", type: "Entity", title: "Session", edges: { part_of: ["MOD-sessions"] } },
  { id: "ENT-document", type: "Entity", title: "Document", edges: { part_of: ["MOD-documents"] } },
  { id: "API-docs", type: "Endpoint", title: "GET /api/documents", attrs: { method: "GET", path: "/api/documents" }, edges: { part_of: ["MOD-documents"], reads: ["ENT-document"] }, evidence: { code: ["pages/api/x.ts"] } },
  { id: "PAGE-dashboard", type: "Page", title: "Dashboard", attrs: { route: "/dashboard" }, edges: { part_of: ["MOD-dashboard"] }, evidence: { code: ["pages/dashboard.tsx"] } },
  { id: "PAGE-404", type: "Page", title: "Not found", attrs: { route: "/404" }, edges: { part_of: ["MOD-errors"] }, evidence: { code: ["pages/api/x.ts"] } },
  { id: "API-health", type: "Endpoint", title: "GET /api/health", attrs: { method: "GET", path: "/api/health" }, edges: { part_of: ["MOD-health"] }, evidence: { code: ["pages/api/x.ts"] } },
];

async function setup(files = FILES, kb = KB) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-mod-"));
  for (const [f, src] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), src);
  }
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, S, kb);
  return { root, store };
}

function fake(answer) {
  const prompts = [];
  return {
    prompts,
    llm: { name: "fake", isLocal: true, ping: async () => true, complete: async ({ system, prompt }) => (prompts.push({ system, prompt }), "```json\n" + JSON.stringify(answer(system, prompt)) + "\n```") },
  };
}
const router = (gen, crit) => ({ for: (t) => (t === "generate" ? gen : t === "critique" ? crit : undefined) });
// a small model names areas instead of groups; the group's own name is preferred
const NAMES = () => ({
  modules: [
    { group: "G1", title: "Auth", description: "x" },
    { group: "G1", title: "Authentication", description: "Sign up, sign in and reset passwords." },
    { group: "G2", title: "Documents", description: "Upload and browse documents." },
  ],
});

test("clusterAreas: average linkage does not chain groups through one link; data-only areas join their best group", () => {
  const W = { "a|b": 5, "c|d": 5, "b|c": 2.1, "a|e": 1.5, "b|e": 1 };
  const weigh = (x, y) => ({ w: W[[x, y].sort().join("|")] ?? 0, why: [] });
  assert.deepEqual(clusterAreas(["a", "b", "c", "d", "e"], weigh), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(clusterAreas(["a", "b", "c", "d", "e"], weigh, undefined, (x) => x === "e"), [["a", "b", "e"], ["c", "d"]]);
});

test("modules: the code groups areas, a model names the groups, technical areas go to Platform", async () => {
  const { root, store } = await setup();
  try {
    const gen = fake(NAMES);
    const critic = fake(() => ({ verdict: "accept", why: "one part of the product" }));
    const [run] = await runDiscovery({ plugins: [modulesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), llm: router(gen.llm, critic.llm) });
    assert.equal(gen.prompts.length, 1, "one naming call");
    assert.match(gen.prompts[0].prompt, /Group G1, areas: Auth, Sessions, Signup[\s\S]*shared in the code: .*calls \/api\/auth\/signup/);
    assert.equal(critic.prompts.length, 2);
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    const auth = by.get("MOD-authentication");
    assert.equal(auth.fm.status, "proposed");
    assert.equal(auth.fm.origin, "discovery.modules");
    assert.deepEqual(auth.fm.edges.part_of, ["PRD-app"]);
    for (const a of ["MOD-auth", "MOD-signup", "MOD-sessions"]) assert.ok(by.get(a).fm.edges.part_of.includes("MOD-authentication"), a);
    // named like one of its areas: that area is the module
    assert.ok(by.get("MOD-dashboard").fm.edges.part_of.includes("MOD-documents"));
    assert.equal(by.get("MOD-documents").fm.origin, "discovery.static");
    assert.match(getAutoBlock(by.get("MOD-documents").body, "grouping"), /Documents \(this page\)[\s\S]*calls \/api\/documents/);
    const platform = by.get("MOD-platform");
    assert.ok(platform.fm.tags.includes("technical"));
    for (const a of ["MOD-errors", "MOD-health"]) assert.ok(by.get(a).fm.edges.part_of.includes("MOD-platform"), a);
    assert.match(getAutoBlock(by.get("PRD-app").body, "module-proposals"), /Authentication[\s\S]*Auth, Sessions, Signup[\s\S]*Platform.*\(technical\)/);
    assert.equal(topModuleOf(by.get("PAGE-signup"), by), "MOD-authentication");
    assert.equal(run.result.stats.modules, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("modules: an approved module keeps its areas, and a new area tied to them joins it without a model call", async () => {
  const { root, store } = await setup();
  try {
    const workDir = path.join(root, ".kbx");
    await runDiscovery({ plugins: [modulesPlugin], repo: root, kb: store, workDir, llm: router(fake(NAMES).llm, fake(() => ({ verdict: "accept" })).llm) });
    const n = (await store.loadAll()).nodes.find((x) => x.fm.id === "MOD-authentication");
    await store.write({ ...n, fm: { ...n.fm, status: "approved", title: "Sign-in" } });
    // a new area whose page calls the auth API
    await reconcile(store, S, [...KB, { id: "MOD-logout", type: "Module", title: "Logout", attrs: { resource: "logout" }, edges: { part_of: ["PRD-app"] } }, { id: "PAGE-logout", type: "Page", title: "Logout", attrs: { route: "/logout" }, edges: { part_of: ["MOD-logout"] }, evidence: { code: ["pages/logout.tsx"] } }]);
    const gen = fake(NAMES);
    await runDiscovery({ plugins: [modulesPlugin], repo: root, kb: store, workDir, llm: router(gen.llm, fake(() => ({ verdict: "accept" })).llm) });
    assert.ok(gen.prompts.every((p) => !/Logout/.test(p.prompt)), "joining an approved module needs no name");
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((x) => [x.fm.id, x]));
    assert.equal(by.get("MOD-authentication").fm.status, "approved");
    assert.equal(by.get("MOD-authentication").fm.title, "Sign-in");
    for (const a of ["MOD-auth", "MOD-signup", "MOD-sessions", "MOD-logout"]) assert.ok(by.get(a).fm.edges.part_of.includes("MOD-authentication"), a);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("modules: modules the code declares are used as they are, with no model", async () => {
  const files = {
    "src/modules/billing/billing.controller.ts": "export class A {}\n",
    "src/modules/billing/billing.service.ts": "export class B {}\n",
    "src/modules/orders/orders.controller.ts": "export class C {}\n",
    "src/modules/orders/orders.service.ts": "export class D {}\n",
  };
  const kb = [
    { id: "PRD-app", type: "Product", title: "App" },
    ...["invoices", "payments", "orders", "carts"].map((r) => ({ id: `MOD-${r}`, type: "Module", title: r, attrs: { resource: r }, edges: { part_of: ["PRD-app"] } })),
    { id: "API-inv", type: "Endpoint", title: "GET /invoices", attrs: { method: "GET", path: "/invoices" }, edges: { part_of: ["MOD-invoices"] }, evidence: { code: ["src/modules/billing/billing.controller.ts#L1-L1"] } },
    { id: "API-pay", type: "Endpoint", title: "POST /payments", attrs: { method: "POST", path: "/payments" }, edges: { part_of: ["MOD-payments"] }, evidence: { code: ["src/modules/billing/billing.controller.ts#L1-L1"] } },
    { id: "API-ord", type: "Endpoint", title: "POST /orders", attrs: { method: "POST", path: "/orders" }, edges: { part_of: ["MOD-orders"] }, evidence: { code: ["src/modules/orders/orders.controller.ts#L1-L1"] } },
    { id: "API-cart", type: "Endpoint", title: "POST /carts", attrs: { method: "POST", path: "/carts" }, edges: { part_of: ["MOD-carts"] }, evidence: { code: ["src/modules/orders/orders.service.ts#L1-L1"] } },
  ];
  const { root, store } = await setup(files, kb);
  try {
    const [run] = await runDiscovery({ plugins: [modulesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.equal(run.result.stats.declared, 1);
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((x) => [x.fm.id, x]));
    assert.equal(by.get("MOD-billing").fm.attrs.declared, "src/modules/billing");
    assert.equal(by.get("MOD-billing").fm.confidence, 0.8);
    for (const a of ["MOD-invoices", "MOD-payments"]) assert.ok(by.get(a).fm.edges.part_of.includes("MOD-billing"), a);
    // "Orders" is an area's own name: that area is the module
    assert.ok(by.get("MOD-carts").fm.edges.part_of.includes("MOD-orders"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
