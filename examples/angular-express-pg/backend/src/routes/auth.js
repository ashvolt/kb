const express = require("express");
const userService = require("../services/user.service");

const router = express.Router();

router.post("/login", async (req, res) => {
  const { email, password } = req.body;
  const token = await userService.login(email, password);
  if (!token) return res.status(401).json({ error: "Wrong email or password" });
  res.json({ token });
});

module.exports = router;
