// Journeys: e2e tests (Playwright, Cypress) and recordings (HAR, Playwright traces) as UserFlows,
// scrubbed on import and linked to the pages, actions and APIs already in the KB. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock } from "@kbx/spec";
import { journeyDrafts, journeysPlugin, parseE2e, parseHar, parseSelector, parseTrace, runDiscovery, scrubPath, unzip } from "../dist/index.js";

const PW_SPEC = `
import { test, expect } from "@playwright/test";

test.describe("orders", () => {
  test.use({ storageState: "playwright/.auth/admin.json" });
  test.beforeEach(async ({ page }) => {
    await page.goto("/orders");
  });

  test("create an order", async ({ page }) => {
    // await page.goto("/commented-out");
    await page.getByRole("button", { name: "New order" }).click();
    await page.getByLabel("Customer email").fill("jane.doe@example.com");
    const save = page.getByRole("button", { name: /save/i });
    const created = page.waitForResponse((r) => r.url().includes("/api/orders") && r.request().method() === "POST");
    await save.click();
    await created;
    await expect(page).toHaveURL(/\\/orders\\/\\d+$/);
    await expect(page.getByText("Order saved")).toBeVisible();
  });

  test.skip("not yet", async ({ page }) => {
    await page.goto("/later");
  });
});
`;

const CY_SPEC = `
describe("login", () => {
  it("signs in", () => {
    cy.visit("/login?next=/orders");
    cy.get("[data-cy=email]").type("secret-user@example.com");
    cy.get("#password").type("hunter2");
    cy.intercept("POST", "/api/auth/login").as("login");
    cy.contains("button", "Sign in").click();
    cy.url().should("include", "/orders");
    cy.contains("Welcome").should("be.visible");
  });
});
`;

test("Playwright spec: describe, storageState role, beforeEach, steps in order; typed values never kept", () => {
  const [j, ...rest] = parseE2e(PW_SPEC, "e2e/orders.spec.ts");
  assert.equal(rest.length, 0, "skipped tests are left out");
  assert.equal(j.title, "orders › create an order");
  assert.equal(j.role, "admin");
  assert.equal(j.source, "playwright");
  assert.equal(j.line, 10);
  assert.deepEqual(j.steps, [
    { kind: "open", path: "/orders" },
    { kind: "click", target: { role: "button", label: "New order" } },
    { kind: "fill", target: { label: "Customer email" } },
    { kind: "click", target: { role: "button", label: "save" } },
    { kind: "call", method: "POST", path: "/api/orders" },
    { kind: "see", path: "/orders/:param" },
    { kind: "see", text: "Order saved" },
  ]);
  assert.ok(!JSON.stringify(j).includes("jane.doe"), "filled value is not read");
});

test("Cypress spec: visit, type, contains, intercept, url assertion", () => {
  const [j] = parseE2e(CY_SPEC, "cypress/e2e/login.cy.js");
  assert.equal(j.source, "cypress");
  assert.equal(j.title, "login › signs in");
  assert.deepEqual(j.steps, [
    { kind: "open", path: "/login" },
    { kind: "fill", target: { testId: "email" } },
    { kind: "fill", target: { selector: "#password" } },
    { kind: "click", target: { selector: "button", label: "Sign in" } },
    { kind: "call", method: "POST", path: "/api/auth/login" },
    { kind: "see", path: "/orders" },
    { kind: "see", text: "Welcome" },
  ]);
  const s = JSON.stringify(j);
  assert.ok(!s.includes("hunter2") && !s.includes("secret-user"), "typed values are not read");
});

test("scrubbing: origins, queries, ids, emails and tokens never survive", () => {
  assert.equal(scrubPath("https://shop.example.com/api/users/jane@example.com/orders/42?token=abc#x"), "/api/users/:param/orders/:param");
  assert.equal(scrubPath("/reset/eyJhbGciOiJIUzI1NiJ9abc123"), "/reset/:param");
  assert.deepEqual(parseSelector('internal:role=button[name="Save"i]'), { role: "button", label: "Save" });
  assert.deepEqual(parseSelector('form >> internal:label="Email"i'), { label: "Email" });
  assert.deepEqual(parseSelector('internal:testid=[data-testid="submit"s]'), { testId: "submit" });
  // a.or(b).first() and getByLabel(..).or(..).last(): the locator before the alternatives names the element
  assert.deepEqual(parseSelector('internal:role=link[name="Documents"i] >> internal:or="internal:role=button[name=\\"Documents\\"i]" >> nth=0'), { role: "link", label: "Documents" });
  assert.deepEqual(parseSelector('internal:label="Email"i >> internal:or="label >> xpath=following::input[1]" >> nth=-1'), { label: "Email" });
});

