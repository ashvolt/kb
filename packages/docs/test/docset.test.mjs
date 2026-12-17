// The document set: product BRD and application TDD, a TDD per service, a BRD and TDD per module and per
// feature, grouped by module; a feature's TDD full or short by its kind; stale pages left out. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, ManifestSchema } from "@kbx/spec";
import { generateDocs, Graph, parseTemplate, applyConditions } from "../dist/index.js";

const page = (id, type, title, extra = "", status = "draft") =>
  `---\nid: ${id}\ntype: ${type}\ntitle: ${title}\nstatus: ${status}\n${extra}---\n\n# ${title}\n\n## Summary\n<!-- kbx:auto:summary -->\n${title} summary.\n<!-- /kbx:auto:summary -->\n`;

const SET = ["brd-product", "tdd-application", "tdd-service", "brd-module", "tdd-module", "brd-feature", "tdd-feature", "brd-capability"];

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-docset-"));
  const files = {
    "business/products/PRD-shop.md": page("PRD-shop", "Product", "Shop"),
    "business/capabilities/CAP-ordering.md": page("CAP-ordering", "Capability", "Ordering"),
    // a module grouping two areas, and an area of its own (Billing)
    "business/modules/MOD-sales.md": page("MOD-sales", "Module", "Sales", "edges:\n  part_of: [PRD-shop]\n"),
    "business/modules/MOD-orders.md": page("MOD-orders", "Module", "Orders", "edges:\n  part_of: [MOD-sales]\n"),
    "business/modules/MOD-cart.md": page("MOD-cart", "Module", "Cart", "edges:\n  part_of: [MOD-sales]\n"),
    "business/modules/MOD-billing.md": page("MOD-billing", "Module", "Billing", "edges:\n  part_of: [PRD-shop]\n"),
    "business/modules/MOD-old.md": page("MOD-old", "Module", "Old", "", "stale"),
    "functional/features/FEAT-place-order.md": page("FEAT-place-order", "Feature", "Place an order", "attrs:\n  kind: workflow\nedges:\n  part_of: [MOD-orders]\n  realizes: [CAP-ordering]\n"),
    "functional/features/FEAT-view-orders.md": page("FEAT-view-orders", "Feature", "View orders", "attrs:\n  kind: read\nedges:\n  part_of: [MOD-orders]\n"),
    "functional/features/FEAT-pay.md": page("FEAT-pay", "Feature", "Pay an invoice", "attrs:\n  kind: change\nedges:\n  part_of: [MOD-billing]\n"),
    "functional/features/FEAT-gone.md": page("FEAT-gone", "Feature", "Gone feature", "edges:\n  part_of: [MOD-orders]\n", "stale"),
    "ux/pages/PAGE-checkout.md": page("PAGE-checkout", "Page", "Checkout", "attrs:\n  route: /checkout\nedges:\n  part_of: [MOD-cart]\n  implements: [FEAT-place-order]\n  calls: [API-orders-post, API-invoices]\nevidence:\n  code: [apps/web/src/checkout.tsx]\n"),
    "ux/pages/PAGE-orders.md": page("PAGE-orders", "Page", "Orders", "attrs:\n  route: /orders\nedges:\n  part_of: [MOD-orders]\n  implements: [FEAT-view-orders]\n  calls: [API-orders-get]\nevidence:\n  code: [apps/web/src/orders.tsx]\n"),
    "api/API-orders-post.md": page("API-orders-post", "Endpoint", "POST /api/orders", "attrs:\n  method: POST\n  path: /api/orders\n  responses: [201, 400]\nedges:\n  part_of: [MOD-orders]\n  writes: [ENT-order]\nevidence:\n  code: [services/api/orders.js]\n"),
    "api/API-orders-get.md": page("API-orders-get", "Endpoint", "GET /api/orders", "attrs:\n  method: GET\n  path: /api/orders\nedges:\n  part_of: [MOD-orders]\n  reads: [ENT-order]\nevidence:\n  code: [services/api/orders.js]\n"),
    "api/API-invoices.md": page("API-invoices", "Endpoint", "POST /api/invoices", "attrs:\n  method: POST\n  path: /api/invoices\nedges:\n  part_of: [MOD-billing]\n  implements: [FEAT-pay]\n  writes: [ENT-invoice]\nevidence:\n  code: [services/api/invoices.js]\n"),
    "data/entities/ENT-order.md": page("ENT-order", "Entity", "Order", "attrs:\n  fields:\n    - { name: id, type: string }\n    - { name: total, type: number }\nedges:\n  part_of: [MOD-orders]\n"),
    "data/entities/ENT-invoice.md": page("ENT-invoice", "Entity", "Invoice", "edges:\n  part_of: [MOD-billing]\n"),
    "architecture/services/SVC-web.md": page("SVC-web", "Service", "web", "attrs:\n  role: web\n  repoPath: apps/web\n"),
    "architecture/services/SVC-api.md": page("SVC-api", "Service", "api", "attrs:\n  role: api\n  repoPath: services/api\n"),
  };
  for (const [rel, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), text);
  }
  return { root, store: new KbStore(root), manifest: ManifestSchema.parse({ product: "shop", docs: SET }) };
}

