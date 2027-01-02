// Data layer: SQL tables and columns, the database, and what the server checks before it writes. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deriveDrafts, scanRepo } from "../dist/index.js";
import { renderDetails } from "../dist/static/render.js";
import { ddlEntities, sqlOps } from "../dist/static/extractors/sql.js";
import { expressValidatorRules, handlerChecks, schemaRules } from "../dist/static/extractors/validation.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const examples = path.resolve(here, "../../../examples");
const INCLUDE = ["**/*.{ts,tsx,js,jsx,mjs,cjs,py,java}"];
const EXCLUDE = ["**/node_modules/**", "**/kb/**", "**/.kbx/**"];

async function repo(files) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-data-"));
  for (const [f, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), text);
  }
  return root;
}

const ofType = (drafts, type) => [...drafts.values()].filter((d) => d.type === type);
const rule = (rules, field, r) => rules.find((x) => x.field === field && x.rule === r);

test("sql: tables and columns of each statement", () => {
  assert.deepEqual(sqlOps("INSERT INTO orders (customer_email, quantity) VALUES ($1, $2) RETURNING *"), [{ table: "orders", op: "write", columns: ["customer_email", "quantity"] }]);
  assert.deepEqual(sqlOps("UPDATE public.orders SET status = 'x', note = $2 WHERE id = $1"), [{ table: "orders", op: "write", columns: ["status", "note"] }]);
  assert.deepEqual(sqlOps("DELETE FROM orders WHERE id = $1"), [{ table: "orders", op: "write", columns: [] }]);
  const join = sqlOps("SELECT o.id, u.email AS who FROM orders o JOIN users u ON u.id = o.user_id");
  assert.deepEqual(join.map((o) => `${o.op} ${o.table}`), ["read orders", "read users"]);
  assert.deepEqual(join[0].columns, ["id", "email"]);
  // a CTE is not a table; the sub-select inside it is
  const cte = sqlOps("WITH recent AS (SELECT * FROM orders WHERE created_at > now() - interval '1 day') SELECT * FROM recent");
  assert.deepEqual(cte.map((o) => o.table), ["orders"]);
});

test("sql: CREATE TABLE and ALTER TABLE give columns with types, keys, references, defaults, checks", () => {
  const [users, orders, added] = ddlEntities(
    "db/schema.sql",
    `CREATE TABLE IF NOT EXISTS "users" (id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE);
     -- orders belong to users
     CREATE TABLE orders (
       id BIGSERIAL,
       user_id INTEGER NOT NULL REFERENCES users (id),
       total NUMERIC(10, 2) CHECK (total >= 0),
       status VARCHAR(20) DEFAULT 'pending',
       PRIMARY KEY (id)
     );
     ALTER TABLE orders ADD COLUMN shipped_at TIMESTAMPTZ;`,
  );
  assert.equal(users.table, "users");
  assert.deepEqual(users.fields[1], { name: "email", type: "TEXT", required: true, key: "unique" });
  const col = (n) => orders.fields.find((f) => f.name === n);
  assert.equal(col("id").key, "primary");
  assert.equal(col("user_id").references, "users.id");
  assert.equal(col("total").type, "NUMERIC(10, 2)");
  assert.equal(col("total").check, "total >= 0");
  assert.equal(col("status").default, "'pending'");
  assert.equal(orders.loc.line, 3);
  assert.deepEqual([added.name, added.fields[0].name], ["orders", "shipped_at"]);
});

