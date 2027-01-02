// The stack-neutral data model and API contract from the code (build 6). Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deriveDrafts, scanRepo } from "../dist/index.js";

const INCLUDE = ["**/*.{ts,tsx,js,jsx,mjs,cjs,py,java}"];
const EXCLUDE = ["**/node_modules/**", "**/kb/**", "**/.kbx/**"];

test("Mongoose, SQLAlchemy and JPA: required, keys, references, lists and defaults in neutral words; contracts with bodies", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-model-"));
  const files = {
    "package.json": JSON.stringify({ name: "shop", dependencies: { express: "4", mongoose: "8" } }),
    "src/models/order.ts": `import mongoose, { Schema } from "mongoose";
const OrderSchema = new Schema({
  customerEmail: { type: String, required: true },
  code: { type: String, unique: true },
  customer: { type: Schema.Types.ObjectId, ref: "Customer", required: [true, "a customer"] },
  items: [{ sku: String, qty: Number }],
  tags: [String],
  status: { type: String, enum: ["pending", "paid"], default: "pending" },
  createdAt: Date,
});
export const Order = mongoose.model("Order", OrderSchema);
`,
    "src/models/customer.ts": `import mongoose from "mongoose";
const CustomerSchema = new mongoose.Schema({ name: String });
export const Customer = mongoose.model("Customer", CustomerSchema);
`,
    "src/routes/orders.ts": `import { Router } from "express";
import { Order } from "../models/order";
const r = Router();
r.get("/api/orders", async (req, res) => { res.json(await Order.find()); });
r.get("/api/orders/:id", async (req, res) => { const o = await Order.findById(req.params.id); if (!o) return res.status(404).end(); res.json(o); });
r.post("/api/orders", requireRole("clerk"), async (req, res) => { const o = await Order.create({ ...req.body }); res.status(201).json(o); });
export default r;
`,
    "billing/main.py": `from sqlalchemy import Column, Integer, Numeric, String, ForeignKey
from sqlalchemy.orm import declarative_base
Base = declarative_base()

class Invoice(Base):
    __tablename__ = "invoices"
    id = Column(Integer, primary_key=True)
    order_id = Column(String, ForeignKey("orders.id"), nullable=False)
    amount = Column(Numeric)
    status = Column(String, default="open")
`,
    "inventory/StockItem.java": `package com.acme;
import jakarta.persistence.*;
@Entity
public class StockItem {
    @Id private String sku;
    private int onHand;
    @Column(nullable = false, unique = true) private String barcode;
    @ManyToOne private Warehouse warehouse;
    private String note;
}
`,
  };
  try {
    for (const [f, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, f)), { recursive: true });
      await writeFile(path.join(root, f), text);
    }
    const drafts = deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE }));
    const field = (id, name) => drafts.get(id).attrs.model.fields.find((f) => f.name === name);

    // Mongoose
    const order = drafts.get("ENT-order").attrs;
    assert.equal(order.model.implicitKey, "_id");
    assert.deepEqual(field("ENT-order", "customerEmail"), { name: "customerEmail", type: "string", required: true });
    assert.deepEqual(field("ENT-order", "code"), { name: "code", type: "string", required: false, key: "unique" });
    assert.deepEqual(field("ENT-order", "customer"), { name: "customer", type: "reference", required: true, ref: "ENT-customer" });
    assert.deepEqual(field("ENT-order", "items"), { name: "items", type: "list", required: false, of: [{ name: "sku", type: "string", required: false }, { name: "qty", type: "number", required: false }] });
    assert.deepEqual(field("ENT-order", "tags").of, [{ name: "item", type: "string", required: false }]);
    assert.deepEqual(field("ENT-order", "status"), { name: "status", type: "enum", required: false, values: ["pending", "paid"], default: "pending" });
    assert.equal(field("ENT-order", "createdAt").type, "datetime");
    assert.equal(order.asBuilt.framework, "mongoose");
    assert.equal(order.asBuilt.types.createdAt, "Date");

    // SQLAlchemy
    assert.deepEqual(drafts.get("ENT-invoice").attrs.model.key, ["id"]);
    assert.deepEqual(field("ENT-invoice", "order_id"), { name: "order_id", type: "reference", required: true, ref: "ENT-order" });
    assert.deepEqual(field("ENT-invoice", "amount"), { name: "amount", type: "decimal", required: false });
    assert.equal(field("ENT-invoice", "status").default, "open");

    // JPA
    assert.deepEqual(drafts.get("ENT-stock-item").attrs.model.key, ["sku"]);
    assert.equal(field("ENT-stock-item", "onHand").required, true);
    assert.equal(field("ENT-stock-item", "barcode").key, "unique");
    assert.equal(field("ENT-stock-item", "barcode").required, true);
    assert.deepEqual(field("ENT-stock-item", "warehouse"), { name: "warehouse", type: "reference", required: false, ref: "Warehouse" });
    assert.equal(field("ENT-stock-item", "note").required, false);

    // contracts: what a success answer carries, the access refusals, no code in access
    const list = drafts.get("API-get-api-orders").attrs.contract;
    assert.deepEqual(list.responses.find((r) => r.status === 200).body, { ref: "ENT-order", list: true });
    const one = drafts.get("API-get-api-orders-by-id").attrs.contract;
    assert.deepEqual(one.responses.map((r) => [r.status, r.seen, r.body?.ref ?? null]), [[200, true, "ENT-order"], [404, true, null]]);
    const post = drafts.get("API-post-api-orders").attrs.contract;
    assert.deepEqual(post.access, ["clerk"]);
    assert.deepEqual(post.request.body, { passThrough: true, ref: "ENT-order" });
    assert.deepEqual(post.responses.map((r) => [r.status, r.seen]), [[201, true], [401, false], [403, false]]);
    assert.deepEqual(post.responses[0].body, { ref: "ENT-order" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