test("the document set: grouped by module, stale pages left out", async () => {
  const { root, store, manifest } = await kb();
  try {
    const r = await generateDocs({ store, manifest, only: SET });
    assert.deepEqual(r.warnings, []);
    const want = [
      "application/brd.md",
      "application/tdd.md",
      "services/SVC-web/tdd.md",
      "services/SVC-api/tdd.md",
      "capabilities/CAP-ordering/brd.md",
      "modules/MOD-sales/brd.md",
      "modules/MOD-sales/tdd.md",
      "modules/MOD-billing/tdd.md",
      "modules/MOD-sales/features/FEAT-place-order/brd.md",
      "modules/MOD-sales/features/FEAT-view-orders/tdd.md",
      "modules/MOD-billing/features/FEAT-pay/tdd.md",
    ];
    for (const f of want) assert.ok(existsSync(path.join(root, "_docs", f)), f);
    // areas are sections of their module, not modules of their own; stale pages get no document
    for (const f of ["modules/MOD-orders/brd.md", "modules/MOD-cart/tdd.md", "modules/MOD-old/brd.md"]) assert.ok(!existsSync(path.join(root, "_docs", f)), f);
    assert.ok(!r.written.some((w) => w.includes("FEAT-gone")));

    const brd = await readFile(path.join(root, "_docs/application/brd.md"), "utf8");
    assert.match(brd, /## 8\. Document map/);
    assert.match(brd, /\*\*\[Sales\]\([^)]*\)\*\*: \[BRD\]\(\.\.\/modules\/MOD-sales\/brd\.md\) · \[TDD\]/);
    assert.match(brd, /  - \[Place an order\]\([^)]*\) _workflow_: \[BRD\]\(\.\.\/modules\/MOD-sales\/features\/FEAT-place-order\/brd\.md\)/);
    assert.doesNotMatch(brd, /Gone feature|\[Old\]/);

    const mod = await readFile(path.join(root, "_docs/modules/MOD-sales/tdd.md"), "utf8");
    assert.match(mod, /\| \*\*Areas of the code\*\* \| \[Cart\][^|]*\[Orders\]/);
    assert.match(mod, /\| \*\*Runs in\*\* \| \[api\][^|]*\[web\]/);
    assert.match(mod, /\| uses \| \[Billing\]\([^)]*\) \| calls POST \/api\/invoices \|/);
    assert.match(mod, /#### POST \/api\/orders/);

    // workflow: the full TDD (APIs in detail, data with fields); read: the short one
    const full = await readFile(path.join(root, "_docs/modules/MOD-sales/features/FEAT-place-order/tdd.md"), "utf8");
    assert.match(full, /## 2\. APIs/);
    assert.match(full, /`201` Created/);
    assert.match(full, /\| `total` \| `number` \|/);
    assert.match(full, /\| \*\*Kind\*\* \| workflow/);
    assert.match(full, /\| \*\*Module\*\* \| \[Sales\][^|]*\(area \[Orders\]/);
    const short = await readFile(path.join(root, "_docs/modules/MOD-sales/features/FEAT-view-orders/tdd.md"), "utf8");
    assert.doesNotMatch(short, /## 2\. APIs/);
    assert.match(short, /\| \[GET \/api\/orders\]/);

    const svc = await readFile(path.join(root, "_docs/services/SVC-api/tdd.md"), "utf8");
    assert.match(svc, /\[POST \/api\/orders\]/);
    assert.doesNotMatch(svc, /\[Checkout\]/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a feature that moves to another module moves its documents", async () => {
  const { root, store, manifest } = await kb();
  try {
    await generateDocs({ store, manifest, only: ["brd-feature"] });
    const p = path.join(root, "functional/features/FEAT-view-orders.md");
    await writeFile(p, (await readFile(p, "utf8")).replace("part_of: [MOD-orders]", "part_of: [MOD-billing]"));
    const r = await generateDocs({ store, manifest, only: ["brd-feature"] });
    assert.ok(r.removed.includes("_docs/modules/MOD-sales/features/FEAT-view-orders/brd.md"));
    assert.ok(existsSync(path.join(root, "_docs/modules/MOD-billing/features/FEAT-view-orders/brd.md")));
    assert.ok(!existsSync(path.join(root, "_docs/modules/MOD-sales/features/FEAT-view-orders")), "empty folder removed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("template options: out without each, top, current, kbx:if", () => {
  assert.deepEqual(parseTemplate("---\nout: application/brd.md\ncurrent: true\n---\n# x").meta, { out: "application/brd.md", current: true });
  assert.throws(() => parseTemplate("---\nout: a/{id}.md\n---\n"), /need each/);
  assert.throws(() => parseTemplate("---\neach: Feature\ntop: true\n---\n"), /only with each: Module/);
  const n = (kind) => ({ fm: { attrs: kind ? { kind } : {} } });
  const get = (x, k) => x.fm.attrs[k.split(".")[1]];
  const t = "a\n<!-- kbx:if attrs.kind = read | - -->\nshort\n<!-- kbx:end -->\n<!-- kbx:if attrs.kind != read | - -->\nfull\n<!-- kbx:end -->\nz";
  assert.equal(applyConditions(t, n("read"), get), "a\nshort\nz");
  assert.equal(applyConditions(t, n(undefined), get), "a\nshort\nz");
  assert.equal(applyConditions(t, n("workflow"), get), "a\nfull\nz");
});

test("Graph: top modules, the module and service of a node", () => {
  const node = (id, type, edges = {}, extra = {}) => ({ fm: { id, type, title: id, status: "draft", attrs: {}, tags: [], edges, evidence: { code: [] }, ...extra }, body: "" });
  const g = new Graph([
    node("M", "Module"),
    node("A", "Module", { part_of: ["M"] }),
    node("F", "Feature"),
    node("P", "Page", { part_of: ["A"], implements: ["F"] }, { evidence: { code: ["apps/web/p.tsx#L1"] } }),
    node("S1", "Service", {}, { attrs: { repoPath: "apps" } }),
    node("S2", "Service", {}, { attrs: { repoPath: "apps/web" } }),
  ]);
  assert.deepEqual(g.select({ type: "Module", top: true }).map((n) => n.fm.id), ["M"]);
  assert.equal(g.topModuleOf(g.byId.get("F")).fm.id, "M");
  assert.equal(g.serviceOf(g.byId.get("P")).fm.id, "S2");
});
