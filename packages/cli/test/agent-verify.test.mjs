// The agent's spec check: new spec must show up in the code, existing code must not disappear.
// Found with a real 7b model that rewrote a routes file and still "passed". Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { loadPlugin, runDiscovery } from "@kbx/discovery";
import { specVerifier } from "../dist/agent-cmds.js";

const ROUTES = `import { Router } from "express";
const router = Router();
router.get("/", (req, res) => res.json([]));
router.delete("/:id", (req, res) => res.status(204).end());
export default router;
`;
const APP = `import express from "express";
import orders from "./routes/orders";
const app = express();
app.use("/api/orders", orders);
`;

test("agent verify: spec endpoints must be found in the code; vanished endpoints fail the run", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-agentverify-"));
  try {
    await mkdir(path.join(root, "src/routes"), { recursive: true });
    await writeFile(path.join(root, "src/app.ts"), APP);
    await writeFile(path.join(root, "src/routes/orders.ts"), ROUTES);
    const store = new KbStore(path.join(root, "kb"));
    const cfg = { root, repoAbs: root, workAbs: path.join(root, ".kbx"), discovery: { options: {} } };
    await runDiscovery({ plugins: [await loadPlugin("static", root)], repo: root, kb: store, workDir: cfg.workAbs });
    // the approved spec adds an endpoint that does not exist yet
    await store.write({
      fm: {
        id: "API-post-api-orders-by-id-cancel", type: "Endpoint", title: "POST /api/orders/:param/cancel", status: "approved", confidence: 1, origin: "human",
        tags: [], attrs: { method: "POST", path: "/api/orders/:param/cancel", rawPath: "/api/orders/:id/cancel" }, edges: {}, evidence: { code: [], runtime: [], sources: [] },
      },
      body: "# POST /api/orders/:param/cancel\n",
    });
    const spec = ["API-post-api-orders-by-id-cancel"];

    // a builder that rewrites the file: the new route at a doubled prefix, the old routes gone
    let verify = specVerifier(cfg, store, ["static"]);
    await writeFile(path.join(root, "src/routes/orders.ts"), `import { Router } from "express";\nconst router = Router();\nrouter.post("/api/orders/:id/cancel", (req, res) => res.json({}));\nexport default router;\n`);
    let r = await verify(spec);
    assert.equal(r.ok, false);
    assert.match(r.output, /API-post-api-orders-by-id-cancel: not found in the code \(POST \/api\/orders\/:id\/cancel\)/);
    assert.match(r.output, /API-get-api-orders: Endpoint "GET \/api\/orders" was in the code before this work and is gone now/);
    assert.match(r.output, /API-delete-api-orders-by-id: .* gone now/);

    // retry: same verifier (baseline kept), correct code
    await writeFile(path.join(root, "src/routes/orders.ts"), ROUTES.replace("export default", `router.post("/:id/cancel", (req, res) => res.json({}));\nexport default`));
    r = await verify(spec);
    assert.equal(r.ok, true, r.output);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
