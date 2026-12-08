const express = require("express");
const { z } = require("zod");
const userService = require("../services/user.service");
const { validate } = require("../middleware/validate");

const router = express.Router();

const loginSchema = z.object({
  email: z.string().email({ message: "Enter a valid email" }),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

router.post("/login", validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const token = await userService.login(email, password);
  if (!token) return res.status(401).json({ error: "Wrong email or password" });
  res.json({ token });
});

module.exports = router;
