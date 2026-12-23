// Static scanner: route composition across files. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deriveDrafts, scanRepo } from "../dist/index.js";

async function repo(files) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-static-"));
  for (const [f, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), text);
  }
  return root;
}

const endpoints = (r) =>
  r.facts
    .filter((f) => f.kind === "endpoint")
    .map((f) => `${f.method} ${f.path}`)
    .sort();

test("fastapi: include_router prefixes compose across modules (aliases, nesting, relative imports)", async () => {
  const root = await repo({
    "app/main.py": `from fastapi import FastAPI
from app.core.config import settings
from app.api.routes.api import router as api_router

app = FastAPI()
app.include_router(api_router, prefix=settings.api_prefix)
`,
    "app/api/routes/api.py": `from fastapi import APIRouter
from app.api.routes import users, tags
from app.api.routes.articles import api as articles

router = APIRouter()
router.include_router(users.router, tags=["users"], prefix="/users")
router.include_router(
    tags.router,
    prefix="/tags",
)
router.include_router(articles.router)
`,
    "app/api/routes/users.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/{username}")
async def get_user(username: str): ...

@router.post("", name="users:create")
async def create_user(): ...
`,
    "app/api/routes/tags.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("")
async def list_tags(): ...
`,
    "app/api/routes/articles/api.py": `from fastapi import APIRouter
from . import articles_resource
from .comments import router as comments_router

router = APIRouter()
router.include_router(articles_resource.router, prefix="/articles")
router.include_router(comments_router, prefix="/articles/{slug}/comments")
`,
    "app/api/routes/articles/articles_resource.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/{slug}")
async def get_article(slug: str): ...
`,
    "app/api/routes/articles/comments.py": `from fastapi import APIRouter
router = APIRouter()

@router.delete("/{comment_id}")
async def delete_comment(slug: str, comment_id: int): ...
`,
    "tests/test_errors.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/wrong_path/{param}")
async def fake(): ...
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.py"], exclude: ["**/tests/**"] });
    assert.deepEqual(endpoints(r), [
      "DELETE /articles/{slug}/comments/{comment_id}",
      "GET /articles/{slug}",
      "GET /tags",
      "GET /users/{username}",
      "POST /users",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("fastapi / flask in one file: local router prefix and blueprint url_prefix", async () => {
  const root = await repo({
    "billing.py": `from fastapi import APIRouter, FastAPI
app = FastAPI()
router = APIRouter(prefix="/billing")

@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: int): ...

app.include_router(router, prefix="/api")
`,
    "shop/__init__.py": `from flask import Flask
from .views import bp

app = Flask(__name__)
app.register_blueprint(bp, url_prefix="/shop")
`,
    "shop/views.py": `from flask import Blueprint
bp = Blueprint("shop", __name__)

@bp.route("/cart", methods=["GET", "POST"])
def cart(): ...
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.py"], exclude: [] });
    assert.deepEqual(endpoints(r), ["GET /api/billing/invoices/{invoice_id}", "GET /shop/cart", "POST /shop/cart"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("express: routers mounted across files; react routes, components and API calls; entities", async () => {
  const root = await repo({
    "server/app.ts": `import express from "express";
import orders from "./routes/orders";
const app = express();
app.use("/api/orders", orders);
app.get("/health", (req, res) => res.send("ok"));
`,
    "server/routes/orders.ts": `import { Router } from "express";
const router = Router();
router.get("/", (req, res) => res.json([]));
router.post("/:id/cancel", (req, res) => res.json({}));
export default router;
`,
    "server/models/order.ts": `import mongoose, { Schema } from "mongoose";
const OrderSchema = new Schema({ email: String, total: Number });
export const Order = mongoose.model("Order", OrderSchema);
`,
    "web/App.tsx": `import { Routes, Route } from "react-router-dom";
import OrdersPage from "./OrdersPage";
export default function App() {
  return <Routes><Route path="/orders" element={<OrdersPage />} /></Routes>;
}
`,
    "web/OrdersPage.tsx": `export default function OrdersPage() {
  const load = () => fetch("/api/orders").then((r) => r.json());
  return <button onClick={load}>Load</button>;
}
`,
    "prisma/schema.prisma": `model Invoice {
  id     Int    @id
  amount Float
}
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.{ts,tsx}"], exclude: [] });
    assert.deepEqual(endpoints(r), ["GET /api/orders", "GET /health", "POST /api/orders/:id/cancel"]);
    const kinds = (k) => r.facts.filter((f) => f.kind === k);
    assert.deepEqual(kinds("ui-route").map((f) => `${f.path} ${f.component}`), ["/orders OrdersPage"]);
    assert.ok(kinds("component").some((f) => f.name === "OrdersPage" && f.isPage));
    assert.deepEqual(kinds("api-call").map((f) => `${f.method} ${f.path}`), ["GET /api/orders"]);
    assert.deepEqual(kinds("entity").map((f) => `${f.name}: ${f.fields.map((x) => x.name).join(",")}`).sort(), ["Invoice: id,amount", "Order: email,total"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("spring: class-level @RequestMapping prefixes method mappings; JPA entities", async () => {
  const root = await repo({
    "src/main/java/shop/OrderController.java": `package shop;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/orders")
public class OrderController {
  @GetMapping
  public List<Order> all() { return null; }
  @GetMapping("/{id}")
  public Order one(@PathVariable Long id) { return null; }
  @PostMapping(path = "/{id}/cancel")
  public Order cancel(@PathVariable Long id) { return null; }
}
`,
    "src/main/java/shop/Order.java": `package shop;
import jakarta.persistence.*;
@Entity
public class Order {
  @Id private Long id;
  private String status;
}
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.java"], exclude: [] });
    assert.deepEqual(endpoints(r), ["GET /api/orders", "GET /api/orders/{id}", "POST /api/orders/{id}/cancel"]);
    assert.deepEqual(r.facts.filter((f) => f.kind === "entity").map((f) => f.name), ["Order"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("static plugin: test files and folders are not scanned by default", async () => {
  const { KbStore } = await import("@kbx/spec");
  const { staticPlugin, runDiscovery } = await import("../dist/index.js");
  const route = (p) => `import { Router } from "express";\nconst router = Router();\nrouter.get("${p}", (req, res) => res.end());\nexport default router;\n`;
  const root = await repo({
    "src/app.ts": route("/real"),
    "src/app.test.ts": route("/from-test"),
    "src/__tests__/fake.ts": route("/from-tests-folder"),
    "test/helpers.ts": route("/from-test-folder"),
    "tests/test_api.py": `from fastapi import APIRouter\nrouter = APIRouter()\n\n@router.get("/from-pytest")\ndef f(): ...\n`,
  });
  try {
    const store = new KbStore(path.join(root, "kb"));
    await runDiscovery({ plugins: [staticPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    const titles = (await store.loadAll()).nodes.filter((n) => n.fm.type === "Endpoint").map((n) => n.fm.title);
    assert.deepEqual(titles, ["GET /real"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("next.js pages router: API methods from the handler, no _app/_document pages, same-named pages titled by route", async () => {
  const root = await repo({
    "package.json": `{ "dependencies": { "next": "13.2.4" } }`,
    "pages/api/documents/index.ts": `import { defaultHandler, defaultResponder } from "../../lib/server";
async function getHandler(req, res) { res.json([]); }
async function postHandler(req, res) { res.json({}); }
export default defaultHandler({
  GET: Promise.resolve({ default: defaultResponder(getHandler) }),
  POST: Promise.resolve({ default: defaultResponder(postHandler) }),
});
`,
    "pages/api/signup.ts": `export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  res.json({});
}
`,
    "pages/api/items/[id].ts": `export default async function handler(req, res) {
  switch (req.method) {
    case "GET": return res.json({});
    case "DELETE": return res.status(204).end();
  }
}
`,
    "pages/api/health.ts": `export default function handler(req, res) { res.send("ok"); }
`,
    "pages/_app.tsx": `export default function App({ Component, pageProps }) { return <Component {...pageProps} />; }
`,
    "pages/_document.tsx": `export default function Document() { return <html />; }
`,
    "pages/settings/index.tsx": `export default function SettingsPage() { return <div />; }
`,
    "pages/settings/account.tsx": `export default function SettingsPage() { return <div />; }
`,
    "pages/settings/billing.tsx": `export default function settings() { return <div />; }
`,
    "pages/login.tsx": `export default function LoginPage() { return <div />; }
`,
    "pages/404.tsx": `export default function Custom404() { return <div />; }
`,
    "pages/500.tsx": `export default function Custom500() { return <div />; }
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.{ts,tsx,json}"], exclude: [] });
    assert.deepEqual(endpoints(r), ["ANY /api/health", "DELETE /api/items/[id]", "GET /api/documents", "GET /api/items/[id]", "POST /api/documents", "POST /api/signup"]);
    const drafts = deriveDrafts(r);
    const pages = [...drafts.values()].filter((d) => d.type === "Page").map((d) => `${d.attrs.route} ${d.title}`).sort();
    assert.deepEqual(pages, ["/404 Custom404", "/500 Custom500", "/login Login Page", "/settings Settings", "/settings/account Settings › Account", "/settings/billing Settings › Billing"]);
    assert.deepEqual(drafts.get("PAGE-404").edges.part_of, ["MOD-errors"], "error pages share one module");
    assert.deepEqual(drafts.get("PAGE-500").edges.part_of, ["MOD-errors"]);
    assert.ok(!drafts.has("MOD-404") && !drafts.has("MOD-500"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react and mongoose: status values, a row link with an id in its route, a select with no label", async () => {
  const root = await repo({
    "package.json": `{"dependencies":{"react":"18","react-router-dom":"6","mongoose":"8"}}`,
    "server/models/order.ts": `import mongoose, { Schema } from "mongoose";
const OrderSchema = new Schema({
  status: { type: String, enum: ["pending", "paid", "shipped", "cancelled"] },
  kind: { type: String, enum: { values: ["retail", "trade"], message: "bad" } },
  total: Number,
});
export const Order = mongoose.model("Order", OrderSchema);
`,
    "web/OrderTable.tsx": `import { Link } from "react-router-dom";
export default function OrderTable({ orders }: { orders: any[] }) {
  return <table><tbody>{orders.map((o) => <tr key={o.id}><td><Link to={\`/orders/\${o.id}\`}>{o.id}</Link></td></tr>)}</tbody></table>;
}
`,
    "web/OrdersPage.tsx": `import { useState } from "react";
export default function OrdersPage() {
  const [status, setStatus] = useState("");
  return <div><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option value="pending">Pending</option></select></div>;
}
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.ts", "**/*.tsx"], exclude: [] });
    const order = r.facts.find((f) => f.kind === "entity" && f.name === "Order");
    assert.deepEqual(order.fields.find((f) => f.name === "status").values, ["pending", "paid", "shipped", "cancelled"]);
    assert.deepEqual(order.fields.find((f) => f.name === "kind").values, ["retail", "trade"]);
    assert.equal(order.fields.find((f) => f.name === "total").values, undefined);
    const acts = r.facts.filter((f) => f.kind === "interaction");
    const row = acts.find((a) => a.component === "OrderTable");
    assert.equal(row.element.label, "link to /orders/:id", "the row's text is data: the label says where it leads");
    assert.deepEqual(row.reactions, [{ kind: "navigate", text: "/orders/:id", branch: "success" }]);
    assert.ok(acts.some((a) => a.component === "OrdersPage" && a.element.tag === "select" && a.element.label === "Choice: All, Pending"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react: what a component is built as (library components, tags, headings, roles); conditions and row actions", async () => {
  const root = await repo({
    "package.json": `{"dependencies":{"react":"18","@mui/material":"5"}}`,
    "web/Dashboard.tsx": `import { Tabs, Tab, Card } from "@mui/material";
export default function Dashboard({ user, docs }) {
  return <main>
    <h1>Dashboard</h1>
    <Card title="Documents waiting">
      <Tabs><Tab label="Inbox" /><Tab label="Sent" /></Tabs>
      <table>{docs.map((d) => <tr key={d.id}><td><button onClick={() => sign(d.id)}>Sign</button></td></tr>)}</table>
    </Card>
    {user.isAdmin && <button onClick={openSettings}>Settings</button>}
    {user.plan === "pro" ? <button onClick={manage}>Manage plan</button> : <button onClick={upgrade}>Upgrade</button>}
    <nav aria-label="Quick links"><input type="search" placeholder="Search documents" /></nav>
  </main>;
}
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.tsx"], exclude: [] });
    const c = r.facts.find((f) => f.kind === "component" && f.name === "Dashboard");
    assert.deepEqual(c.ui.tags, ["input:search", "main", "nav", "table"]);
    assert.deepEqual(c.ui.headings, ["Dashboard", "Documents waiting", "Quick links"], "tab labels are not headings");
    assert.deepEqual(c.renders, ["Card", "Tab", "Tabs"]);
    const act = (label) => r.facts.find((f) => f.kind === "interaction" && f.element.label === label);
    assert.equal(act("Sign").inList, true, "a button in .map() is a row action");
    assert.equal(act("Settings").condition, "user.isAdmin");
    assert.equal(act("Manage plan").condition, 'user.plan === "pro"');
    assert.equal(act("Upgrade").condition, 'not (user.plan === "pro")');
    assert.equal(act("Search documents").condition, undefined);
    const drafts = deriveDrafts(r);
    const d = [...drafts.values()].find((x) => x.type === "Component" && x.title === "Dashboard");
    assert.deepEqual(d.attrs.uses, ["Card", "Tab", "Tabs"], "library components kept for the screen model");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
