// While kbx changes nothing in the app, which changing requests still go through: logging in, keeping the login, reading with a POST.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mayPass } from "../dist/index.js";

const A = "https://app.example.com";
const pass = (method, p, body, o = {}) => mayPass(method, A + p, body, o);

test("logging in and keeping the login, with the app's own backend too, go through", () => {
  for (const p of ["/api/auth/exchange", "/api/token", "/connect/token", "/api/session", "/signin-oidc", "/api/account/authenticate", "/oauth2/token", "/.auth/refresh", "/api/auth/refresh", "/login"]) assert.ok(pass("POST", p), p);
  assert.ok(mayPass("POST", "https://login.microsoftonline.com/common/oauth2/v2.0/token", "", {}));
});

test("POSTs that read go through; GraphQL queries yes, mutations no", () => {
  for (const p of ["/api/orders/search", "/api/orders/list", "/api/Orders/GetOrders", "/api/query", "/api/reports/count"]) assert.ok(pass("POST", p), p);
  assert.ok(pass("POST", "/graphql", '{"query":"query Orders { orders { id } }"}'));
  assert.ok(pass("POST", "/graphql", '{"query":"{ orders { id } }"}'));
  assert.ok(!pass("POST", "/graphql", '{"query":"mutation Del { deleteOrder(id: 1) }"}'));
  assert.ok(!pass("POST", "/graphql", ""));
});

test("changing requests are still blocked, unless the person allowed them", () => {
  for (const [m, p] of [["POST", "/api/orders"], ["PUT", "/api/orders/1"], ["DELETE", "/api/orders/1"], ["POST", "/api/orders/1/send"], ["POST", "/api/target"], ["POST", "/api/getaway"]]) assert.ok(!pass(m, p), `${m} ${p}`);
  assert.ok(pass("POST", "/api/bootstrap", null, { allowPosts: ["/api/bootstrap"] }));
  assert.ok(pass("POST", "/api/v2/me/sync", null, { allowPosts: ["/api/*/me/**"] }));
  assert.ok(pass("GET", "/api/orders"));
});
