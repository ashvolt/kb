// kbx journeys generate / run: test plans checked against the KB, rendered to Playwright code, stamped
// (edited files kept), linked back as TestCases; the run command. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, reconcile } from "@kbx/spec";
import { checkTest, fixRoles, fixDialogs, unknownRoles, generateJourneyTests, journeyFacts, journeyRunCommand, journeysPlugin, runOutcomes, readStamp, renderSpec, runDiscovery } from "../dist/index.js";

const KB = [
  { id: "FEAT-create-project", type: "Feature", title: "Create a project" },
  { id: "PAGE-new", type: "Page", title: "New project", attrs: { route: "/projects/new" }, edges: { implements: ["FEAT-create-project"], renders: ["CMP-new"] } },
  { id: "PAGE-project", type: "Page", title: "Project", attrs: { route: "/projects/:id" } },
  { id: "CMP-new", type: "Component", title: "NewProjectComponent" },
  { id: "API-post", type: "Endpoint", title: "POST /api/projects", attrs: { method: "POST", path: "/api/projects" } },
  {
    id: "ACT-create",
    type: "Interaction",
    title: "Create project",
    attrs: {
      event: "click",
      element: { tag: "button", label: "Create project" },
      validations: [{ field: "name", rule: "required", message: "Name is required" }],
      reactions: [
        { kind: "navigate", text: "/projects/:id", branch: "success" },
        { kind: "message", text: "Project created", branch: "success" },
      ],
    },
    edges: { part_of: ["CMP-new"], calls: ["API-post"] },
  },
  { id: "FORM-new", type: "Form", title: "New project", attrs: { fields: [{ name: "name", label: "Project name", type: "text", required: true }], submit: "Create project" }, edges: { part_of: ["PAGE-new"] } },
  { id: "AC-name-required", type: "AcceptanceCriteria", title: "A project needs a name", edges: { part_of: ["FEAT-create-project"] } },
  { id: "FEAT-no-screens", type: "Feature", title: "Nightly export" },
];

const GOOD = {
  name: "creates a project",
  covers: ["AC-name-required", "AC-made-up"],
  steps: [
    { goto: "/projects/new" },
    { fill: { label: "Project name" }, value: "Demo ${run}" },
    { click: { role: "button", name: "Create project" } },
    { expectApi: { method: "POST", path: "/api/projects", status: 201 } },
    { expectUrl: "/projects/:id" },
    { expectText: "Project created" },
  ],
};
const EMPTY = { name: "needs a name", covers: ["AC-name-required"], steps: [{ goto: "/projects/new" }, { click: { role: "button", name: "Create project" } }, { expectText: "Name is required" }] };
const INVENTED = { name: "archives", steps: [{ goto: "/projects/new" }, { click: { role: "button", name: "Archive" } }, { expectApi: { method: "DELETE", path: "/api/projects/:id" } }] };

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-jgen-"));
  const store = new KbStore(path.join(root, "kb"));
  await reconcile(store, "discovery.static", KB);
  return { root, store, nodes: async () => (await store.loadAll()).nodes };
}

function fakeLlm(answers) {
  const prompts = [];
  return {
    prompts,
    llm: { name: "fake", isLocal: true, ping: async () => true, complete: async ({ prompt }) => (prompts.push(prompt), "```json\n" + JSON.stringify(answers[Math.min(prompts.length - 1, answers.length - 1)]) + "\n```") },
  };
}