test("validation: express-validator chains, Joi / Zod / Yup schemas, checks in the handler", () => {
  const ev = expressValidatorRules(`body('email').isEmail().withMessage('Bad email'), body('age').optional().isInt({ min: 18 }), param('id').isUUID()`);
  assert.equal(rule(ev, "email", "required").source, "express-validator");
  assert.equal(rule(ev, "email", "email").message, "Bad email");
  assert.equal(rule(ev, "age", "required"), undefined, "optional() means not required");
  assert.equal(rule(ev, "age", "min").value, "18");
  assert.equal(rule(ev, "id", "uuid").in, "params");

  const joi = schemaRules("joi", [["email", "Joi.string().email().required()"], ["role", "Joi.string().valid('admin', 'user')"]]);
  assert.ok(rule(joi, "email", "required") && rule(joi, "email", "email"));
  assert.equal(rule(joi, "role", "required"), undefined, "Joi fields are optional unless .required()");
  assert.equal(rule(joi, "role", "oneOf").value, "admin, user");

  const zod = schemaRules("zod", [["name", 'z.string().min(2, "Too short")'], ["nick", "z.string().optional()"], ["kind", 'z.enum(["a", "b"])']]);
  assert.ok(rule(zod, "name", "required"), "Zod fields are required unless .optional()");
  assert.equal(rule(zod, "name", "minLength").message, "Too short");
  assert.equal(rule(zod, "nick", "required"), undefined);
  assert.equal(rule(zod, "kind", "oneOf").value, "a, b");

  const yup = schemaRules("yup", [["email", 'yup.string().email().required("Email please")']]);
  assert.equal(rule(yup, "email", "required").message, "Email please");

  const hc = handlerChecks(`
    if (!req.body.title) return res.status(422).json({ message: "Title is required" });
    const user = await find(id);
    if (!user) return res.status(404).json({ error: "Not found" });`);
  assert.deepEqual(hc, [{ field: "title", rule: "required", message: "Title is required", status: "422", in: "body", source: "handler" }]);
});

test("angular + express + pg: click -> endpoint -> SQL -> table columns; server checks; the database", async () => {
  const r = await scanRepo({ repo: path.join(examples, "angular-express-pg"), include: INCLUDE, exclude: EXCLUDE });
  const drafts = deriveDrafts(r);

  // the database the code connects to: env var names, never values
  const db = drafts.get("INT-postgresql-database");
  assert.ok(db, "PostgreSQL database integration");
  assert.deepEqual(db.attrs, { kind: "database", engine: "PostgreSQL", client: "pg", env: ["DATABASE_URL"] });

  // tables from the migration become the entities, with their columns
  const order = drafts.get("ENT-order");
  assert.equal(order.attrs.table, "orders");
  assert.equal(order.attrs.store, "PostgreSQL database");
  assert.deepEqual(order.edges.depends_on, ["INT-postgresql-database"]);
  const qty = order.attrs.fields.find((f) => f.name === "quantity");
  assert.deepEqual(qty, { name: "quantity", type: "INTEGER", required: true, check: "quantity BETWEEN 1 AND 100" });
  assert.ok(drafts.get("ENT-user"), "users table");

  // POST /api/orders writes these columns, through the service's SQL
  const post = drafts.get("API-post-api-orders");
  const write = post.attrs.dataAccess.find((a) => a.op === "write");
  assert.equal(write.entity, "orders");
  assert.equal(write.call, "db.query (SQL INSERT)");
  assert.deepEqual(write.columns, ["customer_email", "quantity", "note", "status"]);
  assert.deepEqual(post.edges.writes, ["ENT-order"]);
  assert.deepEqual(drafts.get("API-delete-api-orders-by-id").edges.writes, ["ENT-order"]);
  assert.deepEqual(drafts.get("API-post-api-auth-login").edges.reads, ["ENT-user"]);

  // what the server checks: express-validator middleware (via a constant) + the handler's own check
  const v = post.attrs.validation;
  assert.equal(rule(v, "customerEmail", "email").message, "Enter a valid email");
  assert.equal(rule(v, "customerEmail", "required").message, "customerEmail is required");
  assert.equal(rule(v, "customerEmail", "required").status, "400");
  assert.equal(rule(v, "quantity", "max").value, "100");
  assert.equal(rule(v, "note", "required"), undefined);
  // a Zod schema passed to a validate() middleware
  const login = drafts.get("API-post-api-auth-login").attrs.validation;
  assert.equal(rule(login, "password", "minLength").message, "Password must be at least 8 characters");
  assert.equal(rule(login, "password", "minLength").source, "zod");

  // readers see it in the page
  const md = renderDetails(post, drafts);
  assert.match(md, /\*\*Checked by the server\*\*/);
  assert.match(md, /\| customerEmail \| email \| Enter a valid email \|/);
  assert.match(md, /writes orders \(customer_email, quantity, note, status\) via `db\.query \(SQL INSERT\)`/);
  const omd = renderDetails(order, drafts);
  assert.match(omd, /- \*\*Table:\*\* `orders` in the PostgreSQL database/);
  assert.match(omd, /\| quantity \| integer \| yes \|  \|  \|  \| `INTEGER` check `quantity BETWEEN 1 AND 100` \|/);
  // the stack-neutral model: types in neutral words, keys, references to the entity; the code's words in asBuilt
  const m = order.attrs.model;
  assert.deepEqual(m.key, ["id"]);
  assert.deepEqual(m.fields.find((f) => f.name === "note"), { name: "note", type: "string", required: false, maxLength: 200 });
  assert.equal(m.fields.find((f) => f.name === "created_at").type, "datetime");
  assert.equal(order.attrs.asBuilt.types.quantity, "INTEGER");
  assert.ok(!JSON.stringify(m).includes("INTEGER"));
  assert.match(renderDetails(db, drafts), /DATABASE_URL/);
});

