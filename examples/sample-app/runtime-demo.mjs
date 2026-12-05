// A dependency-free, runnable stand-in for the sample app, so `kbx discover --plugin runtime`
// has something to crawl. Pages mirror frontend/src (same routes, calls and buttons). It also
// has a /reports page that exists only at runtime (menu-driven, not in the React router),
// which static discovery cannot see.
//
//   node runtime-demo.mjs            # http://localhost:5179
import http from "node:http";

const PORT = Number(process.env.PORT ?? 5179);
let orders = [
  { id: 1, customerEmail: "ana@example.com", total: 120, status: "pending" },
  { id: 2, customerEmail: "bo@example.com", total: 75, status: "shipped" },
];
const users = [
  { id: "u1", email: "ana@example.com", role: "staff" },
  { id: "u2", email: "bo@example.com", role: "admin" },
];

const layout = (title, body, script = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title} · Sample App</title>
<style>body{font-family:system-ui;margin:0}nav{background:#223;padding:10px}nav a{color:#fff;margin-right:14px}main{padding:16px}table{border-collapse:collapse}td{border:1px solid #ccc;padding:4px 8px}</style>
</head><body><nav><a href="/orders">Orders</a><a href="/admin/users">Users</a><a href="/reports">Reports</a></nav><main>${body}</main>
<script>${script}</script></body></html>`;

const pages = {
  "/": () => layout("Home", `<h1>Welcome</h1><p>Pick a section.</p>`),
  "/orders": () =>
    layout(
      "Orders",
      `<h1>Orders</h1>
<select id="status"><option value="">All</option><option value="pending">Pending</option><option value="shipped">Shipped</option></select>
<button id="export">Export CSV</button>
<table><tbody id="rows"></tbody></table>
<form id="new-order" aria-label="New order"><input name="customerEmail" type="email" placeholder="Customer email" required><button type="submit">Create order</button></form>`,
      `const load = () => fetch('/api/orders?status=' + document.getElementById('status').value).then(r => r.json()).then(os => {
  document.getElementById('rows').innerHTML = os.map(o => '<tr><td><a href="/orders/' + o.id + '">' + o.id + '</a></td><td>' + o.total + '</td><td>' + o.status + '</td></tr>').join('');
});
load();
document.getElementById('status').onchange = load;
document.getElementById('export').onclick = () => window.open('/api/orders/export/csv');
document.getElementById('new-order').onsubmit = (e) => { e.preventDefault();
  fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customerEmail: e.target.customerEmail.value, items: [] }) }).then(load); };`,
    ),
  "/orders/:id": (id) =>
    layout(
      "Order",
      `<h1 id="h">Loading…</h1><p id="st"></p><button id="cancel">Cancel order</button>`,
      `fetch('/api/orders/${id}').then(r => r.json()).then(o => { document.getElementById('h').textContent = 'Order ' + o.id; document.getElementById('st').textContent = 'Status: ' + o.status; });
document.getElementById('cancel').onclick = () => fetch('/api/orders/${id}', { method: 'DELETE' });`,
    ),
  "/admin/users": () =>
    layout(
      "Users",
      `<h1>Users</h1><ul id="list"></ul>`,
      `fetch('/api/users').then(r => r.json()).then(us => {
  const ul = document.getElementById('list');
  for (const u of us) { const li = document.createElement('li'); li.textContent = u.email + ' ';
    const b = document.createElement('button'); b.textContent = 'Make manager'; b.onclick = () => fetch('/api/users/' + u.id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"role":"manager"}' });
    li.append(b); ul.append(li); }
});`,
    ),
  "/reports": () =>
    layout("Reports", `<h1>Reports</h1><pre id="out"></pre>`, `fetch('/api/reports/summary').then(r => r.json()).then(s => document.getElementById('out').textContent = JSON.stringify(s, null, 2));`),
};

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    const u = new URL(req.url, `http://${req.headers.host}`);
    const p = u.pathname;
    let m;
    if (p === "/health") return json(res, 200, { ok: true });
    if (p === "/api/orders" && req.method === "GET") return json(res, 200, orders.filter((o) => !u.searchParams.get("status") || o.status === u.searchParams.get("status")));
    if (p === "/api/orders" && req.method === "POST") {
      let b = "";
      req.on("data", (d) => (b += d)).on("end", () => {
        const o = { id: orders.length + 1, total: 0, status: "pending", ...JSON.parse(b || "{}") };
        orders = [o, ...orders];
        json(res, 201, o);
      });
      return;
    }
    if (p === "/api/orders/export/csv") {
      res.writeHead(200, { "content-type": "text/csv" });
      return res.end("id,total,status\n" + orders.map((o) => `${o.id},${o.total},${o.status}`).join("\n"));
    }
    if ((m = p.match(/^\/api\/orders\/(\d+)$/))) {
      const o = orders.find((x) => x.id === Number(m[1]));
      if (req.method === "DELETE") return json(res, 403, { error: "admin only" });
      return o ? json(res, 200, o) : json(res, 404, { error: "not found" });
    }
    if (p === "/api/users") return json(res, 200, users);
    if (p.startsWith("/api/users/")) return json(res, 200, { ok: true });
    if (p === "/api/reports/summary") return json(res, 200, { orders: orders.length, revenue: orders.reduce((s, o) => s + o.total, 0) });

    if ((m = p.match(/^\/orders\/(\d+)$/))) return html(res, pages["/orders/:id"](m[1]));
    if (pages[p]) return html(res, pages[p]());
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  })
  .listen(PORT, "127.0.0.1", () => console.log(`sample app (runtime demo) on http://localhost:${PORT}`));

function html(res, body) {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(body);
}
