import mongoose, { Schema } from "mongoose";

const OrderSchema = new Schema({
  customerEmail: { type: String, required: true },
  items: [{ sku: String, qty: Number, price: Number }],
  total: Number,
  status: { type: String, enum: ["pending", "paid", "shipped", "cancelled"] },
  createdAt: Date,
});

export const Order = mongoose.model("Order", OrderSchema);
