// Traceability thread: UI actions -> handlers -> services -> API calls -> endpoints -> data. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deriveDrafts, renderDetails, scanRepo } from "../dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const examples = path.resolve(here, "../../../examples");
const INCLUDE = ["**/*.{ts,tsx,js,jsx,mjs,cjs,py,java}"];
const EXCLUDE = ["**/node_modules/**", "**/kb/**", "**/.kbx/**"];
const rule = (rules, field, r) => (rules ?? []).find((x) => x.field === field && x.rule === r);

async function repo(files) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-thread-"));
  for (const [f, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), text);
  }
  return root;
}

const byTitle = (drafts, type) => new Map([...drafts.values()].filter((d) => d.type === type).map((d) => [d.title, d]));

test("angular + express: routes, components, actions and their full threads", async () => {
  const r = await scanRepo({ repo: path.join(examples, "angular-express-pg"), include: INCLUDE, exclude: EXCLUDE });
  const drafts = deriveDrafts(r);

  // nested and lazy routes
  const routes = r.facts.filter((f) => f.kind === "ui-route").map((f) => `${f.path} ${f.component}`).sort();
  assert.deepEqual(routes, ["/login LoginComponent", "/orders OrderListComponent", "/orders/:id OrderDetailComponent", "/orders/new OrderFormComponent"]);

  // components: selector, inputs/outputs, template, child components from the template
  const badge = drafts.get("CMP-status-badge-component");
  assert.equal(badge.attrs.selector, "app-status-badge");
  assert.deepEqual(badge.attrs.inputs, ["status"]);
  assert.deepEqual(badge.attrs.outputs, ["selected"]);
  const list = drafts.get("CMP-order-list-component");
  assert.equal(list.attrs.template, "frontend/src/app/orders/order-list.component.html");
  assert.deepEqual(list.edges.renders, ["CMP-status-badge-component"]);
  // a component reaches the API through its service (ngOnInit -> load -> OrderService.list)
  assert.ok(list.edges.calls.includes("API-get-api-orders"));

  const acts = byTitle(drafts, "Interaction");
  // reactive form: submit -> component -> service -> POST, with validators, their messages, and what the user sees after
  const create = acts.get("Order Form: “Create order” (ngSubmit)");
  assert.ok(create, [...acts.keys()].join(" | "));
  assert.deepEqual(create.attrs.chain, ["OrderFormComponent.submit", "OrderService.create"]);
  assert.deepEqual(create.edges.calls, ["API-post-api-orders"]);
  assert.deepEqual(create.edges.navigates_to, ["PAGE-orders-detail"]);
  const rules = Object.fromEntries(create.attrs.validations.map((v) => [`${v.field} ${v.rule}${v.value ? ` ${v.value}` : ""}`, v.message ?? ""]));
  assert.deepEqual(rules, {
    "customerEmail required": "Email is required",
    "customerEmail email": "Enter a valid email address",
    "quantity required": "",
    "quantity min 1": "Order at least 1",
    "quantity max 100": "At most 100 per order",
    "note maxLength 200": "",
  });
  const seen = create.attrs.reactions.map((x) => `${x.branch} ${x.kind} ${x.text}`);
  assert.deepEqual(seen.sort(), ["error message Could not create the order. Try again.", "success message Order created", "success navigate /orders/:param"]);
  assert.ok(create.edges.part_of.includes("CMP-order-form-component") && create.edges.part_of.includes("MOD-orders"));

  // template-driven form: attribute rules and the *ngIf message
  const login = acts.get("Login: “Sign in” (ngSubmit)");
  assert.deepEqual(login.edges.calls, ["API-post-api-auth-login"]);
  assert.ok(login.attrs.validations.some((v) => v.field === "password" && v.rule === "minLength" && v.value === "8" && /8 characters/.test(v.message)));
  assert.ok(login.attrs.reactions.some((x) => x.branch === "error" && x.text === "Wrong email or password"));

  // inline template, catchError branch, toastr messages, navigateByUrl
  const cancel = acts.get("Order Detail: “Cancel order” (click)");
  assert.deepEqual(cancel.edges.calls, ["API-delete-api-orders-by-id"]);
  assert.ok(cancel.attrs.reactions.some((x) => x.branch === "error" && x.text === "Cancelling failed"));
  assert.ok(cancel.attrs.reactions.some((x) => x.branch === "success" && x.kind === "navigate" && x.text === "/orders"));

  // events between components: the child emits, the parent handles it
  const emit = [...acts.values()].find((a) => a.attrs.component === "StatusBadgeComponent");
  assert.ok(emit.attrs.reactions.some((x) => x.kind === "emit" && x.text === "selected"));
  const handled = [...acts.values()].find((a) => a.attrs.component === "OrderListComponent" && a.attrs.event === "selected");
  assert.deepEqual(handled.attrs.chain, ["OrderListComponent.filter", "OrderListComponent.load", "OrderService.list"]);

  // links with no handler
  assert.ok([...acts.values()].some((a) => a.edges.navigates_to?.includes("PAGE-orders-new")));

  // the API side: route -> controller -> service
  assert.deepEqual(drafts.get("API-post-api-orders").attrs.handlerChain, ["orders.controller.create", "order.service.create"]);
  assert.match(drafts.get("API-post-api-orders").code.join(" "), /routes\/orders\.js/);

  // component spec: plain words for the business, events for developers, form checks with messages
  const form = drafts.get("CMP-order-form-component");
  assert.deepEqual(form.attrs.styles, ["frontend/src/app/orders/order-form.component.css"]);
  const spec = renderDetails(form, drafts);
  assert.match(spec, /- \*\*Styles:\*\* `frontend\/src\/app\/orders\/order-form\.component\.css`/);
  assert.match(
    spec,
    /- “Create order” \(ngSubmit\): checks customer email \(required, a valid email\); quantity \(required, at least 1, at most 100\); note \(at most 200 characters\); sends \[POST \/api\/orders\]\([^)]+\); on success shows “Order created”, goes to `\/orders\/:param`; on error shows “Could not create the order\. Try again\.”\./,
  );
  assert.match(spec, /\| `<form>` “Create order” \| `ngSubmit` \| `submit\(\)` \| `OrderFormComponent\.submit` → `OrderService\.create` \|/);
  assert.match(spec, /\| quantity \| at most 100 \| At most 100 per order \|/);
  // an action that calls an API but shows nothing when it fails is called out
  assert.match(renderDetails(drafts.get("CMP-order-list-component"), drafts), /“Cancel” \(click\): sends .*_no message when it fails_/);
});