test("knex, Sequelize, inline handlers, Joi via import, undeclared tables", async () => {
  const root = await repo({
    "package.json": JSON.stringify({ name: "shop", dependencies: { express: "4", knex: "3", joi: "17" } }),
    "src/db.js": `const knex = require("knex");\nmodule.exports = knex({ client: "pg", connection: { host: process.env.PGHOST, password: process.env["PGPASSWORD"] } });\n`,
    "migrations/001.js": `exports.up = (knex) => knex.schema.createTable("products", (t) => {\n  t.increments("id");\n  t.string("name", 120).notNullable().unique();\n  t.integer("category_id").references("id").inTable("categories");\n  t.decimal("price").defaultTo(0);\n});\n`,
    "src/models/review.js": `const { DataTypes } = require("sequelize");\nmodule.exports = (sequelize) => sequelize.define("Review", {\n  id: { type: DataTypes.INTEGER, primaryKey: true },\n  stars: { type: DataTypes.INTEGER, allowNull: false, validate: { isIn: [[1, 2, 3, 4, 5]] } },\n  body: DataTypes.TEXT,\n}, { tableName: "reviews" });\n`,
    "src/schemas.js": `const Joi = require("joi");\nexports.productSchema = Joi.object({ name: Joi.string().max(120).required(), price: Joi.number().min(0) });\n`,
    "src/app.js": `const express = require("express");
const db = require("./db");
const { celebrate } = require("celebrate");
const { productSchema } = require("./schemas");
const app = express();
app.post("/api/products", celebrate({ body: productSchema }), async (req, res) => {
  const [row] = await db("products").insert({ name: req.body.name, price: req.body.price }).returning("*");
  res.status(201).json(row);
});
app.get("/api/products", async (req, res) => {
  res.json(await db("products").select("id", "name").where("price", ">", 0));
});
app.get("/api/audit", async (req, res) => {
  res.json(await db.raw("SELECT id, action FROM audit_log ORDER BY id DESC"));
});
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE });
    const drafts = deriveDrafts(r);
    const db = drafts.get("INT-postgresql-database");
    assert.deepEqual([db?.attrs.client, db?.attrs.env], ["knex", ["PGHOST", "PGPASSWORD"]]);

    const product = drafts.get("ENT-product");
    assert.equal(product.attrs.framework, "knex");
    const f = (n) => product.attrs.fields.find((x) => x.name === n);
    assert.deepEqual(f("id"), { name: "id", type: "increments", key: "primary", required: true });
    assert.deepEqual(f("name"), { name: "name", type: "string(120)", key: "unique", required: true });
    assert.equal(f("category_id").references, "categories.id");
    assert.equal(f("price").default, "0");

    const review = drafts.get("ENT-review");
    assert.equal(review.attrs.table, "reviews");
    assert.deepEqual(review.attrs.fields.find((x) => x.name === "stars"), { name: "stars", type: "INTEGER", required: true, check: "in (1, 2, 3, 4, 5)" });

    const post = drafts.get("API-post-api-products");
    assert.deepEqual(post.attrs.dataAccess.map((a) => [a.entity, a.op, a.call, a.columns]), [["products", "write", "knex insert", ["name", "price"]]]);
    assert.deepEqual(post.attrs.handlerChain, ["POST /api/products"]);
    assert.equal(rule(post.attrs.validation, "name", "maxLength").value, "120");
    assert.equal(rule(post.attrs.validation, "price", "required"), undefined);
    const list = drafts.get("API-get-api-products");
    assert.deepEqual(list.attrs.dataAccess.map((a) => [a.op, a.columns]), [["read", ["id", "name"]]]);
    assert.deepEqual(list.edges.reads, ["ENT-product"]);

    // a table only seen in a query is still a node, flagged as undeclared
    const audit = drafts.get("ENT-audit-log");
    assert.equal(audit?.attrs.declared, false);
    assert.deepEqual(drafts.get("API-get-api-audit").edges.reads, ["ENT-audit-log"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("nestjs: class-validator DTOs become endpoint validation; TypeORM query builders and managers", async () => {
  const root = await repo({
    "src/orders/dto/create-order.dto.ts": `import { IsEmail, IsInt, IsOptional, IsString, Length, Max, Min, IsIn } from "class-validator";
export class CreateOrderDto {
  @IsEmail({}, { message: "email is invalid" })
  email: string;
  @IsInt()
  @Min(1)
  @Max(5)
  quantity: number;
  @IsOptional()
  @IsString()
  @Length(0, 200)
  note?: string;
  @IsIn(["standard", "express"])
  shipping: string;
}
`,
    "src/orders/dto/index.ts": `export * from "./create-order.dto";\n`,
    "src/orders/order.entity.ts": `import { Entity, PrimaryGeneratedColumn, Column } from "typeorm";
@Entity()
export class Order {
  @PrimaryGeneratedColumn() id: number;
  @Column() email: string;
}
`,
    "src/orders/orders.service.ts": `import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, DataSource, getRepository } from "typeorm";
import { Order } from "./order.entity";
@Injectable()
export class OrdersService {
  constructor(@InjectRepository(Order) private readonly orderRepository: Repository<Order>, private dataSource: DataSource) {}
  list() {
    return this.orderRepository.createQueryBuilder("o").where("o.email = :e", { e: 1 }).getMany();
  }
  create(dto) {
    return this.dataSource.manager.save(Order, dto);
  }
  async one(id) {
    const qb = await getRepository(Order)
      .createQueryBuilder("o");
    qb.where("o.id = :id", { id });
    return qb.getOne();
  }
  wipe(id) {
    return this.dataSource.createQueryBuilder().delete().from(Order).where("id = :id", { id }).execute();
  }
}
`,
    "src/orders/orders.controller.ts": `import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from "@nestjs/common";
import { CreateOrderDto } from "./dto";
import { OrdersService } from "./orders.service";
@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get()
  list() { return this.orders.list(); }
  @Post()
  create(@Body() dto: CreateOrderDto) { return this.orders.create(dto); }
  @Put(":id")
  update(@Param("id") id: string, @Body("order") dto: CreateOrderDto) { return this.orders.one(id); }
  @Delete(":id")
  remove(@Param("id", ParseIntPipe) id: number) { return this.orders.wipe(id); }
}
`,
  });
  try {
    const drafts = deriveDrafts(await scanRepo({ repo: root, include: INCLUDE, exclude: EXCLUDE }));
    const post = drafts.get("API-post-orders");
    const v = post.attrs.validation;
    assert.equal(rule(v, "email", "email").message, "email is invalid");
    assert.equal(rule(v, "email", "email").in, "body");
    assert.ok(rule(v, "email", "required"));
    assert.equal(rule(v, "quantity", "max").value, "5");
    assert.ok(rule(v, "quantity", "integer"));
    assert.equal(rule(v, "note", "required"), undefined);
    assert.equal(rule(v, "note", "maxLength").value, "200");
    assert.equal(rule(v, "shipping", "in").value, "standard, express");
    assert.deepEqual(post.attrs.dataAccess.map((d) => `${d.op} ${d.entity}`), ["write Order"]);

    const del = drafts.get("API-delete-orders-by-id");
    assert.equal(rule(del.attrs.validation, "id", "integer").in, "params");
    assert.deepEqual(del.attrs.dataAccess.map((d) => `${d.op} ${d.entity}`), ["write Order"]);

    const put = drafts.get("API-put-orders-by-id");
    assert.equal(rule(put.attrs.validation, "order.email", "email").in, "body");
    assert.deepEqual(put.attrs.dataAccess.map((d) => `${d.op} ${d.entity}`), ["read Order"]);

    const list = drafts.get("API-get-orders");
    assert.deepEqual(list.attrs.dataAccess.map((d) => `${d.op} ${d.entity}`), ["read Order"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