const harEntry = (t, method, url, type, status = 200, extra = {}) => ({
  startedDateTime: new Date(Date.UTC(2026, 0, 1, 0, 0, t)).toISOString(),
  _resourceType: type,
  request: { method, url, headers: [{ name: "Authorization", value: "Bearer SECRET-TOKEN" }], cookies: [{ name: "sid", value: "SECRET-COOKIE" }], ...extra },
  response: { status, content: { mimeType: type === "document" ? "text/html" : "application/json", text: '{"email":"SECRET@x.com"}' } },
});

test("HAR: pages and API calls in time order; headers, cookies, bodies, queries and other origins dropped", () => {
  const har = {
    log: {
      entries: [
        harEntry(3, "POST", "https://app.test/api/orders?draft=1", "fetch", 201, { postData: { text: '{"card":"4111111111111111"}' } }),
        harEntry(1, "GET", "https://app.test/orders?session=SECRET-Q", "document"),
        harEntry(2, "GET", "https://app.test/main.js", "script"),
        harEntry(2, "GET", "https://app.test/api/orders", "xhr"),
        harEntry(2, "GET", "https://app.test/_next/data/build-1/orders.json", "fetch"), // the framework's page data, not the app's API
        harEntry(2, "GET", "https://analytics.example/collect?uid=SECRET-UID", "xhr"),
        harEntry(4, "GET", "https://app.test/orders/9f8e7d6c-1111-2222-3333-444455556666", "document"),
      ],
    },
  };
  const j = parseHar(JSON.stringify(har), "recordings/checkout-admin.har");
  assert.equal(j.title, "checkout admin");
  assert.deepEqual(j.steps, [
    { kind: "open", path: "/orders" },
    { kind: "call", method: "GET", path: "/api/orders", status: 200 },
    { kind: "call", method: "POST", path: "/api/orders", status: 201 },
    { kind: "open", path: "/orders/:param" },
  ]);
  assert.ok(!/SECRET|4111|analytics/.test(JSON.stringify(j)));
});

/** Minimal stored (uncompressed) zip, enough to feed unzip(). */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const TRACE = [
  { type: "before", callId: "1", startTime: 100, class: "Frame", method: "goto", params: { url: "http://localhost:4200/orders" } },
  { type: "before", callId: "2", startTime: 200, class: "Frame", method: "click", params: { selector: 'internal:role=button[name="New order"i]' } },
  { type: "before", callId: "3", startTime: 300, class: "Frame", method: "fill", params: { selector: 'internal:label="Customer email"i', value: "PRIVATE-VALUE" } },
  { type: "before", callId: "4", startTime: 400, apiName: "locator.click", params: { selector: 'internal:role=button[name="Save"i]' } },
]
  .map((x) => JSON.stringify(x))
  .join("\n");
const NETWORK = [
  { type: "resource-snapshot", snapshot: { _monotonicTime: 150, _resourceType: "fetch", request: { method: "GET", url: "http://localhost:4200/api/orders" }, response: { status: 200, content: { mimeType: "application/json" } } } },
  { type: "resource-snapshot", snapshot: { _monotonicTime: 450, _resourceType: "fetch", request: { method: "POST", url: "http://localhost:4200/api/orders", postData: { text: "PRIVATE-BODY" } }, response: { status: 201, content: { mimeType: "application/json" } } } },
]
  .map((x) => JSON.stringify(x))
  .join("\n");

test("Playwright Test trace: titled after its test", () => {
  const head = JSON.stringify({ type: "context-options", origin: "library", title: "orders.spec.ts:10 › Orders › creates an order" });
  const j = parseTrace(new Map([["1-trace.trace", `${head}\n${TRACE}`]]), "test-results/orders-Orders-1a2b3-creates-an-order-msedge/trace.zip");
  assert.equal(j.title, "Orders › creates an order");
  assert.equal(j.testRun, true);
});

