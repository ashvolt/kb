import { Router } from "express";
import { Order } from "../models/order";
import { requireRole } from "../auth";

const router = Router();

router.get("/", async (req, res) => {
  const { status } = req.query;
  res.json(await Order.find(status ? { status } : {}));
});

router.get("/:id", async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).end();
  res.json(order);
});

router.post("/", async (req, res) => {
  if (!req.body.items?.length) return res.status(400).json({ error: "Order needs at least one item" });
  res.status(201).json(await Order.create({ ...req.body, status: "pending" }));
});

router.delete("/:id", requireRole("admin"), async (req, res) => {
  await Order.findByIdAndDelete(req.params.id);
  res.status(204).end();
});

router.get("/export/csv", requireRole("manager"), async (_req, res) => {
  const rows = await Order.find();
  res.type("text/csv").send(rows.map((o) => `${o.id},${o.customerEmail},${o.total}`).join("\n"));
});

export default router;
