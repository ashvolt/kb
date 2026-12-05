import mongoose from "mongoose";

const UserSchema = new mongoose.Schema({
  email: String,
  name: String,
  role: { type: String, enum: ["admin", "manager", "customer"] },
});

export const User = mongoose.model("User", UserSchema);