test("react: stylesheets imported by a component file", async () => {
  const root = await repo({
    "src/components/Button.jsx": `import "./Button.css";\nimport styles from "../theme/buttons.module.scss";\nimport React from "react";\nexport function Button() { return <button className={styles.primary}>Go</button>; }\n`,
  });
  try {
    const drafts = deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE }));
    assert.deepEqual(drafts.get("CMP-button").attrs.styles, ["src/components/Button.css", "src/theme/buttons.module.scss"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react + express/mongoose: actions through handlers and wrappers; data access from the handler's code", async () => {
  const r = await scanRepo({ repo: path.join(examples, "sample-app"), include: INCLUDE, exclude: [...EXCLUDE, "**/runtime-demo.mjs"] });
  const drafts = deriveDrafts(r);
  const acts = byTitle(drafts, "Interaction");
  const cancel = acts.get("Order Detail Page: “Cancel order” (click)");
  assert.deepEqual(cancel.edges.calls, ["API-delete-api-orders-by-id"]);
  const create = acts.get("New Order Form: “Create order” (submit)");
  assert.ok(create, [...acts.keys()].join(" | "));
  assert.deepEqual(create.edges.calls, ["API-post-api-orders"]);
  // window.open download link counts as a call
  assert.ok(drafts.get("CMP-orders-page").edges.calls.includes("API-get-api-orders-export-csv"));
  // data access: the model calls in the handler, not the URL
  const post = drafts.get("API-post-api-orders");
  assert.deepEqual(post.attrs.dataAccess.map((d) => `${d.op} ${d.entity} ${d.call}`), ["write Order Order.create"]);
  assert.deepEqual(post.edges.writes, ["ENT-order"]);
  assert.deepEqual(drafts.get("API-get-api-orders-by-id").edges.reads, ["ENT-order"]);
});