test("facts and checks: a plan may only use what the KB has seen", async () => {
  const { root, nodes } = await setup();
  try {
    const ns = await nodes();
    const f = journeyFacts(ns, ns.find((n) => n.fm.id === "FEAT-create-project"));
    assert.match(f.text, /Page "New project" at route \/projects\/new/);
    assert.match(f.text, /action "Create project" \(button, click\); calls POST \/api\/projects/);
    assert.match(f.text, /checks field "name": required; shows "Name is required"/);
    assert.match(f.text, /on success: shows "Project created"/);
    assert.match(f.text, /form "New project": Project name \(name name, text, required\); submit button "Create project"/);
    assert.match(f.text, /AC-name-required: A project needs a name/);
    assert.equal(journeyFacts(ns, ns.find((n) => n.fm.id === "FEAT-no-screens")), undefined);
    assert.deepEqual(checkTest(GOOD, f), []);
    // the code says "Create project" is a <button>: a guessed "link" becomes the button
    assert.deepEqual(fixRoles({ name: "x", steps: [{ goto: "/projects/new" }, { click: { role: "link", name: "Create project" } }] }, f).steps[1], { click: { role: "button", name: "Create project" } });
    assert.deepEqual(checkTest(EMPTY, f), []);
    assert.deepEqual(checkTest(INVENTED, f), ['"archives" step 2: no element named "Archive" in the KB', '"archives" step 3: DELETE /api/projects/:id is not an API these screens call']);
    assert.match(checkTest({ name: "x", steps: [{ goto: "/projects/new" }, { click: { role: "link", name: "Project name" } }, { expectText: "Name is required" }] }, f).join(" "), /"Project name" is a field, not a link/);
    assert.match(checkTest({ name: "x", steps: [{ goto: "/projects/:id" }, { click: { label: "Project name" } }, { expectText: "Done!" }] }, f).join(" "), /step 1: no page at \/projects\/:id.*no message or label "Done!"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checks: an element another page shows must be reached first, by a link, a recorded click or a data row", () => {
  const set = (...xs) => new Set(xs);
  const f = {
    labels: set("open", "save", "row title", "saved"), texts: set("saved"), controls: set(), testIds: set(), fields: set(), roles: new Map(), covers: set(),
    pages: [{ id: "PAGE-a", template: "/a" }, { id: "PAGE-b", template: "/b/:id" }],
    routes: [{ id: "PAGE-a", template: "/a" }, { id: "PAGE-b", template: "/b/:id" }],
    endpoints: [],
    placed: new Map([["/a", set("l:open")], ["/b/:id", set("l:save")]]),
    leads: new Map([["l:open", set("/b/:id")]]),
    rows: new Map([["/a", set("/b/:id")]]),
  };
  const t = (...steps) => checkTest({ name: "t", steps: [{ goto: "/a" }, ...steps, { expectText: "Saved" }] }, f);
  const save = { click: { role: "button", name: "Save" } };
  assert.deepEqual(t({ click: { role: "button", name: "Open" } }, save), []);
  assert.deepEqual(t({ click: { text: "Row title" } }, save), [], "a data row opens what the page's rows open");
  // a click that opens a dialog, then the API the dialog's button calls: that button is clicked too
  const d = { ...f, opens: new Map([["l:send", "Ready to send"]]), dialogs: new Map([["Ready to send", [{ label: "Send", role: "button", calls: [{ id: "API-send", template: "/api/docs/:id/send", method: "POST" }] }]]]) };
  const fixed = fixDialogs({ name: "s", steps: [{ goto: "/a" }, { click: { role: "button", name: "Send" } }, { expectApi: { method: "POST", path: "/api/docs/:id/send" } }] }, d);
  assert.deepEqual(fixed.steps.map((x) => Object.keys(x)[0]), ["goto", "click", "click", "expectApi"]);
  const plain = { name: "p", steps: [{ goto: "/a" }, { click: { role: "button", name: "Open" } }, { expectText: "Saved" }] };
  assert.equal(fixDialogs(plain, d), plain, "nothing to add");
  const off = t(save, { click: { role: "button", name: "Save" } });
  assert.equal(off.length, 1, "said once");
  assert.match(off[0], /step 2: "Save" is on \/b\/:id, but the test is on \/a there/);
});

test("generate: refused tests are asked again once, the rest written as Playwright code; stamps keep edits", async () => {
  const { root, store, nodes } = await setup();
  try {
    // first answer has an invented test; the repair round drops it
    const f1 = fakeLlm([{ tests: [GOOD, INVENTED] }, { tests: [GOOD, EMPTY] }]);
    const r = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f1.llm, baseUrl: "http://localhost:4200" });
    assert.equal(f1.prompts.length, 2);
    assert.match(f1.prompts[1], /no element named "Archive" in the KB/);
    assert.deepEqual(r.written.map((w) => `${w.file} ${w.tests}`), ["e2e/kbx/create-project.spec.ts 2"]);
    assert.deepEqual(r.skipped, ["FEAT-no-screens"]);
    assert.equal(r.config, "e2e/kbx/playwright.config.ts");
    const file = path.join(root, "e2e/kbx/create-project.spec.ts");
    const code = await readFile(file, "utf8");
    assert.match(code, /^\/\/ kbx:journey FEAT-create-project inputs=\w+ out=\w+\n\/\/ generated by kbx from FEAT-create-project/);
    // by its label, or (a label not tied to its input) the first field after it; the newest row wins
    assert.match(code, /await page\.getByLabel\("Project name"\)\.or\(page\.locator\("label", \{ hasText: \/\^Project name\$\/ \}\)\.locator\("xpath=following::\*\[self::input or self::textarea or self::select\]\[1\]"\)\)\.last\(\)\.fill\(`Demo \$\{run\}`\);/);
    const has = (t) => assert.ok(code.includes(t), t);
    has('const r1 = page.waitForResponse((r) => r.request().method() === "POST" && new RegExp("^\\\\/api\\\\/projects\\\\/?$").test(new URL(r.url()).pathname));\n    await page.getByRole("button", { name: "Create project" }).last().click();\n    expect((await r1).status()).toBe(201);');
    has('await expect(page).toHaveURL(new RegExp("\\\\/projects\\\\/[^/]+\\\\/?(?:[?#]|$)"));');
    assert.match(code, /\/\/ covers: AC-name-required\n/);
    assert.doesNotMatch(code, /AC-made-up/);
    // the code parses
    const probe = path.join(root, "probe.mjs");
    await writeFile(probe, code.replace(/^import .*$/m, ""));
    const chk = spawnSync(process.execPath, ["--check", probe], { encoding: "utf8" });
    assert.equal(chk.status, 0, chk.stderr);

    // unchanged facts: no model call; an edited file is kept even with --force
    const f2 = fakeLlm([{ tests: [GOOD] }]);
    const r2 = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f2.llm });
    assert.equal(f2.prompts.length, 0);
    assert.deepEqual(r2.current, ["e2e/kbx/create-project.spec.ts"]);
    await writeFile(file, code.replace("creates a project", "creates a project (mine)"));
    assert.equal(readStamp(await readFile(file, "utf8")).edited, true);
    const r3 = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f2.llm, force: true });
    assert.deepEqual(r3.kept, ["e2e/kbx/create-project.spec.ts"]);
    assert.equal(f2.prompts.length, 0);

    // the generated tests come back as TestCases verifying the feature and the criteria they cover
    await writeFile(file, code);
    const [run] = await runDiscovery({ plugins: [journeysPlugin], repo: root, kb: store, workDir: path.join(root, ".kbx") });
    assert.ok(run.result.stats.testFiles >= 1);
    const tc = (await nodes()).filter((n) => n.fm.type === "TestCase");
    const happy = tc.find((n) => n.fm.title.endsWith("creates a project"));
    assert.ok(happy, tc.map((n) => n.fm.title).join(", "));
    assert.ok(happy.fm.edges.verifies.includes("FEAT-create-project"));
    assert.ok(happy.fm.edges.verifies.includes("AC-name-required"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("generate: nothing usable after the repair round: no file, the reason reported", async () => {
  const { root, nodes } = await setup();
  try {
    const f = fakeLlm([{ tests: [INVENTED] }]);
    const r = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f.llm, only: ["FEAT-create-project"] });
    assert.equal(r.written.length, 0);
    assert.match(r.refused[0].why, /no element named "Archive"/);
    assert.equal(r.config, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("facts: a feature found through its API, entered the way a recording went", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-jgen-"));
  try {
    const store = new KbStore(path.join(root, "kb"));
    await reconcile(store, "discovery.static", [
      { id: "FEAT-rename", type: "Feature", title: "Rename a project" },
      { id: "PAGE-list", type: "Page", title: "Projects", attrs: { route: "/projects" } },
      { id: "PAGE-edit", type: "Page", title: "Edit project", attrs: { route: "/projects/:id/edit" } },
      { id: "API-put", type: "Endpoint", title: "PUT /api/projects/:id", attrs: { method: "PUT", path: "/api/projects/:id" }, edges: { implements: ["FEAT-rename"] } },
    ]);
    await reconcile(store, "discovery.journeys", [
      {
        id: "FLOW-rename",
        type: "UserFlow",
        title: "Rename",
        attrs: {
          source: "recording",
          mode: "manual",
          steps: [
            { n: 1, kind: "open", text: "open /projects", page: "PAGE-list" },
            { n: 2, kind: "click", text: "click “Demo”" },
            { n: 3, kind: "see", text: "arrive at /projects/:param/edit", page: "PAGE-edit" },
            { n: 4, kind: "fill", text: "fill “Name”" },
            { n: 5, kind: "click", text: "click “Save”" },
            { n: 6, kind: "call", text: "PUT /api/projects/:param (200)", endpoint: "API-put" },
            { n: 7, kind: "call", text: "GET /api/me (200)" },
          ],
        },
      },
    ]);
    const { nodes } = await store.loadAll();
    const f = journeyFacts(nodes, nodes.find((n) => n.fm.id === "FEAT-rename"));
    assert.ok(f, "found through the recording");
    assert.match(f.text, /Page "Projects" at route \/projects\n/);
    assert.match(f.text, /Recorded walk-throughs[\s\S]*click “Demo”[\s\S]*→ PUT \/api\/projects\/:param \(200\)/);
    assert.doesNotMatch(f.text, /GET \/api\/me/);
    const plan = { name: "renames", steps: [{ goto: "/projects" }, { click: { text: "Demo" } }, { fill: { label: "Name" }, value: "New ${run}" }, { click: { role: "button", name: "Save" } }, { expectApi: { method: "PUT", path: "/api/projects/:id" } }] };
    assert.deepEqual(checkTest(plan, f), []);
    // a role the model guessed for a recorded click is not trusted: the code never said "Demo" is a link (a table row)
    const guessed = fixRoles({ ...plan, steps: [{ goto: "/projects" }, { click: { role: "link", name: "Demo" } }] }, f);
    assert.deepEqual(guessed.steps[1], { click: { clickable: "Demo" } });
    // a tag given as a role (the facts said "action on <tr>") is the element with that text
    assert.deepEqual(unknownRoles({ name: "x", steps: [{ click: { role: "tr", name: "Demo" } }] }).steps[0], { click: { text: "Demo" } });
    assert.deepEqual(checkTest(unknownRoles({ ...plan, steps: [plan.steps[0], { click: { role: "tr", name: "Demo" } }, ...plan.steps.slice(2)] }), f), []);
    // a field that saves when it loses focus: an API awaited right after typing blurs the field; typing before a click does not
    const blur = { name: "autosave", steps: [{ goto: "/projects" }, { fill: { label: "Name" }, value: "x" }, { expectApi: { method: "PUT", path: "/api/projects/:id" } }] };
    const rename = nodes.find((n) => n.fm.id === "FEAT-rename");
    assert.match(renderSpec(rename, [blur], "x"), /\.fill\(`x`\);\n\s+await page\.getByLabel\("Name"\)[^\n]*\.blur\(\);\n\s+expect\(\(await r1\)\.ok\(\)\)/);
    assert.doesNotMatch(renderSpec(rename, [plan], "x"), /\.blur\(\)/);
    // a field's check message shows when the field loses focus
    const invalid = { name: "invalid", steps: [{ goto: "/projects" }, { fill: { label: "Name" }, value: "x" }, { expectText: "Too short" }] };
    assert.match(renderSpec(rename, [invalid], "x"), /\.fill\(`x`\);\n\s+await page\.getByLabel\("Name"\)[^\n]*\.blur\(\);\n\s+await expect\(page\.getByText\("Too short"\)\)/);
    assert.match(renderSpec(nodes.find((n) => n.fm.id === "FEAT-rename"), [guessed], "x"), /getByRole\("link", \{ name: "Demo" \}\)\.or\(page\.getByRole\("button", \{ name: "Demo" \}\)\)\.or\(page\.getByText\("Demo", \{ exact: true \}\)\)\.first\(\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("generate: an invented message is left out when the test still checks something else", async () => {
  const { root, nodes } = await setup();
  try {
    const f = fakeLlm([{ tests: [{ ...GOOD, steps: [...GOOD.steps, { expectText: "Hooray, all done" }] }] }]);
    const r = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f.llm, only: ["FEAT-create-project"] });
    assert.equal(f.prompts.length, 1);
    assert.equal(r.written[0].tests, 1);
    assert.match(r.written[0].refused[0], /left out "Hooray, all done"/);
    assert.doesNotMatch(await readFile(path.join(root, "e2e/kbx/create-project.spec.ts"), "utf8"), /Hooray/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("run: Playwright Test with the generated config, base URL, login and results folder", () => {
  const c = journeyRunCommand({ repo: "/app", baseUrl: "http://localhost:4200", storageState: "/app/.kbx/auth/admin.json", resultsDir: "/app/.kbx/test-results", headed: true, grep: "creates" });
  assert.equal(c.cmd, "npx");
  assert.deepEqual(c.args.slice(0, 3), ["playwright", "test", "--config"]);
  assert.match(c.args[3], /e2e[\\/]kbx[\\/]playwright\.config\.ts$/);
  assert.deepEqual(c.args.slice(4), ["--reporter=list,html,json", "--headed", "--grep", "creates"]);
  const p = (x) => x.split("\\").join("/");
  assert.equal(c.env.KBX_BASE_URL, "http://localhost:4200");
  assert.equal(c.env.KBX_OUTPUT_DIR, "/app/.kbx/test-results");
  assert.equal(c.env.KBX_STORAGE_STATE, "/app/.kbx/auth/admin.json");
  // people get the HTML report beside the results; kbx reads each test's outcome from the JSON next to the traces
  assert.match(p(c.env.PLAYWRIGHT_HTML_OUTPUT_DIR), /\/app\/\.kbx\/playwright-report$/);
  assert.equal(c.env.PLAYWRIGHT_HTML_OPEN, "never");
  assert.match(p(c.env.PLAYWRIGHT_JSON_OUTPUT_FILE), /\/app\/\.kbx\/test-results\/results\.json$/);
});

test("run outcomes: each test's status, error and time from Playwright's JSON results, by trace path", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "kbx-out-"));
  try {
    const trace = path.join(dir, "t1", "trace.zip");
    await writeFile(path.join(dir, "results.json"), JSON.stringify({ suites: [{ suites: [{ specs: [{ tests: [{ results: [{ status: "failed", duration: 1500, startTime: "2026-12-20T10:00:00.000Z", error: { message: "\u001b[31mError: expect(received).toBeTruthy()\u001b[39m\n\nmore" }, attachments: [{ name: "trace", path: trace }] }] }] }] }] }] }));
    const m = await runOutcomes(path.join(dir, "results.json"));
    assert.deepEqual(m.get(path.resolve(trace).toLowerCase()), { status: "failed", error: "Error: expect(received).toBeTruthy()", durationMs: 1500, ranAt: "2026-12-20T10:00:00.000Z" });
    assert.equal((await runOutcomes(path.join(dir, "none.json"))).size, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("generate: plans are kept by prompt; the same facts are rendered again without a model call, --force asks again", async () => {
  const { root, nodes } = await setup();
  try {
    const cacheDir = path.join(root, ".kbx", "journeys", "plans");
    const f = fakeLlm([{ tests: [GOOD] }]);
    await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f.llm, cacheDir });
    assert.equal(f.prompts.length, 1);
    const file = path.join(root, "e2e/kbx/create-project.spec.ts");
    const first = await readFile(file, "utf8");
    // the file is gone (or its rendering changed): written again from the kept plan
    await rm(file);
    const r = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f.llm, cacheDir });
    assert.equal(f.prompts.length, 1, "no new model call");
    assert.equal(r.written.length, 1);
    assert.equal(await readFile(file, "utf8"), first);
    await generateJourneyTests({ nodes: await nodes(), repo: root, llm: f.llm, cacheDir, force: true });
    assert.equal(f.prompts.length, 2, "--force asks again");
    // a plan that passed only when asked again is kept for the first question too
    await rm(cacheDir, { recursive: true, force: true });
    await rm(file);
    const g = fakeLlm([{ tests: [INVENTED] }, { tests: [GOOD, INVENTED] }]);
    await generateJourneyTests({ nodes: await nodes(), repo: root, llm: g.llm, cacheDir });
    assert.equal(g.prompts.length, 2);
    await rm(file);
    const h = fakeLlm([]);
    assert.equal((await generateJourneyTests({ nodes: await nodes(), repo: root, llm: h.llm, cacheDir })).written.length, 1);
    assert.equal(h.prompts.length, 0, "the retried plan answers the first prompt");
    // an answer asked again that is worse than the first does not undo the first one's tests
    await rm(cacheDir, { recursive: true, force: true });
    await rm(file);
    const w = fakeLlm([{ tests: [GOOD, INVENTED] }, { tests: [INVENTED] }]);
    const rw = await generateJourneyTests({ nodes: await nodes(), repo: root, llm: w.llm, cacheDir });
    assert.equal(w.prompts.length, 2);
    assert.equal(rw.written[0]?.tests, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
