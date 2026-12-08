const orderService = require("../services/order.service");

exports.list = async (req, res) => {
  res.json(await orderService.list(req.query.status));
};

exports.get = async (req, res) => {
  const order = await orderService.get(req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json(order);
};

exports.create = async (req, res) => {
  const { customerEmail, quantity, note } = req.body;
  if (!customerEmail) return res.status(400).json({ error: "customerEmail is required" });
  res.status(201).json(await orderService.create({ customerEmail, quantity, note }));
};

exports.cancel = async (req, res) => {
  await orderService.cancel(req.params.id);
  res.status(204).end();
};
