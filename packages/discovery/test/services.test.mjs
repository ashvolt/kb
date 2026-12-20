// discover -p services: the codebases a repo holds (any language, any layout), their roles, profiles,
// contents and connections, without a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile, getAutoBlock } from "@kbx/spec";
import { servicesPlugin, runDiscovery, findUnits } from "../dist/index.js";

async function repo(files) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-svc-"));
  for (const [f, src] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), typeof src === "string" ? src : JSON.stringify(src));
  }
  return root;
}
const pkg = (name, deps = {}, scripts = {}, extra = {}) => ({ name, dependencies: deps, scripts, ...extra });

const MONO = {
  "package.json": pkg("shop", {}, {}, { workspaces: ["apps/*", "services/*", "packages/*"] }),
  "apps/web/package.json": pkg("@shop/web", { react: "18", "@shop/shared": "*" }, { dev: "vite --port 5173" }, { devDependencies: { vite: "5", vitest: "1" } }),
  "apps/web/src/orders.tsx": `import { money } from "@shop/shared";\nexport default function Orders() {\n  const load = () => fetch("/api/orders");\n  return <div onClick={load}>{money(1)}</div>;\n}\n`,
  "apps/web/src/main.tsx": "export {};\n",
  "services/api/package.json": pkg("@shop/api", { express: "4", pg: "8", stripe: "14", "@shop/shared": "*" }, { start: "node src/server.js" }),
  "services/api/Dockerfile": "FROM node:20\nEXPOSE 4000\n",
  "services/api/src/server.js": "require('express')().listen(4000);\n",
  "services/api/src/orders.js": "module.exports = (req, res) => res.json([]);\n",
  "packages/shared/package.json": pkg("@shop/shared", {}),
  "packages/shared/index.ts": "export const money = (n) => `$${n}`;\n",
  "packages/shared/util.ts": "export {};\n",
  "worker/requirements.txt": "celery==5.3\nredis>=5\n",
  "worker/tasks.py": "from celery import Celery\n",
  "worker/jobs.py": "\n",
  "docker-compose.yml": "services:\n  api:\n    build: ./services/api\n    ports:\n      - \"4000:4000\"\n  db:\n    image: postgres:16\n",
  ".env.example": "DATABASE_URL=postgres://user:secret@localhost/db\nSTRIPE_KEY=sk_test_x\n",
};