test("Playwright trace (zip): actions and requests interleaved by time; filled values never read", () => {
  const files = unzip(zip({ "trace.trace": TRACE, "trace.network": NETWORK, "resources/abc.png": "x" }));
  assert.deepEqual([...files.keys()].sort(), ["resources/abc.png", "trace.network", "trace.trace"]);
  const text = new Map([...files].filter(([n]) => /\.(trace|network)$/.test(n)).map(([n, d]) => [n, Buffer.from(d).toString("utf8")]));
  const j = parseTrace(text, "test-results/orders-create/trace.zip");
  assert.equal(j.title, "orders create");
  assert.deepEqual(j.steps, [
    { kind: "open", path: "/orders" },
    { kind: "call", method: "GET", path: "/api/orders", status: 200 },
    { kind: "click", target: { role: "button", label: "New order" } },
    { kind: "fill", target: { label: "Customer email" } },
    { kind: "click", target: { role: "button", label: "Save" } },
    { kind: "call", method: "POST", path: "/api/orders", status: 201 },
  ]);
  assert.ok(!/PRIVATE/.test(JSON.stringify(j)));
});

// A small KB: the orders page renders the orders component, whose "Save" action calls POST /api/orders
// and navigates to the order page.
const node = (id, type, title, attrs = {}, edges = {}, folder = "x") => ({
  fm: { id, type, title, status: "draft", attrs, edges, evidence: { code: [], runtime: [], sources: [] } },
  body: "",
  path: `${folder}/${id}.md`,
});
const KB_NODES = [
  node("PAGE-orders", "Page", "Orders", { route: "/orders" }, { renders: ["COMP-orders"] }, "ui/pages"),
  node("PAGE-order", "Page", "Order", { route: "/orders/:id" }, {}, "ui/pages"),
  node("COMP-orders", "Component", "Orders list", {}, {}, "ui/components"),
  node("COMP-other", "Component", "Other", {}, {}, "ui/components"),
  node("INT-orders-click-new", "Interaction", "Orders: “New order” (click)", { element: { tag: "button", label: "New order" }, event: "click" }, { part_of: ["COMP-orders"] }, "ui/interactions"),
  node("INT-orders-submit-save", "Interaction", "Orders: “Save” (submit)", { element: { tag: "button", label: "Save" }, event: "ngSubmit" }, { part_of: ["COMP-orders"], calls: ["API-post-api-orders"], navigates_to: ["PAGE-order"] }, "ui/interactions"),
  node("INT-other-click-save", "Interaction", "Other: “Save” (click)", { element: { tag: "button", label: "Save" }, event: "click" }, { part_of: ["COMP-other"] }, "ui/interactions"),
  node("API-post-api-orders", "Endpoint", "POST /api/orders", { method: "POST", path: "/api/orders" }, {}, "api/endpoints"),
  node("API-get-api-orders", "Endpoint", "GET /api/orders", { method: "GET", path: "/api/orders" }, {}, "api/endpoints"),
];

test("linking: steps land on pages, the current page's actions and APIs; TestCase and Role follow", () => {
  const warnings = [];
  const drafts = journeyDrafts(parseE2e(PW_SPEC, "e2e/orders.spec.ts"), KB_NODES, warnings);
  const flow = drafts.find((d) => d.type === "UserFlow");
  assert.equal(flow.id, "FLOW-orders-create-an-order");
  assert.deepEqual(
    // an action keeps the screen it was on too (the screen model): here, what it acted on
    flow.attrs.steps.map((s) => [s.kind, (/^(open|see)$/.test(s.kind) ? s.page : undefined) ?? s.interaction ?? s.endpoint ?? (s.unmatched ? "?" : "")]),
    [
      ["open", "PAGE-orders"],
      ["click", "INT-orders-click-new"],
      ["fill", ""],
      ["click", "INT-orders-submit-save"], // "save" on this page, not the other component's
      ["call", "API-post-api-orders"],
      ["see", "PAGE-order"],
      ["see", ""],
    ],
  );
  assert.deepEqual(flow.edges, { navigates_to: ["PAGE-orders", "PAGE-order"], performs: ["INT-orders-click-new", "INT-orders-submit-save"], calls: ["API-post-api-orders"] });
  assert.deepEqual(flow.evidence, { code: ["e2e/orders.spec.ts#L10"] });
  const block = flow.blocks.journey.content;
  assert.match(block, /Playwright test `e2e\/orders.spec.ts:10`, as \*\*admin\*\*/);
  assert.match(block, /4\. click “save” → \[Orders: “Save” \(submit\)\]\(\.\.\/\.\.\/ui\/interactions\/INT-orders-submit-save\.md\) \(calls \[POST \/api\/orders\]\(\.\.\/\.\.\/api\/endpoints\/API-post-api-orders\.md\)\)/);

  const tc = drafts.find((d) => d.type === "TestCase");
  assert.equal(tc.id, "TC-orders-create-an-order");
  assert.deepEqual(tc.attrs, { kind: "e2e", automation: "playwright", file: "e2e/orders.spec.ts", line: 10 });
  assert.deepEqual(tc.edges.verifies, ["FLOW-orders-create-an-order", "INT-orders-click-new", "INT-orders-submit-save", "API-post-api-orders"]);
  const role = drafts.find((d) => d.type === "Role");
  assert.equal(role.id, "ROLE-admin");
  assert.deepEqual(role.edges.performs, ["FLOW-orders-create-an-order"]);
  assert.deepEqual(warnings, []);
});

