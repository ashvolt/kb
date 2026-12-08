const db = require("../db/pool");

async function list(status) {
  const { rows } = await db.query("SELECT id, customer_email, quantity, note, status FROM orders WHERE ($1::text IS NULL OR status = $1) ORDER BY id DESC", [status ?? null]);
  return rows;
}

async function get(id) {
  const { rows } = await db.query("SELECT * FROM orders WHERE id = $1", [id]);
  return rows[0];
}

async function create({ customerEmail, quantity, note }) {
  const { rows } = await db.query(
    "INSERT INTO orders (customer_email, quantity, note, status) VALUES ($1, $2, $3, 'pending') RETURNING *",
    [customerEmail, quantity, note],
  );
  return rows[0];
}

async function cancel(id) {
  await db.query("UPDATE orders SET status = 'cancelled' WHERE id = $1", [id]);
}

module.exports = { list, get, create, cancel };
