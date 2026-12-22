// The technical debt report on a small repository written here: packages, circles, copies, large
// files, notes, untested workflows, uncalled endpoints, levels by changes, decisions, the registry. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { copiedBlocks, cycles, debtMarkdown, debtReport, importsOf, resolveImport } from "../dist/index.js";

const node = (id, type, attrs = {}, edges = {}, evidence = {}) => ({ fm: { id, type, title: attrs.title ?? id, status: "draft", attrs, edges, evidence }, body: "", path: `${id}.md` });

test("imports: relative files resolved, type-only imports left out, packages named", () => {
  const text = `import { a } from "./a.js";\nimport type { T } from "./types";\nimport x from 'lodash/get';\nconst y = require("../lib/y");\nconst w = await import("./w");\nexport * from "./z";\nrequire.resolve(\`tree-sitter-wasms/out/x.wasm\`);`;
  assert.deepEqual(importsOf("src/m.ts", text), ["./a.js", "lodash/get", "../lib/y", "./w", "./z", "tree-sitter-wasms/out/x.wasm"]);
  const files = new Set(["src/a.ts", "lib/y/index.js", "src/w.tsx", "src/z.ts"]);
  assert.equal(resolveImport("src/m.ts", "./a.js", files), "src/a.ts");
  assert.equal(resolveImport("src/m.ts", "../lib/y", files), "lib/y/index.js");
  assert.equal(resolveImport("src/m.ts", "lodash", files), undefined);
  assert.deepEqual(importsOf("app/x.py", "from .models import User\nimport os\n"), [".models.User", "os"]);
  assert.equal(resolveImport("app/x.py", ".models.User", new Set(["app/models.py"])), "app/models.py");
  assert.deepEqual(cycles(new Map([["a", new Set(["b"])], ["b", new Set(["c"])], ["c", new Set(["a"])], ["d", new Set(["a"])]])), [["a", "b", "c"]]);
});

test("copied blocks: the same lines in two files are one block, whitespace and comments aside", () => {
  const block = Array.from({ length: 15 }, (_, i) => `  const value${i} = compute(${i}) + offset;`).join("\n");
  const blocks = copiedBlocks(new Map([["a.ts", `// a\n${block}\nexport const end = 1;`], ["b.ts", `function x() {\n${block.replace(/  /g, "    ")}\n}`], ["c.ts", "const other = 1;\n".repeat(20)]]), 12);
  assert.equal(blocks.length, 1);
  assert.deepEqual([blocks[0].a, blocks[0].aFrom, blocks[0].b, blocks[0].bFrom, blocks[0].lines], ["a.ts", 2, "b.ts", 2, 15]);
});