test("linking a recording: the action behind a mutating request is inferred from the current page", () => {
  const rec = {
    title: "checkout",
    file: "recordings/checkout.har",
    source: "har",
    test: false,
    role: "customer",
    steps: [
      { kind: "open", path: "/orders" },
      { kind: "call", method: "GET", path: "/api/orders", status: 200 },
      { kind: "call", method: "POST", path: "/api/orders", status: 201 },
      { kind: "call", method: "DELETE", path: "/api/unknown/7", status: 404 },
    ],
  };
  const warnings = [];
  const drafts = journeyDrafts([rec], KB_NODES, warnings);
  const flow = drafts.find((d) => d.type === "UserFlow");
  assert.deepEqual(
    flow.attrs.steps.map((s) => [s.text, s.interaction ?? s.endpoint ?? s.page, !!s.inferred, !!s.unmatched]),
    [
      ["open /orders", "PAGE-orders", false, false],
      ["GET /api/orders (200)", "API-get-api-orders", false, false],
      ["click “Save”", "INT-orders-submit-save", true, false],
      ["POST /api/orders (201)", "API-post-api-orders", false, false],
      ["DELETE /api/unknown/7 (404)", undefined, false, true],
    ],
  );
  assert.deepEqual(flow.evidence, { runtime: ["recorded in recordings/checkout.har"] });
  assert.ok(!drafts.some((d) => d.type === "TestCase"), "recordings are not tests");
  assert.match(flow.blocks.journey.content, /_\(inferred from the request it sent\)_/);
  assert.match(flow.blocks.journey.content, /_\(not found in the KB\)_/);
});

test("plugin: finds e2e specs (not unit tests) and recordings in the repo, reconciles UserFlows", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-journeys-"));
  try {
    await mkdir(path.join(root, "e2e"), { recursive: true });
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "recordings"), { recursive: true });
    await mkdir(path.join(root, "node_modules", "x"), { recursive: true });
    await writeFile(path.join(root, "e2e", "orders.spec.ts"), PW_SPEC);
    await writeFile(path.join(root, "src", "sum.test.ts"), `import { test } from "vitest"; test("adds", () => { expect(1 + 1).toBe(2); });`);
    await writeFile(path.join(root, "node_modules", "x", "a.spec.js"), CY_SPEC);
    await writeFile(path.join(root, "recordings", "browse.har"), JSON.stringify({ log: { entries: [harEntry(1, "GET", "http://localhost/orders", "document")] } }));
    const store = new KbStore(path.join(root, "kb"));
    const [r] = await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx"), options: {} });
    assert.equal(r.result.stats.testFiles, 1, "unit tests and node_modules are skipped");
    assert.equal(r.result.stats.recordings, 1);
    const { nodes } = await store.loadAll();
    const ids = nodes.map((n) => n.fm.id).sort();
    assert.deepEqual(ids, ["FLOW-browse", "FLOW-orders-create-an-order", "ROLE-admin", "TC-orders-create-an-order"]);
    const flow = nodes.find((n) => n.fm.id === "FLOW-orders-create-an-order");
    assert.equal(flow.path, "functional/flows/FLOW-orders-create-an-order.md");
    assert.match(getAutoBlock(flow.body, "journey") ?? "", /1\. open \/orders _\(not found in the KB\)_/);
    assert.ok(r.result.warnings.some((w) => /matches nothing in the KB/.test(w)));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