test("call graph: wrappers in other files, injected services, CommonJS controllers", async () => {
  const root = await repo({
    "web/api.ts": `import axios from "axios";
export const ordersApi = {
  list: () => axios.get("/api/orders"),
  remove(id: string) { return axios.delete(\`/api/orders/\${id}\`); },
};`,
    "web/useOrders.ts": `import { ordersApi } from "./api";
export function useOrders() { return ordersApi.list(); }`,
    "web/Orders.tsx": `import { ordersApi } from "./api";
import { useOrders } from "./useOrders";
export function Orders() {
  const orders = useOrders();
  const onDelete = (id: string) => ordersApi.remove(id);
  return <ul><li><button onClick={() => onDelete("1")}>Delete</button></li></ul>;
}`,
    "api/app.js": `const express = require("express");
const orders = require("./orders.routes");
const app = express();
app.use("/api/orders", orders);`,
    "api/orders.routes.js": `const router = require("express").Router();
const ctrl = require("./orders.controller");
router.get("/", ctrl.list);
router.delete("/:id", ctrl.remove);
module.exports = router;`,
    "api/orders.controller.js": `const { OrderRepo } = require("./order.repo");
const repo = new OrderRepo();
exports.list = async (req, res) => res.json(await Order.find());
exports.remove = async (req, res) => { await Order.deleteOne({ _id: req.params.id }); res.status(204).end(); };`,
    "api/order.model.js": `const mongoose = require("mongoose");
const OrderSchema = new mongoose.Schema({ total: Number });
module.exports = mongoose.model("Order", OrderSchema);`,
  });
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE, exclude: [] });
    const drafts = deriveDrafts(r);
    // the component reaches GET through a hook in another file, DELETE through an object-literal wrapper
    assert.deepEqual(drafts.get("CMP-orders").edges.calls.sort(), ["API-delete-api-orders-by-id", "API-get-api-orders"]);
    const del = [...drafts.values()].find((d) => d.type === "Interaction");
    assert.equal(del.title, "Orders: “Delete” (click)");
    assert.deepEqual(del.attrs.chain, ["Orders.onDelete", "ordersApi.remove"]);
    assert.deepEqual(del.edges.calls, ["API-delete-api-orders-by-id"]);
    // CommonJS controller methods reached from the route file
    assert.deepEqual(drafts.get("API-delete-api-orders-by-id").edges.writes, ["ENT-order"]);
    assert.deepEqual(drafts.get("API-get-api-orders").edges.reads, ["ENT-order"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("call graph: a path-taking helper (ApiService.get(path), requests.del(url)) gets each caller's path", async () => {
  const root = await repo({
    "web/api.service.ts": `import { Injectable } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { environment } from "./environment";
@Injectable({ providedIn: "root" })
export class ApiService {
  constructor(private http: HttpClient) {}
  get(path: string) { return this.http.get(\`\${environment.api_url}\${path}\`); }
  delete(path: string) { return this.http.delete(\`\${environment.api_url}\${path}\`); }
}`,
    "web/articles.service.ts": `import { Injectable } from "@angular/core";
import { ApiService } from "./api.service";
@Injectable({ providedIn: "root" })
export class ArticlesService {
  constructor(private api: ApiService) {}
  get(slug: string) { return this.api.get("/articles/" + slug); }
  destroy(slug: string) { return this.api.delete(\`/articles/\${slug}\`); }
}`,
    "web/article.component.ts": `import { Component } from "@angular/core";
import { ArticlesService } from "./articles.service";
@Component({ selector: "app-article", template: \`<button (click)="remove()">Delete article</button>\` })
export class ArticleComponent {
  slug = "";
  constructor(private articles: ArticlesService) {}
  ngOnInit() { this.articles.get(this.slug).subscribe(); }
  remove() { this.articles.destroy(this.slug).subscribe(); }
}`,
    "web/agent.js": `import superagent from "superagent";
const API_ROOT = "https://conduit.example.com/api";
const requests = { del: (url) => superagent.del(\`\${API_ROOT}\${url}\`) };
const Comments = { delete: (slug, id) => requests.del(\`/articles/\${slug}/comments/\${id}\`) };
export default { Comments };`,
    "web/DeleteButton.jsx": `import agent from "./agent";
export const DeleteButton = (props) => {
  const del = () => agent.Comments.delete(props.slug, props.id);
  return <button onClick={del}>Remove</button>;
};`,
    "api/app.js": `const express = require("express");
const app = express();
app.get("/api/articles/:slug", (req, res) => res.json({}));
app.delete("/api/articles/:slug", (req, res) => res.status(204).end());
app.delete("/api/articles/:slug/comments/:id", (req, res) => res.status(204).end());`,
  });
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE, exclude: [] });
    const drafts = deriveDrafts(r);
    const acts = [...drafts.values()].filter((d) => d.type === "Interaction");
    const remove = acts.find((a) => a.attrs.component === "ArticleComponent");
    assert.deepEqual(remove.attrs.chain, ["ArticleComponent.remove", "ArticlesService.destroy", "ApiService.delete"]);
    assert.deepEqual(remove.edges.calls, ["API-delete-api-articles-by-id"]);
    assert.deepEqual(drafts.get("CMP-article-component").edges.calls.sort(), ["API-delete-api-articles-by-id", "API-get-api-articles-by-id"]);
    const del = acts.find((a) => a.attrs.component === "DeleteButton");
    assert.deepEqual(del.edges.calls, ["API-delete-api-articles-by-id-comments-by-id"]);
    assert.equal(del.attrs.unresolvedCalls, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test("redux: this.props.x() and props.x() reach mapDispatchToProps; class components and handler factories", async () => {
  const root = await repo({
  "src/agent.js": "import superagent from \"superagent\";\nconst API_ROOT = \"https://api.example.com/api\";\nconst requests = {\n  post: (url, body) => superagent.post(`${API_ROOT}${url}`, body),\n};\nconst Auth = {\n  login: (email, password) => requests.post(\"/users/login\", { user: { email, password } }),\n};\nexport default { Auth };\n",
  "src/Login.js": "import React from \"react\";\nimport { connect } from \"react-redux\";\nimport agent from \"./agent\";\nconst mapDispatchToProps = dispatch => ({\n  onSubmit: (email, password) => dispatch({ type: \"LOGIN\", payload: agent.Auth.login(email, password) }),\n});\nclass Login extends React.Component {\n  constructor() {\n    super();\n    this.submitForm = (email, password) => ev => {\n      ev.preventDefault();\n      this.props.onSubmit(email, password);\n    };\n  }\n  render() {\n    return <form onSubmit={this.submitForm(this.props.email, this.props.password)}><button type=\"submit\">Sign in</button></form>;\n  }\n}\nexport default connect(mapStateToProps, mapDispatchToProps)(Login);\n",
  "src/Fn.js": "import React from \"react\";\nimport { connect } from \"react-redux\";\nimport agent from \"./agent\";\nconst mapDispatchToProps = (dispatch) => ({\n  onLogin: (e, p) => dispatch({ type: \"LOGIN\", payload: agent.Auth.login(e, p) }),\n});\nfunction LoginButton(props) {\n  return <button onClick={() => props.onLogin(\"a\", \"b\")}>Go</button>;\n}\nfunction Other({ onLogin }) {\n  return <button onClick={() => onLogin(\"a\", \"b\")}>Go2</button>;\n}\nexport default connect(null, mapDispatchToProps)(LoginButton);\n"
});
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE });
    const act = (component) => r.facts.find((f) => f.kind === "interaction" && f.component === component);
    const calls = (f) => f.reach.calls.map((c) => `${c.method} ${c.path}`);
    const login = act("Login");
    assert.equal(login.event, "submit");
    assert.deepEqual(login.reach.chain, ["Login.submitForm", "onSubmit", "Auth.login", "requests.post"]);
    assert.deepEqual(calls(login), ["POST https://api.example.com/api/users/login"]);
    assert.deepEqual(calls(act("LoginButton")), ["POST https://api.example.com/api/users/login"]);
    assert.ok(r.facts.some((f) => f.kind === "component" && f.name === "Login"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("express + angular as written in a real app: router factories, zod in handlers, injected request functions", async () => {
  const root = await repo({
    "api/app.ts": `import express from "express";
import { gifts } from "./gifts.ts";
export function createApp(env, db) {
  const app = express();
  app.use("/api/v1/gifts", express.json({ limit: "32kb" }), gifts(env, db));
  return app;
}
`,
    "api/gifts.ts": `import { Router } from "express";
import { z } from "zod";
import { registerRefunds } from "./refunds.ts";
const Query = z.strictObject({ limit: z.int().min(1).max(100) });
const Manual = z.strictObject({ donor_id: z.uuid(), amount_cents: z.int().nonnegative() });
export function gifts(env, db) {
  const router = Router();
  router.get("/", async (req, res) => {
    const query = Query.safeParse(req.query);
    res.json(await db.query("SELECT id FROM gifts LIMIT $1", [query.data.limit]));
  });
  router.post("/", async (req, res) => {
    const input = Manual.safeParse(req.body);
    res.json(await db.query("INSERT INTO gifts (donor_id, amount_cents) VALUES ($1, $2)", [input.data.donor_id, input.data.amount_cents]));
  });
  registerRefunds(router, db);
  return router;
}
`,
    "api/refunds.ts": `export function registerRefunds(router, db) {
  router.post("/:id/refund", async (req, res) => res.json({}));
}
`,
    "web/api.ts": `export class Api {
  private config = { apiBase: "" };
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(\`\${this.config.apiBase}\${path}\`, { ...init, credentials: "omit" });
    return res.json();
  }
}
`,
    "web/gifts-live.ts": `export type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const post = (body?: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const path = (gift: string) => \`/api/v1/gifts/\${encodeURIComponent(gift)}\`;
async function all<T>(request: Request, url: string) { return request<T>(url); }
export const loadGifts = (request: Request) => all(request, "/api/v1/gifts");
export class LiveRefunds {
  private readonly request: Request;
  constructor(request: Request) { this.request = request; }
  refund(gift: string) { return this.request(\`\${path(gift)}/refund\`, post()); }
}
`,
    "web/gifts.page.ts": `import { Component, inject } from "@angular/core";
import { Api } from "./api";
import { LiveRefunds, loadGifts } from "./gifts-live";
@Component({ selector: "app-gifts", template: \`<button (click)="reload()">Reload</button><button (click)="refund('g1')">Refund</button><form (submit)="add()"><button type="submit">Add</button></form>\` })
export class GiftsPage {
  private readonly api = inject(Api);
  private readonly refunds = new LiveRefunds((path, init) => this.api.request(path, init));
  async reload() { return loadGifts((p, i) => this.api.request(p, i)); }
  async refund(id: string) { return this.refunds.refund(id); }
  async add() { return this.write("/api/v1/gifts", "POST", { amount_cents: 1 }); }
  private async write(path: string, method: string, body: unknown) {
    return await this.api.request<{ id: string }>(path, { method, body: JSON.stringify(body) });
  }
}
`,
    "db/001.sql": `CREATE TABLE gifts (id uuid PRIMARY KEY, donor_id uuid NOT NULL, amount_cents int NOT NULL,
  source_row jsonb CHECK (source_row IS NULL OR (source_row->>'batch_id') IS NOT NULL));
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE.concat(["**/*.sql"]), exclude: EXCLUDE });
    const d = deriveDrafts(r);
    const ep = (id) => d.get(id);
    // the router built by gifts(env, db) is mounted at /api/v1/gifts, and so is the one registerRefunds adds to
    assert.ok(ep("API-get-api-v1-gifts") && ep("API-post-api-v1-gifts") && ep("API-post-api-v1-gifts-by-id-refund"));
    const v = ep("API-post-api-v1-gifts").attrs.validation;
    assert.equal(rule(v, "donor_id", "uuid").in, "body");
    assert.equal(rule(v, "amount_cents", "integer").in, "body");
    assert.equal(rule(ep("API-get-api-v1-gifts").attrs.validation, "limit", "max").in, "query");
    // a CHECK with IS NOT NULL inside does not make the column required
    const gift = d.get("ENT-gift");
    assert.equal(gift.attrs.fields.find((f) => f.name === "source_row").required, undefined);
    assert.equal(gift.attrs.fields.find((f) => f.name === "donor_id").required, true);
    // the actions reach their APIs through helpers, injected request functions and wrapper methods
    const act = (h) => r.facts.find((f) => f.kind === "interaction" && f.handler === h);
    const calls = (f) => f.reach.calls.map((c) => `${c.method} ${c.path}`);
    assert.deepEqual(calls(act("reload()")), ["GET /api/v1/gifts"]);
    assert.deepEqual(calls(act("refund('g1')")), ["POST /api/v1/gifts/${encodeURIComponent(gift)}/refund"]);
    assert.deepEqual(calls(act("add()")), ["POST /api/v1/gifts"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("several actions with the same long label in one component get distinct ids (no endless loop)", async () => {
  const label = "Save the changes to this order and send a confirmation email to the customer now";
  const root = await repo({
    "src/app/order/order.component.ts": `import { Component } from "@angular/core";
@Component({ selector: "app-order", templateUrl: "./order.component.html" })
export class OrderComponent { saveTheChangesToThisOrderAndSendAConfirmationEmailToTheCustomerRightNowPlease() {} }
`,
    "src/app/order/order.component.html": `<button (click)="saveTheChangesToThisOrderAndSendAConfirmationEmailToTheCustomerRightNowPlease()">${label}</button>\n<button (click)="saveTheChangesToThisOrderAndSendAConfirmationEmailToTheCustomerRightNowPlease()">${label}</button>\n<button (click)="saveTheChangesToThisOrderAndSendAConfirmationEmailToTheCustomerRightNowPlease()">${label}</button>\n`,
  });
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE });
    const ids = [...deriveDrafts(r).values()].filter((d) => d.type === "Interaction").map((d) => d.id);
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    assert.ok(ids.some((id) => id.endsWith("-2")) && ids.some((id) => id.endsWith("-3")), ids.join(", "));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react: fields with no handler (react-hook-form register, plain inputs) are actions found by their label", async () => {
  const root = await repo({
    "src/Recipients.jsx": `import React from "react";
export function Recipients({ fields, register }) {
  return <form>
    {fields.map((f, index) => (
      <div key={f.id}>
        <label htmlFor="email" className="x">Email</label>
        <input type="email" {...register(\`signers.\${index}.email\`)} />
        <label>Name<input {...register("name")} /></label>
      </div>
    ))}
    <input type="hidden" name="token" />
    <textarea placeholder="Message to signers" />
  </form>;
}
`,
  });
  try {
    const drafts = deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE }));
    const acts = [...drafts.values()].filter((d) => d.type === "Interaction").map((d) => d.attrs.element);
    const by = new Map(acts.map((e) => [e.label, e]));
    assert.deepEqual(by.get("Email"), { tag: "input", label: "Email" }, "a template-string name is no control a test can use");
    assert.deepEqual(by.get("Name"), { tag: "input", label: "Name", control: "name" });
    assert.ok(by.has("Message to signers"));
    assert.ok(!acts.some((e) => e.control === "token"), "hidden inputs are not filled by people");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react: register rules with the error text the form shows, and what an inline handler shows, belong to the action", async () => {
  const root = await repo({
    "src/Signers.jsx": `import React from "react";
import { toast } from "react-hot-toast";
export function Signers({ fields, register, errors, bad, setOpen, open }) {
  return <form>
    <button onClick={() => { bad() ? toast.error("Please enter a valid email address.") : setOpen(true); }}>Send</button>
    {fields.map((f, index) => (
      <div key={f.id}>
        <label>Email</label>
        <input type="email" {...register(\`signers.\${index}.email\`, { pattern: /^[A-Z0-9._%+-]+@[A-Z0-9.-]+$/i })} />
        {errors?.signers?.[index] ? (<p className="error"><Icon /> Invalid Email</p>) : ""}
      </div>
    ))}
    <label>Title<input {...register("title", { required: "A title is needed", maxLength: { value: 80, message: "Too long" } })} /></label>
    <Dialog open={open} title="Ready to send" />
  </form>;
}
`,
  });
  try {
    const acts = [...deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE })).values()].filter((d) => d.type === "Interaction");
    const by = new Map(acts.map((d) => [d.attrs.element.label, d.attrs]));
    assert.deepEqual(by.get("Email").validations, [{ field: "Email", rule: "pattern", value: "^[A-Z0-9._%+-]+@[A-Z0-9.-]+$", message: "Invalid Email" }]);
    assert.deepEqual(by.get("Title").validations, [{ field: "title", rule: "required", message: "A title is needed" }, { field: "title", rule: "maxLength", value: "80", message: "Too long" }]);
    assert.deepEqual(by.get("Send").reactions, [{ kind: "message", text: "Please enter a valid email address.", branch: "error" }, { kind: "open", text: "Ready to send", branch: "success" }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("react: links (literal and mapped from a const array), custom components' clicks and clickable rows are actions", async () => {
  const root = await repo({
    "src/Nav.jsx": `import React from "react";
import Link from "next/link";
const navigation = [
  { name: "Dashboard", href: "/dashboard" },
  { name: "Documents", href: "/documents" },
];
export function Nav({ docs, open, add }) {
  return <div>
    {navigation.map((item) => (<Link key={item.name} href={item.href}>{item.name}</Link>))}
    <Link href="/settings/profile"><a>Settings</a></Link>
    <Button onClick={() => add()}>Add Signer</Button>
    <Dialog onClose={() => add()} />
    <table><tbody>{docs.map((d) => (<tr key={d.id} onClick={() => open(d.id)}><td>{d.title}</td></tr>))}</tbody></table>
  </div>;
}
`,
  });
  try {
    const drafts = deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE }));
    const acts = [...drafts.values()].filter((d) => d.type === "Interaction").map((d) => ({ ...d.attrs.element, event: d.attrs.event, to: (d.attrs.reactions ?? []).map((r) => r.text).join(",") }));
    const by = (label) => acts.find((a) => a.label === label);
    assert.deepEqual([by("Dashboard")?.to, by("Documents")?.to, by("Settings")?.to], ["/dashboard", "/documents", "/settings/profile"]);
    assert.equal(by("Add Signer")?.tag, "Button", "a click handed to a component is the person's action");
    assert.ok(!acts.some((a) => a.tag === "Dialog"), "other props of a component are its API");
    assert.ok(acts.some((a) => a.tag === "tr" && !a.label && a.event === "click"), "a clickable row, its text is data");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