test("debt report: findings, levels by changes, decisions kept, the registry asked only about public packages", async () => {
  const repo = await mkdtemp(path.join(tmpdir(), "kbx-debt-"));
  const w = async (f, t) => (await mkdir(path.dirname(path.join(repo, f)), { recursive: true }), writeFile(path.join(repo, f), t));
  try {
    await w("package.json", JSON.stringify({ name: "shop", private: true, workspaces: ["apps/*", "libs/*"] }));
    await w("apps/web/package.json", JSON.stringify({ dependencies: { angular: "1.8.2", request: "^2.88.0", lodash: "^4.17.0", "left-pad": "^1.3.0", zod: "^3.22.0", "@acme/secret": "^1.0.0", "@scope/pub": "^1.0.0" }, scripts: { build: "tsc" } }));
    await w("libs/core/package.json", JSON.stringify({ dependencies: { zod: "^2.0.0" } }));
    await w("apps/web/src/a.ts", `import { b } from "./b";\nimport get from "lodash/get";\nimport type { T } from "./types";\nexport const a = () => b();\n`);
    await w("apps/web/src/b.ts", `import { a } from "./a";\nexport const b = () => a;\n// TODO: remove\n`);
    await w("apps/web/src/types.ts", `import type { a } from "./a";\nexport type T = typeof a;\n`);
    await w("libs/core/src/c.ts", `import req from "request";\nimport { z } from "zod";\n// FIXME: slow\n`);
    const block = Array.from({ length: 20 }, (_, i) => `  total += prices[${i}] * rates[${i}];`).join("\n");
    await w("apps/web/src/big.ts", `${block}\n` + "export const line = 1;\n".repeat(120));
    await w("libs/core/src/copy.ts", `function x() {\n${block}\n}\n`);
    await w("apps/web/src/a.test.ts", block);
    const nodes = [
      node("FEAT-checkout", "Feature", { title: "Checkout", kind: "workflow" }),
      node("FEAT-list", "Feature", { title: "List orders", kind: "read" }),
      node("FEAT-tested", "Feature", { title: "Tested", kind: "change" }),
      node("INT-pay", "Interaction", {}, { implements: ["FEAT-tested"], calls: ["API-get-api-orders"] }),
      node("TC-pay", "TestCase", {}, { verifies: ["INT-pay"] }),
      node("API-get-api-orders", "Endpoint", { title: "GET /api/orders", path: "/api/orders" }),
      node("API-get-api-old", "Endpoint", { title: "GET /api/old", path: "/api/old" }, {}, { code: ["apps/web/src/old.ts#L1-L4"] }),
      node("API-post-api-webhook", "Endpoint", { title: "POST /api/webhook", path: "/api/webhook" }),
    ];
    const churn = new Map([["apps/web/src/big.ts", 30], ["apps/web/src/a.ts", 0], ["apps/web/src/b.ts", 0]]);
    const asked = [];
    const fetch = async (url) => {
      asked.push(url);
      const name = decodeURIComponent(url.split("/").pop());
      const data = { lodash: { latest: "4.17.21" }, zod: { latest: "4.1.0" }, "left-pad": { latest: "1.3.0", deprecated: "use String.prototype.padStart()" } }[name];
      if (!data) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ "dist-tags": { latest: data.latest }, versions: { [data.latest]: data.deprecated ? { deprecated: data.deprecated } : {} } }) };
    };
    const r = await debtReport({ repo, nodes, churn, largeLines: 100, copyLines: 12, online: true, fetch, now: new Date("2026-12-22T00:00:00Z") });
    const by = (kind) => r.findings.filter((f) => f.kind === kind);
    const one = (kind) => (assert.equal(by(kind).length, 1, `${kind}: ${JSON.stringify(by(kind).map((f) => f.title))}`), by(kind)[0]);

    assert.deepEqual([one("unsupported").level, one("unsupported").title], ["critical", "angular@1.8.2 is no longer supported (apps/web/package.json)"]);
    assert.ok(by("deprecated").some((f) => f.title.startsWith("request@") && f.level === "high"));
    assert.ok(by("deprecated").some((f) => f.title === "left-pad is deprecated on npm" && f.online), "from the registry");
    assert.deepEqual(by("unused-package").map((f) => f.title), ["@acme/secret is a dependency of apps/web/package.json but no file imports it", "@scope/pub is a dependency of apps/web/package.json but no file imports it", "angular is a dependency of apps/web/package.json but no file imports it", "left-pad is a dependency of apps/web/package.json but no file imports it"]);
    assert.ok(!by("unused-package").some((f) => /request|zod|lodash/.test(f.title)), "imported by a library of the workspace counts");
    assert.equal(one("versions").title, "zod at 2 versions across the packages");
    assert.equal(one("versions").level, "medium", "two major versions");
    assert.deepEqual(by("outdated").map((f) => f.title), ["zod@^2.0.0 is 2 major versions behind (latest 4.1.0)"]);
    assert.ok(!asked.some((u) => u.includes("acme") || u.includes("scope")), `scoped names are not sent without a lockfile: ${asked}`);

    const cyc = one("circular");
    assert.deepEqual(cyc.where, ["apps/web/src/a.ts", "apps/web/src/b.ts"], "the type-only import of types.ts makes no circle");
    assert.equal(cyc.level, "low", "nobody changed them in a year: one level down");
    const big = one("large-file");
    assert.equal(big.title, "apps/web/src/big.ts has 141 lines");
    assert.deepEqual([big.measured, big.changes], ["high", 30], "changed often: one level up");
    const copy = one("copied");
    assert.match(copy.title, /20 lines copied between apps\/web\/src\/big\.ts and libs\/core\/src\/copy\.ts/);
    assert.deepEqual(by("notes").map((f) => f.title).sort(), ["1 TODO or FIXME note(s) in apps/web (0 FIXME, HACK or XXX)".replace(" (0 FIXME, HACK or XXX)", ""), "1 TODO or FIXME note(s) in libs/core (1 FIXME, HACK or XXX)"].sort());

    assert.deepEqual(by("untested").map((f) => [f.kb[0], f.level]), [["FEAT-checkout", "medium"], ["FEAT-list", "low"]]);
    assert.deepEqual(by("unused-endpoint").map((f) => [f.kb[0], f.where]), [["API-get-api-old", ["apps/web/src/old.ts#L1-L4"]]], "the webhook is called from outside");
    assert.equal(r.findings[0].level, "critical");
    const md = debtMarkdown(r);
    assert.match(md, /# Technical debt report/);
    assert.match(md, /package versions asked of the npm registry/);
    assert.doesNotMatch(md, /\[\[/);

    // decisions kept; a rerun without the registry keeps its answers
    const id = big.id;
    const again = await debtReport({ repo, nodes, churn, largeLines: 100, decisions: { [id]: { status: "accepted", level: "low", note: "generated", at: "x" } }, previous: r, keepOnline: r });
    const kept = again.findings.find((f) => f.id === id);
    assert.deepEqual([kept.level, kept.measured, kept.status, kept.note], ["low", "high", "accepted", "generated"]);
    assert.ok(again.findings.some((f) => f.kind === "outdated"), "the registry's answers are kept");
    assert.match(again.notes.join(" "), /as the npm registry said on 2026-12-22/);
    const offline = await debtReport({ repo, nodes, churn: new Map() });
    assert.ok(!offline.findings.some((f) => f.online));
    assert.match(offline.notes.join(" "), /kbx debt --online/);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
