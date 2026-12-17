// Diagrams drawn from the KB: capability map, use cases, screen flow, sequence, states, deployment, scoped ER. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Graph, renderDirective } from "../dist/index.js";

const node = (id, type, edges = {}, attrs = {}, extra = {}) => ({ path: `x/${id}.md`, fm: { id, type, title: id, status: "draft", attrs, tags: [], edges, evidence: { code: [] }, ...extra }, body: "" });

const g = new Graph([
  node("PRD", "Product"),
  node("CAP-sign", "Capability"),
  node("MOD-docs", "Module"),
  node("MOD-pay", "Module"),
  node("ROLE-signer", "Role", { performs: ["FLOW-sign"] }),
  node("FEAT-sign", "Feature", { part_of: ["MOD-docs"], realizes: ["CAP-sign"] }, { kind: "workflow" }),
  node("FEAT-list", "Feature", { part_of: ["MOD-docs"] }, { kind: "read" }),
  node("FEAT-pay", "Feature", { part_of: ["MOD-pay"] }),
  node("FLOW-sign", "UserFlow", { part_of: ["FEAT-sign"] }, {
    steps: [
      { kind: "open", page: "PAGE-list" },
      { kind: "click", text: "click “Sign”" },
      { kind: "see", page: "PAGE-sign" },
      { kind: "see", page: "PAGE-gone" }, // not in the KB any more
    ],
  }),
  node("PAGE-list", "Page", { part_of: ["MOD-docs"], implements: ["FEAT-list"], calls: ["API-list"] }, { route: "/documents" }),
  node("PAGE-sign", "Page", { part_of: ["MOD-docs"], renders: ["CMP-signer"] }, { route: "/documents/:id/sign" }),
  node("CMP-signer", "Component", { implements: ["FEAT-sign"], calls: ["API-sign"] }),
  node("API-list", "Endpoint", { part_of: ["MOD-docs"], reads: ["ENT-doc"] }, { method: "GET", path: "/api/documents" }),
  node("API-sign", "Endpoint", { part_of: ["MOD-docs"], writes: ["ENT-doc"], calls: ["INT-mail"] }, { method: "POST", path: "/api/documents/:id/sign" }),
  node("INT-mail", "Integration"),
  node("ENT-doc", "Entity", { part_of: ["MOD-docs"] }, {
    fields: [{ name: "id", type: "Int" }, { name: "userId", type: "Int" }],
    states: [{ field: "status", values: ["DRAFT", "PENDING", "COMPLETED"], initial: "DRAFT", transitions: [{ to: "COMPLETED", from: ["PENDING"], by: "API-sign", assumed: true }, { to: "PENDING", from: ["DRAFT"], by: "API-send" }] }],
  }),
  node("ENT-user", "Entity", { part_of: ["MOD-pay"] }, { fields: [{ name: "id", type: "Int" }] }),
  node("SVC-web", "Service", { depends_on: ["SVC-lib"] }, { role: "fullstack", framework: "Next.js", runtime: "Node.js", ports: [3000], deploy: ["Docker (Dockerfile)", "Render (render.yaml)"], dataStores: ["PostgreSQL"], integrations: ["Email"] }),
  node("SVC-lib", "Service", {}, { role: "library" }),
]);
const link = (n) => `[${n.fm.title}](${n.path})`;
const draw = (spec, self) => renderDirective(spec, { g, link, self: self && g.byId.get(self) });

test("capability map: each capability with its features, and the ones in none", () => {
  const out = draw({ diagram: "capabilities" });
  assert.match(out, /^```mermaid\nflowchart LR/);
  assert.match(out, /subgraph CAP_sign\["CAP-sign"\]\n    direction TB\n    FEAT_sign\["FEAT-sign"\]/);
  assert.match(out, /subgraph no_capability\["Not in a capability yet"\][\s\S]*FEAT_list[\s\S]*FEAT_pay/);
  assert.match(out, /PRD --> CAP_sign/);
});

test("use cases: the roles that perform a feature's flows, else a generic user", () => {
  const out = draw({ diagram: "usecases", within: "this" }, "MOD-docs");
  assert.match(out, /ROLE_signer\(\("👤 ROLE-signer"\)\)/);
  assert.match(out, /actor_user\(\("👤 User"\)\)/);
  assert.match(out, /subgraph system\["MOD-docs"\]/);
  assert.match(out, /ROLE_signer --- FEAT_sign/);
  assert.match(out, /actor_user --- FEAT_list/);
  assert.doesNotMatch(out, /FEAT_pay/);
});

test("screen flow: recorded moves between screens, the page that shows a feature's component, screens no longer in the KB left out", () => {
  const out = draw({ diagram: "screenflow", within: "this" }, "FEAT-sign");
  assert.match(out, /PAGE_sign\["PAGE-sign<br\/><small>\/documents\/:id\/sign<\/small>"\]\n/);
  assert.match(out, /PAGE_list\[.*\]:::outside/);
  assert.match(out, /PAGE_list -->\|"Sign"\| PAGE_sign/);
  assert.doesNotMatch(out, /PAGE_gone/);
});

test("sequence: user, screens, APIs, data with the states they move, outside services", () => {
  const out = draw({ diagram: "sequence", within: "this" }, "FEAT-sign");
  assert.match(out, /sequenceDiagram\n  actor U as User\n  participant CMP_signer as CMP-signer/);
  assert.match(out, /CMP_signer->>\+API_sign: POST \/api\/documents\/:id\/sign/);
  assert.match(out, /API_sign->>db: write ENT-doc \(status → COMPLETED\)/);
  assert.match(out, /API_sign->>INT_mail: call/);
  assert.match(out, /API_sign-->>-CMP_signer: response/);
  assert.doesNotMatch(out, /API_list/);
  assert.equal(draw({ diagram: "sequence", within: "this", empty: "none" }, "FEAT-pay"), "none");
});

test("states: per status field, only where the scope moves it; assumed moves marked", () => {
  const out = draw({ diagram: "states", within: "this" }, "FEAT-sign");
  assert.match(out, /^\*\*ENT-doc\.status\*\*\n\n```mermaid\nstateDiagram-v2\n  \[\*\] --> DRAFT/);
  assert.match(out, /PENDING --> COMPLETED: API-sign \(assumed\)/);
  assert.match(out, /DRAFT --> PENDING: API-send\n/);
  assert.equal(draw({ diagram: "states", within: "this", empty: "" }, "FEAT-list"), "");
});

test("deployment: platforms, what each runnable bundles, data stores and outside services", () => {
  const out = draw({ diagram: "deployment" });
  assert.match(out, /subgraph target_0\["Render \(render.yaml\)"\]/);
  assert.match(out, /SVC_web\["<b>SVC-web<\/b> \(fullstack\)<br\/>Next.js on Node.js · port 3000<br\/>image: Docker \(Dockerfile\)<br\/>bundles: SVC-lib"\]/);
  assert.match(out, /users --> SVC_web/);
  assert.match(out, /SVC_web --> store_PostgreSQL/);
  assert.match(out, /SVC_web -.-> ext_Email/);
  assert.doesNotMatch(out, /SVC_lib\[/);
});

test("ER and modules diagrams limited to a scope", () => {
  const er = draw({ diagram: "er", within: "this" }, "MOD-docs");
  assert.match(er, /ENT_doc \{/);
  assert.doesNotMatch(er, /ENT_user/);
  assert.throws(() => draw({ diagram: "nope" }), /unknown diagram "nope" \(modules \| er \| graph \| capabilities/);
});
