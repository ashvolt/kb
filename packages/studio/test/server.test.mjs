import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../dist/index.js";

const PAGE = `---
id: API-get-orders
type: Endpoint
title: GET /orders
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  method: GET
---

# GET /orders

## Summary
<!-- kbx:auto:summary -->
Lists orders.
<!-- /kbx:auto:summary -->

## Notes
`;

async function setup(opts = {}) {
  const kb = await mkdtemp(path.join(os.tmpdir(), "kbx-studio-"));
  await mkdir(path.join(kb, "api"), { recursive: true });
  await writeFile(path.join(kb, "kb.yaml"), "spec: 0.1.0\nproduct: demo\nview: as-is\ndocs: []\n");
  await writeFile(path.join(kb, "api/API-get-orders.md"), PAGE);
  const { app } = createApp({ kbRoot: kb, ...opts });
  const req = (url, init = {}) => app.request(`http://localhost${url}`, { ...init, headers: { host: "localhost:4321", ...(init.headers ?? {}) } });
  const W = { "content-type": "application/json", "x-kbx": "1" };
  return { kb, req, W };
}

test("lists and reads nodes with a revision", async () => {
  const { req } = await setup();
  const { nodes } = await (await req("/api/nodes")).json();
  assert.deepEqual(nodes.map((n) => n.id), ["API-get-orders"]);
  const d = await (await req("/api/nodes/API-get-orders")).json();
  assert.equal(d.fm.title, "GET /orders");
  assert.match(d.rev, /^[0-9a-f]{12}$/);
});

test("save: human edits persist, generated blocks are protected, stale revisions rejected", async () => {
  const { kb, req, W } = await setup();
  const d = await (await req("/api/nodes/API-get-orders")).json();
  const put = (body) => req("/api/nodes/API-get-orders", { method: "PUT", headers: W, body: JSON.stringify(body) });

  let r = await put({ fm: d.fm, body: d.body.replace("Lists orders.", "Hacked."), rev: d.rev });
  assert.equal(r.status, 422, "editing an auto block without taking ownership");

  r = await put({ fm: { ...d.fm, type: "Page" }, body: d.body, rev: d.rev });
  assert.equal(r.status, 422, "type is immutable");

  r = await put({ fm: { ...d.fm, status: "verified" }, body: d.body.replace("## Notes\n", "## Notes\n\nChecked.\n"), rev: d.rev });
  assert.equal(r.status, 200);
  const file = await readFile(path.join(kb, "api/API-get-orders.md"), "utf8");
  assert.match(file, /status: verified/);
  assert.match(file, /Checked\./);
  assert.match(file, /<!-- kbx:auto:summary -->\nLists orders\./);

  r = await put({ fm: d.fm, body: d.body, rev: d.rev });
  assert.equal(r.status, 409, "old revision after a save");

  // taking ownership = removing the markers; then the text is free to change
  const d2 = await (await req("/api/nodes/API-get-orders")).json();
  const owned = d2.body.replace("<!-- kbx:auto:summary -->\n", "").replace("\n<!-- /kbx:auto:summary -->", "").replace("Lists orders.", "Lists the customer's orders.");
  r = await put({ fm: d2.fm, body: owned, rev: d2.rev });
  assert.equal(r.status, 200);
});

test("create assigns a unique id, proposed status and backlog state for work items", async () => {
  const { kb, req, W } = await setup();
  const mk = (b) => req("/api/nodes", { method: "POST", headers: W, body: JSON.stringify(b) });
  const a = await (await mk({ type: "Story", title: "Cancel an order" })).json();
  const b = await (await mk({ type: "Story", title: "Cancel an order" })).json();
  assert.notEqual(a.id, b.id);
  const file = await readFile(path.join(kb, `delivery/stories/${a.id}.md`), "utf8");
  assert.match(file, /status: proposed/);
  assert.match(file, /state: backlog/);
  assert.equal((await mk({ type: "Nope", title: "x" })).status, 422);
  assert.equal((await mk({ type: "Story", title: "  " })).status, 422);
});

test("security: host check, CSRF header, origin check, asset traversal", async () => {
  const { kb, req, W } = await setup();
  assert.equal((await req("/api/meta", { headers: { host: "evil.example" } })).status, 403, "DNS rebinding");
  assert.equal((await req("/api/assets/a.txt", { method: "PUT", body: "x" })).status, 403, "missing x-kbx");
  assert.equal((await req("/api/assets/a.txt", { method: "PUT", headers: { ...W, origin: "http://evil.example" }, body: "x" })).status, 403, "cross origin");
  assert.equal((await req("/api/assets/..%2F..%2Fpwn.txt", { method: "PUT", headers: W, body: "x" })).status, 400);
  assert.equal(existsSync(path.join(kb, "..", "pwn.txt")), false);

  const ok = await req("/api/assets/diagrams/a.svg", { method: "PUT", headers: W, body: "<svg/>" });
  assert.equal(ok.status, 200);
  const got = await req("/api/assets/diagrams/a.svg");
  assert.match(got.headers.get("content-security-policy") ?? "", /sandbox/);
  assert.equal(await got.text(), "<svg/>");
});

test("team mode requires the token", async () => {
  const { req } = await setup({ host: "0.0.0.0", token: "s3cret" });
  assert.equal((await req("/api/meta")).status, 401);
  assert.equal((await req("/api/meta", { headers: { authorization: "Bearer wrong!" } })).status, 401);
  assert.equal((await req("/api/meta", { headers: { authorization: "Bearer s3cret" } })).status, 200);
  const r = await req("/api/meta?token=s3cret");
  assert.match(r.headers.get("set-cookie") ?? "", /kbx_token=s3cret; HttpOnly/);
});
