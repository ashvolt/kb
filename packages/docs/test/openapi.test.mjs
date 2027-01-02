// OpenAPI 3.1 from the KB, and comparison with a file the team keeps. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildModelSchema, buildOpenApi, compareOpenApi, fieldSchema, openApiPath, parseOpenApi } from "../dist/index.js";

const node = (id, type, title, attrs = {}, edges = {}, status = "draft") => ({
  fm: { id, type, title, status, attrs, edges, evidence: { code: [], runtime: [], sources: [] } },
  body: `# ${title}\n`,
  path: `x/${id}.md`,
});

const NODES = [
  node("PRD-shop", "Product", "Shop"),
  node("MOD-orders", "Module", "Orders"),
  node("ROLE-admin", "Role", "admin"),
  node(
    "API-post-api-orders",
    "Endpoint",
    "POST /api/orders",
    {
      method: "POST",
      path: "/api/orders",
      request: { body: ["customerEmail", "quantity", "note", "coupon"] },
      responses: [201],
      validation: [
        { field: "customerEmail", rule: "required", in: "body", source: "express-validator", status: "400" },
        { field: "customerEmail", rule: "email", in: "body", source: "express-validator", message: "Enter a valid email" },
        { field: "quantity", rule: "required", source: "zod" },
        { field: "quantity", rule: "integer", source: "zod" },
        { field: "quantity", rule: "min", value: "1", source: "zod" },
        { field: "quantity", rule: "max", value: "100", source: "zod", message: "1 to 100" },
        { field: "note", rule: "maxLength", value: "200", source: "zod" },
        { field: "status", rule: "in", value: "new, shipped", in: "query", source: "joi" },
      ],
    },
    { part_of: ["MOD-orders"], writes: ["ENT-order"] },
  ),
  node("API-get-api-orders-by-id", "Endpoint", "GET /api/orders/:param", { method: "GET", path: "/api/orders/:param", rawPath: "/api/orders/:id", auth: ["requireRole('admin')"] }, { guarded_by: ["ROLE-admin"], reads: ["ENT-order"] }),
  node("API-any-stripe", "Endpoint", "ANY /api/stripe", { method: "ANY", path: "/api/stripe" }),
  node("API-old", "Endpoint", "GET /api/old", { method: "GET", path: "/api/old" }, {}, "deprecated"),
  node("ENT-order", "Entity", "Order", { fields: [{ name: "id", type: "SERIAL", required: true }, { name: "quantity", type: "INTEGER", required: true }, { name: "note", type: "VARCHAR(200)" }, { name: "created_at", type: "TIMESTAMPTZ" }] }),
];

test("openapi: operations from endpoints; body and parameters from the server's checks; entities as schemas", () => {
  const { doc, skipped } = buildOpenApi(NODES, { product: "shop", view: "as-is" });
  assert.equal(doc.openapi, "3.1.0");
  assert.equal(doc.info.title, "Shop");
  assert.deepEqual(Object.keys(doc.paths), ["/api/orders", "/api/orders/{id}"], "deprecated and ANY left out");
  assert.deepEqual(skipped, ["API-any-stripe: method ANY"]);

  const post = doc.paths["/api/orders"].post;
  assert.equal(post.operationId, "API-post-api-orders");
  assert.deepEqual(post.tags, ["Orders"]);
  const body = post.requestBody.content["application/json"].schema;
  assert.deepEqual(body.required, ["customerEmail", "quantity"]);
  assert.deepEqual(body.properties.customerEmail, { type: "string", format: "email", description: "Messages: “Enter a valid email”" });
  assert.deepEqual(body.properties.quantity, { type: "integer", minimum: 1, maximum: 100, description: "Messages: “1 to 100”" });
  assert.deepEqual(body.properties.note, { maxLength: 200, type: "string" });
  assert.deepEqual(body.properties.coupon, { type: "string" }, "read by the handler, not checked");
  assert.deepEqual(post.parameters, [{ name: "status", in: "query", required: false, schema: { enum: ["new", "shipped"], type: "string" } }]);
  assert.deepEqual(Object.keys(post.responses), ["201", "400"]);
  assert.equal(post.responses["400"].description, "Bad request: a check failed");
  assert.deepEqual(post["x-kbx-data"], ["writes Order"]);

  const get = doc.paths["/api/orders/{id}"].get;
  assert.deepEqual(get.parameters, [{ name: "id", in: "path", required: true, schema: { type: "string" } }]);
  assert.equal(get.requestBody, undefined);
  // the handler writes no answer; the access check's refusals are listed as not written in the handler
  assert.deepEqual(Object.keys(get.responses), ["401", "403"]);
  assert.match(get.responses["403"].description, /not written in the handler/);
  assert.deepEqual(get["x-kbx-access"], ["admin"]);
  assert.deepEqual(get["x-kbx-roles"], ["admin"]);

  // the data model as JSON Schema 2020-12, no framework types
  const ms = buildModelSchema(NODES, "Shop");
  assert.equal(ms.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.deepEqual(ms.$defs.Order.properties.note, { type: "string", maxLength: 200 });
  assert.ok(!JSON.stringify(ms).includes("TIMESTAMPTZ"));

  assert.deepEqual(doc.components.schemas.Order, {
    type: "object",
    properties: { id: { type: "integer" }, quantity: { type: "integer" }, note: { type: "string", maxLength: 200 }, created_at: { type: "string", format: "date-time" } },
    required: ["id", "quantity"],
    "x-kbx-id": "ENT-order",
  });
});

test("openapi helpers: route templates and plain field rules", () => {
  assert.equal(openApiPath("/users/:userId/orders/:id"), "/users/{userId}/orders/{id}");
  assert.equal(openApiPath("/files/*"), "/files/{path}");
  assert.deepEqual(fieldSchema([{ field: "age", rule: "min", value: "18" }]), { minimum: 18, type: "number" });
  assert.deepEqual(fieldSchema([{ field: "id", rule: "uuid" }]), { type: "string", format: "uuid" });
});

test("compare with a team's Swagger 2 / OpenAPI file: missing operations both ways, required fields the server does not check", () => {
  const { doc } = buildOpenApi(NODES, { product: "shop", view: "as-is" });
  const swagger = parseOpenApi(`
swagger: "2.0"
basePath: /api
paths:
  /orders:
    post:
      parameters:
        - in: body
          name: body
          schema: { $ref: "#/definitions/NewOrder" }
  /reports/monthly:
    get: {}
definitions:
  NewOrder:
    required: [customerEmail, deliveryDate]
`);
  const c = compareOpenApi(doc, swagger);
  assert.deepEqual(c.onlyFile, ["GET /api/reports/monthly"]);
  assert.deepEqual(c.onlyKb, ["GET /api/orders/{}"]);
  assert.deepEqual(c.differences, [
    "POST /api/orders: required in the file, but the server does not check deliveryDate",
    "POST /api/orders: the server requires quantity, the file does not",
  ]);
  // identical documents match
  const same = compareOpenApi(doc, parseOpenApi(JSON.stringify(doc)));
  assert.deepEqual(same, { onlyKb: [], onlyFile: [], differences: [] });
});