test("findUnits: a polyglot monorepo; the workspace root is not a service", async () => {
  const root = await repo(MONO);
  try {
    const units = await findUnits(root);
    const by = Object.fromEntries(units.map((u) => [u.dir || ".", u]));
    assert.equal(by["."].workspaceRoot, true);
    assert.equal(by["apps/web"].role, "web");
    assert.equal(by["apps/web"].framework, "React");
    assert.deepEqual(by["apps/web"].ports, [5173]);
    assert.equal(by["services/api"].role, "api");
    assert.equal(by["services/api"].framework, "Express");
    assert.deepEqual(by["services/api"].ports, [4000]);
    assert.ok(by["services/api"].deploy.some((d) => /Docker Compose/.test(d)));
    assert.ok(by["services/api"].dataStores.includes("PostgreSQL"));
    assert.ok(by["services/api"].integrations.includes("Stripe"));
    assert.deepEqual(by["services/api"].envKeys, ["DATABASE_URL", "STRIPE_KEY"], "names only");
    assert.ok(!JSON.stringify(by["services/api"]).includes("secret"), "never a value");
    assert.equal(by["packages/shared"].role, "library");
    assert.equal(by.worker.role, "worker");
    assert.deepEqual(by.worker.language, ["Python"]);
    assert.ok(by["apps/web"].uses.has("packages/shared"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("services plugin: Service nodes, what each holds, and the web calling the API", async () => {
  const root = await repo(MONO);
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", [
      { id: "PRD-shop", type: "Product", title: "Shop" },
      { id: "MOD-orders", type: "Module", title: "Orders" },
      { id: "PAGE-orders", type: "Page", title: "Orders", attrs: { route: "/orders" }, edges: { part_of: ["MOD-orders"] }, evidence: { code: ["apps/web/src/orders.tsx"] } },
      { id: "API-orders", type: "Endpoint", title: "GET /api/orders", attrs: { method: "GET", path: "/api/orders" }, edges: { part_of: ["MOD-orders"] }, evidence: { code: ["services/api/src/orders.js#L1-L1"] } },
    ]);
    const [run] = await runDiscovery({ plugins: [servicesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.equal(run.result.stats.services, 4);
    const { nodes } = await store.loadAll();
    const by = new Map(nodes.map((n) => [n.fm.id, n]));
    const web = by.get("SVC-web");
    const api = by.get("SVC-api");
    assert.equal(web.fm.attrs.role, "web");
    assert.equal(api.fm.attrs.repoPath, "services/api");
    assert.equal(api.fm.attrs.runtime, "Node.js");
    assert.deepEqual(web.fm.attrs.callsServices, ["SVC-api"]);
    assert.deepEqual(web.fm.edges.depends_on, ["SVC-api", "SVC-shared"]);
    assert.deepEqual(api.fm.attrs.holds, { pages: 0, components: 0, endpoints: 1, entities: 0 });
    assert.match(getAutoBlock(api.body, "contents"), /Orders: 0 screens, 1 endpoints/);
    assert.match(getAutoBlock(api.body, "connections"), /Called by\*\*: SVC-web/);
    const diagram = getAutoBlock(by.get("PRD-shop").body, "services");
    assert.match(diagram, /flowchart LR[\s\S]*user --> web[\s\S]*web -->\|"1 API"\| api[\s\S]*web -.uses.-> shared[\s\S]*\("PostgreSQL"\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("services plugin: an action calls what its own lines reach through an imported helper, not all the screen calls", async () => {
  const root = await repo({
    ...MONO,
    "packages/shared/index.ts": "export { sendOrder } from './send';\nexport const money = (n) => `$${n}`;\n",
    "packages/shared/send.ts": "export const sendOrder = async (o) => fetch(`/api/orders/${o.id}/send`, { method: 'POST' });\n",
    "apps/web/src/orders.tsx": `import { sendOrder } from "@shop/shared";
export default function Orders({ o }) {
  const load = () => fetch("/api/orders");
  return <div onClick={load}>
    <Button onClick={() => sendOrder(o)}>Send</Button>
    <Button onClick={() => close()}>Cancel</Button>
  </div>;
}
`,
  });
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", [
      { id: "PAGE-orders", type: "Page", title: "Orders", attrs: { route: "/orders" }, evidence: { code: ["apps/web/src/orders.tsx"] } },
      { id: "ACT-send", type: "Interaction", title: "Orders: Send (click)", evidence: { code: ["apps/web/src/orders.tsx#L5-L5"] } },
      { id: "ACT-cancel", type: "Interaction", title: "Orders: Cancel (click)", evidence: { code: ["apps/web/src/orders.tsx#L6-L6"] } },
      { id: "API-orders", type: "Endpoint", title: "GET /api/orders", attrs: { method: "GET", path: "/api/orders" }, evidence: { code: ["services/api/src/orders.js#L1-L1"] } },
      { id: "API-send", type: "Endpoint", title: "POST /api/orders/:id/send", attrs: { method: "POST", path: "/api/orders/:param/send" }, evidence: { code: ["services/api/src/orders.js#L1-L1"] } },
    ]);
    await runDiscovery({ plugins: [servicesPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    const by = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    assert.deepEqual(by.get("ACT-send").fm.edges.calls, ["API-send"]);
    assert.equal(by.get("ACT-cancel").fm.edges.calls, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("findUnits: one package over client/ and server/ folders is split by folder", async () => {
  const root = await repo({
    "package.json": pkg("todo", { react: "18", express: "4", vite: "5" }, { dev: "vite", start: "node server/index.js" }),
    "client/src/App.jsx": "import React from 'react';\nexport default () => null;\n",
    "client/src/main.jsx": "import 'react';\n",
    "server/index.js": "const express = require('express');\n",
    "server/routes.js": "module.exports = {};\n",
  });
  try {
    const units = (await findUnits(root)).filter((u) => !u.workspaceRoot);
    assert.deepEqual(units.map((u) => [u.dir, u.role, u.framework]).sort(), [["client", "web", "React"], ["server", "api", "Express"]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("findUnits: roles across languages", async () => {
  const root = await repo({
    "go-api/go.mod": "module example.com/api\n\nrequire github.com/gin-gonic/gin v1.9.0\n",
    "go-api/main.go": "package main\n",
    "go-api/h.go": "package main\n",
    "billing/pom.xml": "<project><artifactId>billing</artifactId><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>",
    "Portal/Portal.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>',
    "shopfront/Gemfile": "gem 'rails', '7.1'\n",
    "mobile/pubspec.yaml": "name: shopapp\ndependencies:\n  flutter:\n    sdk: flutter\n",
    "search/pyproject.toml": '[project]\nname = "search"\ndependencies = ["fastapi>=0.110", "uvicorn"]\n',
    "engine/Cargo.toml": '[package]\nname = "engine"\n\n[dependencies]\naxum = "0.7"\n',
  });
  try {
    const roles = Object.fromEntries((await findUnits(root)).map((u) => [u.dir, `${u.role}:${u.framework ?? ""}:${u.language.join("")}`]));
    assert.deepEqual(roles, {
      "go-api": "api:Gin:Go",
      billing: "api:Spring Boot:Java",
      Portal: "api:ASP.NET Core:C#",
      shopfront: "fullstack:Ruby on Rails:Ruby",
      mobile: "mobile:Flutter:Dart",
      search: "api:FastAPI:Python",
      engine: "api:axum:Rust",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
