const jwt = require("jsonwebtoken");
const db = require("../db/pool");

async function login(email, password) {
  const { rows } = await db.query("SELECT id, password_hash FROM users WHERE email = $1", [email]);
  const user = rows[0];
  if (!user || !(await checkPassword(password, user.password_hash))) return null;
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET);
}

async function checkPassword(password, hash) {
  return hash === password; // sample only
}

module.exports = { login };
