// Exporters: markup conversion, the sync engine (three-way state merge) and each tracker's REST/GraphQL calls (fake fetch, no network).
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore } from "@kbx/spec";
import { DEFAULT_TYPES, buildPages, diagramFile, diagramMode, mermaidBlocks, readComposedDocs, createConfluence, createTracker, mdToHtml, mdToJira, publishConfluence, readPublishFile, readSyncFile, selectItems, syncTracker } from "../dist/index.js";

test("markdown → Jira wiki and HTML", () => {
  const md = [
    "## Summary",
    "Add **ISO dates** to the *export*, see [spec](https://x.test/a) and `createdAt`.",
    "",
    "- one",
    "  - nested `a*b*c`",
    "- [x] done",
    "1. first",
    "",
    "| A | B |",
    "|---|---|",
    "| 1 | x<br>y |",
    "",
    "```ts",
    "const a = {b: 1};",
    "```",
    "> quoted",
  ].join("\n");
  const j = mdToJira(md);
  assert.match(j, /^h2\. Summary$/m);
  assert.match(j, /Add \*ISO dates\* to the _export_, see \[spec\|https:\/\/x\.test\/a\] and \{\{createdAt\}\}\./);
  assert.match(j, /^\* one\n\*\* nested \{\{a\*b\*c\}\}\n\* \(\/\) done\n# first$/m);
  assert.match(j, /^\|\|A\|\|B\|\|\n\|1\|x\\\\ y\|$/m);
  assert.match(j, /\{code:ts\}\nconst a = \{b: 1\};\n\{code\}/);
  assert.match(j, /\{quote\}\nquoted\n\{quote\}/);

  const h = mdToHtml(md);
  assert.match(h, /<h2>Summary<\/h2>/);
  assert.match(h, /<strong>ISO dates<\/strong> to the <em>export<\/em>, see <a href="https:\/\/x\.test\/a">spec<\/a> and <code>createdAt<\/code>/);
  assert.match(h, /<ul><li>one<ul><li>nested <code>a\*b\*c<\/code><\/li><\/ul><\/li><li>☑ done<\/li><\/ul><ol><li>first<\/li><\/ol>/);
  assert.match(h, /<td>x<br>y<\/td>/);
  assert.match(h, /<pre><code>const a = \{b: 1\};<\/code><\/pre>/);
  assert.equal(mdToHtml("a <script>"), "<p>a &lt;script&gt;</p>");
});

const fm = (id, type, title, extra = {}) => ({ id, type, title, status: "draft", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] }, ...extra });

async function kb() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-export-"));
  const store = new KbStore(path.join(root, "kb"));
  await store.write({ fm: fm("CR-iso", "CR", "ISO dates", { attrs: { state: "in-progress" } }), body: "# ISO dates\n" });
  await store.write({ fm: fm("REQ-iso", "Requirement", "Exports use ISO dates", { status: "approved" }), body: "# Exports use ISO dates\n" });
  await store.write({ fm: fm("EPIC-iso", "Epic", "ISO dates", { attrs: { state: "backlog" }, edges: { derived_from: ["CR-iso"] } }), body: "# ISO dates\n\n## Summary\n<!-- kbx:auto:summary -->\nDelivers the CR.\n<!-- /kbx:auto:summary -->\n" });
  await store.write({
    fm: fm("STORY-iso", "Story", "Add ISO dates", { attrs: { state: "todo" }, edges: { part_of: ["EPIC-iso"], satisfies: ["REQ-iso"] } }),
    body: "# Add ISO dates\n\n## Summary\n<!-- kbx:auto:summary -->\nUpdate [Exports use ISO dates](../../requirements/REQ-iso.md).\n<!-- /kbx:auto:summary -->\n\n## Notes\n",
  });
  await store.write({ fm: fm("TASK-iso-impl", "Task", "Implement", { attrs: { state: "backlog" }, edges: { part_of: ["STORY-iso"] } }), body: "# Implement\n" });
  await store.write({ fm: fm("TASK-iso-tests", "Task", "Tests", { attrs: { state: "backlog" }, edges: { part_of: ["STORY-iso"], depends_on: ["TASK-iso-impl"] } }), body: "# Tests\n" });
  await store.write({ fm: fm("STORY-other", "Story", "Unrelated", { attrs: { state: "todo" } }), body: "# Unrelated\n" });
  return { root, store, done: () => rm(root, { recursive: true, force: true }) };
}

/** In-memory tracker with a Jira-like workflow (backlog and todo share "To Do"). */
function memTracker() {
  const issues = new Map();
  const links = [];
  const calls = [];
  let n = 0;
  const to = { backlog: "To Do", todo: "To Do", "in-progress": "In Progress", "in-review": "In Progress", done: "Done" };
  return {
    issues,
    links,
    calls,
    kind: "jira",
    label: "mem",
    async create(item) {
      const key = `M-${++n}`;
      issues.set(key, { ...item, native: "To Do", assignee: "" });
      calls.push(["create", key]);
      return { key, url: `https://mem/${key}`, native: "To Do" };
    },
    async update(ref, item) {
      Object.assign(issues.get(ref.key), { title: item.title, body: item.body });
      calls.push(["update", ref.key]);
    },
    async setState(ref, _item, native) {
      issues.get(ref.key).native = native;
      calls.push(["state", ref.key, native]);
      return native;
    },
    async read(refs) {
      return new Map(refs.filter((r) => issues.has(r.key)).map((r) => [r.key, { native: issues.get(r.key).native, assignee: issues.get(r.key).assignee }]));
    },
    async link(item, blocker) {
      links.push([item.key, blocker.key]);
    },
    toNative: (_t, s) => to[s],
    fromNative: (_t, native) => Object.keys(to).find((k) => to[k] === native),
  };
}

test("selectItems: CR scope picks its epic tree, parents and dependencies first", async () => {
  const { store, done } = await kb();
  try {
    const { nodes } = await store.loadAll();
    assert.deepEqual(
      selectItems(nodes, ["CR-iso"]).map((n) => n.fm.id),
      ["EPIC-iso", "STORY-iso", "TASK-iso-impl", "TASK-iso-tests"],
    );
    assert.equal(selectItems(nodes).length, 5);
  } finally {
    await done();
  }
});

test("syncTracker: creates the tree, then merges state three ways", async () => {
  const { root, store, done } = await kb();
  try {
    const t = memTracker();
    await assert.rejects(syncTracker({ store, tracker: t, name: "github" }), /git host/, "external.github holds pull requests");
    const kbUrl = "https://github.com/acme/shop/blob/main/kb";
    const dry = await syncTracker({ store, tracker: t, name: "jira", scope: ["CR-iso"], dryRun: true, kbUrl });
    assert.equal(dry.changes.filter((c) => c.action === "create").length, 4);
    assert.equal(t.issues.size, 0, "dry run writes nothing");
    assert.equal(await readSyncFile(store, "jira"), undefined);

    const r1 = await syncTracker({ store, tracker: t, name: "jira", scope: ["CR-iso"], kbUrl, now: () => "T1" });
    assert.deepEqual(r1.changes.map((c) => `${c.action} ${c.id}`), ["create EPIC-iso", "create STORY-iso", "create TASK-iso-impl", "create TASK-iso-tests"]);
    const story = t.issues.get("M-2");
    assert.equal(story.parent.ref.key, "M-1", "story under the epic");
    assert.equal(t.issues.get("M-3").parent.ref.key, "M-2", "task under the story");
    assert.deepEqual(t.links, [["M-4", "M-3"]], "tests task blocked by the implementation task");
    assert.match(story.body, /Update \[Exports use ISO dates\]\(https:\/\/github\.com\/acme\/shop\/blob\/main\/kb\/requirements\/REQ-iso\.md\)\./, "KB links resolved");
    assert.match(story.body, /Part of: \[ISO dates\]\(https:\/\/mem\/M-1\)/);
    assert.ok(!/kbx:auto|## Notes/.test(story.body), "markers and empty sections dropped");
    const sf = await readSyncFile(store, "jira");
    assert.deepEqual(Object.keys(sf.items), ["EPIC-iso", "STORY-iso", "TASK-iso-impl", "TASK-iso-tests"]);
    assert.equal(sf.items["STORY-iso"].state, "todo");
    const { nodes } = await store.loadAll();
    assert.equal(nodes.find((n) => n.fm.id === "STORY-iso").fm.external.jira, "M-2");
    assert.match(await readFile(path.join(root, "kb/_meta/export/jira.json"), "utf8"), /"key": "M-2"/);

    // nothing changed → nothing happens
    t.calls.length = 0;
    const r2 = await syncTracker({ store, tracker: t, name: "jira", scope: ["CR-iso"], kbUrl });
    assert.deepEqual(r2.changes, []);
    assert.equal(r2.unchanged, 4);

    // tracker moved the story, someone assigned it; the KB moved the epic and edited the task title
    t.issues.get("M-2").native = "In Progress";
    t.issues.get("M-2").assignee = "Ann";
    const write = async (id, f) => {
      const n = (await store.loadAll()).nodes.find((x) => x.fm.id === id);
      await store.write(f(n));
    };
    await write("EPIC-iso", (n) => ({ ...n, fm: { ...n.fm, attrs: { ...n.fm.attrs, state: "in-progress" } } }));
    await write("TASK-iso-impl", (n) => ({ ...n, fm: { ...n.fm, title: "Implement ISO dates" } }));
    const r3 = await syncTracker({ store, tracker: t, name: "jira", kbUrl });
    const got = Object.fromEntries(r3.changes.map((c) => [`${c.action} ${c.id}`, c.detail]));
    assert.ok(got["pull-state STORY-iso"], JSON.stringify(r3.changes));
    assert.equal(got["assignee STORY-iso"], "Ann");
    assert.ok(got["push-state EPIC-iso"]);
    assert.ok(got["update TASK-iso-impl"]);
    assert.ok(got["create STORY-other"], "unscoped run picks up the rest");
    assert.equal(t.issues.get("M-1").native, "In Progress");
    assert.equal(t.issues.get("M-3").title, "Implement ISO dates");
    const after = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    assert.equal(after.get("STORY-iso").fm.attrs.state, "in-progress");
    assert.equal(after.get("STORY-iso").fm.attrs.assignee, "Ann");

    // both sides move: conflict unless a side is preferred
    t.issues.get("M-2").native = "Done";
    await write("STORY-iso", (n) => ({ ...n, fm: { ...n.fm, attrs: { ...n.fm.attrs, state: "blocked" } } }));
    const r4 = await syncTracker({ store, tracker: t, name: "jira", scope: ["STORY-iso"], kbUrl });
    assert.equal(r4.changes.find((c) => c.id === "STORY-iso").action, "conflict");
    const r5 = await syncTracker({ store, tracker: t, name: "jira", scope: ["STORY-iso"], prefer: "tracker", kbUrl });
    assert.equal(r5.changes.find((c) => c.id === "STORY-iso").action, "pull-state");
    assert.equal((await store.loadAll()).nodes.find((n) => n.fm.id === "STORY-iso").fm.attrs.state, "done");

    // backlog and todo share "To Do": moving backlog → todo in the KB needs no tracker call
    t.calls.length = 0;
    await write("TASK-iso-tests", (n) => ({ ...n, fm: { ...n.fm, attrs: { ...n.fm.attrs, state: "todo" } } }));
    const r6 = await syncTracker({ store, tracker: t, name: "jira", scope: ["TASK-iso-tests"], kbUrl });
    assert.deepEqual(r6.changes, []);
    assert.deepEqual(t.calls, []);
    assert.equal((await readSyncFile(store, "jira")).items["TASK-iso-tests"].state, "todo");
  } finally {
    await done();
  }
});

function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    for (const [re, res] of routes) {
      if (re.test(`${init.method} ${url}`)) {
        const v = typeof res === "function" ? res(JSON.parse(init.body ?? "null")) : res;
        return v === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(v), { status: 200 });
      }
    }
    return new Response("not found", { status: 404 });
  };
  return { f, calls };
}

const item = (o) => ({ kbxId: "STORY-x", type: "Story", title: "Add ISO dates", body: "## Summary\n**Bold** text", dependsOn: [], ...o });

test("Jira: create under the epic, transition by name or category, links", async () => {
  const { f, calls } = fakeFetch([
    [/^POST .*\/rest\/api\/2\/issue$/, { id: "100", key: "SHOP-7" }],
    [/^GET .*\/issue\/SHOP-7\?fields=status,assignee/, { fields: { status: { name: "Backlog", statusCategory: { key: "new" } }, assignee: { displayName: "Ann" } } }],
    [/^GET .*\/issue\/SHOP-7\/transitions/, { transitions: [{ id: "21", name: "Start", to: { name: "Doing", statusCategory: { key: "indeterminate" } } }, { id: "31", name: "Finish", to: { name: "Done", statusCategory: { key: "done" } } }] }],
    [/^POST .*\/transitions/, null],
    [/^POST .*\/issueLink/, null],
  ]);
  const t = createTracker({ config: { kind: "jira", url: "https://acme.atlassian.net/", project: "SHOP" }, env: { JIRA_EMAIL: "a@b.c", JIRA_API_TOKEN: "tok" }, fetch: f });
  assert.equal(t.label, "jira acme.atlassian.net/SHOP");
  const ref = await t.create(item({ parent: { ref: { key: "SHOP-1", url: "u" }, type: "Epic" } }));
  assert.deepEqual(ref, { key: "SHOP-7", id: "100", url: "https://acme.atlassian.net/browse/SHOP-7", native: "Backlog" });
  const create = calls[0];
  assert.equal(create.headers.Authorization, `Basic ${Buffer.from("a@b.c:tok").toString("base64")}`);
  assert.deepEqual(create.body.fields.parent, { key: "SHOP-1" });
  assert.equal(create.body.fields.issuetype.name, "Story");
  assert.equal(create.body.fields.description, "h2. Summary\n\n*Bold* text");
  // "In Progress" is not in this workflow: falls back to the indeterminate category
  assert.equal(await t.setState(ref, item(), "In Progress"), "Doing");
  assert.deepEqual(calls.at(-1).body, { transition: { id: "21" } });
  assert.equal(t.fromNative("Story", "Doing"), "in-progress", "unmapped name → category");
  assert.equal(t.fromNative("Story", "Backlog"), "backlog");
  await t.link({ key: "SHOP-8" }, { key: "SHOP-7" });
  assert.deepEqual(calls.at(-1).body, { type: { name: "Blocks" }, inwardIssue: { key: "SHOP-8" }, outwardIssue: { key: "SHOP-7" } });
  // sub-task parent; bug under a story gets no parent field
  await t.create(item({ type: "Task", parent: { ref: { key: "SHOP-7" }, type: "Story" } }));
  assert.equal(calls.filter((c) => c.method === "POST" && /issue$/.test(c.url)).at(-1).body.fields.issuetype.name, "Sub-task");
  await t.create(item({ type: "Bug", parent: { ref: { key: "SHOP-7" }, type: "Story" } }));
  assert.equal(calls.filter((c) => c.method === "POST" && /issue$/.test(c.url)).at(-1).body.fields.parent, undefined);
  assert.throws(() => createTracker({ config: { kind: "jira", url: "u", project: "P" }, env: {} }), /JIRA_API_TOKEN or JIRA_TOKEN/);
  const server = createTracker({ config: { kind: "jira", url: "https://jira.acme", project: "P" }, env: { JIRA_TOKEN: "pat" }, fetch: f });
  await server.read([]);
  assert.ok(server);
});

test("Azure Boards: JSON Patch create with parent, process states, batch read", async () => {
  const { f, calls } = fakeFetch([
    [/^POST .*\/_apis\/wit\/workitems\/\$User%20Story/, { id: 42, fields: { "System.State": "New" }, _links: { html: { href: "https://dev.azure.com/acme/Shop/_workitems/edit/42" } } }],
    [/^PATCH .*\/workitems\/42\?/, (ops) => ({ id: 42, fields: { "System.State": ops.find((o) => o.path === "/fields/System.State")?.value ?? "New" } })],
    [/^GET .*\/workitems\?ids=42,43/, { value: [{ id: 42, fields: { "System.State": "Active", "System.AssignedTo": { displayName: "Bo" } } }, null] }],
  ]);
  const t = createTracker({ config: { kind: "azure", url: "https://dev.azure.com/acme", project: "Shop" }, env: { AZURE_DEVOPS_EXT_PAT: "pat" }, fetch: f });
  const ref = await t.create(item({ parent: { ref: { key: "41", id: "https://dev.azure.com/acme/_apis/wit/workItems/41" }, type: "Epic" } }));
  assert.equal(ref.key, "42");
  assert.equal(ref.native, "New");
  const c = calls[0];
  assert.equal(c.headers["Content-Type"], "application/json-patch+json");
  assert.equal(c.headers.Authorization, `Basic ${Buffer.from(":pat").toString("base64")}`);
  assert.deepEqual(c.body.find((o) => o.path === "/relations/-").value, { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://dev.azure.com/acme/_apis/wit/workItems/41" });
  assert.equal(c.body.find((o) => o.path === "/fields/System.Description").value, "<h2>Summary</h2>\n<p><strong>Bold</strong> text</p>");
  assert.equal(t.toNative("Story", "in-review"), "Resolved");
  assert.equal(t.toNative("Task", "in-review"), "Active", "Agile tasks have no Resolved");
  assert.equal(t.fromNative("Story", "new"), "backlog");
  assert.equal(await t.setState(ref, item(), "Active"), "Active");
  const r = await t.read([{ key: "42" }, { key: "43" }]);
  assert.deepEqual(r.get("42"), { native: "Active", assignee: "Bo" });
  assert.equal(r.has("43"), false, "deleted items are missing, not errors");
  const scrum = createTracker({ config: { kind: "azure", url: "https://dev.azure.com/acme", project: "Shop", process: "scrum", statusMap: { todo: "Ready" } }, env: { AZURE_DEVOPS_TOKEN: "p" }, fetch: f });
  assert.equal(scrum.toNative("Story", "todo"), "Ready", "config overrides the process");
  assert.equal(scrum.toNative("Task", "in-progress"), "In Progress");
});

test("Linear: team states drive the mapping; sub-issues and relations by id", async () => {
  const states = [
    { id: "s0", name: "Backlog", type: "backlog" },
    { id: "s1", name: "Todo", type: "unstarted" },
    { id: "s2", name: "In Progress", type: "started" },
    { id: "s3", name: "In Review", type: "started" },
    { id: "s4", name: "Done", type: "completed" },
    { id: "s5", name: "Canceled", type: "canceled" },
  ];
  const { f, calls } = fakeFetch([
    [
      /^POST https:\/\/api\.linear\.app\/graphql$/,
      (b) => {
        if (b.query.includes("teams(")) return { data: { teams: { nodes: [{ id: "team1", key: "ENG", states: { nodes: states } }] } } };
        if (b.query.includes("issueCreate")) return { data: { issueCreate: { success: true, issue: { id: "uuid-9", identifier: "ENG-9", url: "https://linear.app/acme/issue/ENG-9", state: { name: "Backlog" } } } } };
        if (b.query.includes("issues(")) return { data: { issues: { nodes: [{ id: "uuid-9", identifier: "ENG-9", state: { name: "In Review" }, assignee: { displayName: "Cy" } }] } } };
        return { data: { issueUpdate: { success: true }, issueRelationCreate: { success: true } } };
      },
    ],
  ]);
  const t = createTracker({ config: { kind: "linear", team: "ENG" }, env: { LINEAR_API_KEY: "lin_api_x" }, fetch: f });
  await t.prepare();
  const ref = await t.create(item({ parent: { ref: { key: "ENG-1", id: "uuid-1" }, type: "Epic" } }));
  assert.deepEqual(ref, { key: "ENG-9", id: "uuid-9", url: "https://linear.app/acme/issue/ENG-9", native: "Backlog" });
  assert.equal(calls[0].headers.Authorization, "lin_api_x");
  const input = calls[1].body.variables.input;
  assert.equal(input.parentId, "uuid-1");
  assert.equal(input.description, "## Summary\n**Bold** text", "markdown stays markdown");
  assert.equal(t.toNative("Story", "in-review"), "In Review");
  assert.equal(t.toNative("Story", "in-progress"), "In Progress");
  assert.equal(t.toNative("Story", "cancelled"), "Canceled");
  assert.equal(t.fromNative("Story", "In Review"), "in-review");
  assert.equal(t.fromNative("Story", "Todo"), "todo");
  assert.equal(await t.setState(ref, item(), "Done"), "Done");
  assert.deepEqual(calls.at(-1).body.variables, { id: "uuid-9", input: { stateId: "s4" } });
  const r = await t.read([{ key: "ENG-9", id: "uuid-9" }]);
  assert.deepEqual(r.get("ENG-9"), { native: "In Review", assignee: "Cy" });
  await t.link({ key: "ENG-9", id: "uuid-9" }, { key: "ENG-1", id: "uuid-1" });
  assert.deepEqual(calls.at(-1).body.variables.input, { issueId: "uuid-1", relatedIssueId: "uuid-9", type: "blocks" });
});

test("GitHub Issues: labels carry open states, close reasons carry done/cancelled, sub-issues", async () => {
  let issue = { id: 555, number: 12, html_url: "https://github.com/acme/shop/issues/12", state: "open", labels: [{ name: "kbx" }, { name: "story" }] };
  const { f, calls } = fakeFetch([
    [/^POST .*\/repos\/acme\/shop\/issues$/, () => issue],
    [/^POST .*\/issues\/3\/sub_issues$/, {}],
    [/^GET .*\/issues\/12$/, () => issue],
    [/^PATCH .*\/issues\/12$/, (b) => (issue = { ...issue, ...b, labels: (b.labels ?? issue.labels).map((l) => (typeof l === "string" ? { name: l } : l)) })],
  ]);
  const t = createTracker({ config: { kind: "github", repo: "acme/shop" }, env: { GH_TOKEN: "ght" }, fetch: f });
  const ref = await t.create(item({ parent: { ref: { key: "3", id: "333" }, type: "Epic" } }));
  assert.deepEqual(ref, { key: "12", id: "555", url: "https://github.com/acme/shop/issues/12", native: "open:" });
  assert.deepEqual(calls[0].body.labels, ["kbx", "story"]);
  assert.deepEqual(calls[1].body, { sub_issue_id: 555 });
  assert.equal(await t.setState(ref, item(), t.toNative("Story", "in-progress")), "open:in-progress");
  assert.deepEqual(calls.at(-1).body.labels, ["kbx", "story", "kbx:in-progress"]);
  assert.equal(await t.setState(ref, item(), t.toNative("Story", "done")), "closed:completed");
  assert.deepEqual(calls.at(-1).body, { state: "closed", labels: ["kbx", "story"], state_reason: "completed" });
  assert.equal(t.fromNative("Story", "closed:not_planned"), "cancelled");
  assert.equal(t.fromNative("Story", "open:"), "todo", "reopened without a state label");
  assert.equal(await t.setState(ref, item(), "open:todo"), "open:todo");
  assert.equal(calls.at(-1).body.state_reason, "reopened");
});

/** In-memory Confluence: content API with versions, titles unique per space, labels. */
function fakeConfluence() {
  const pages = new Map();
  const calls = [];
  let next = 100;
  const f = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push(`${method} ${u.pathname}${u.search}`);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
    const view = (p) => ({ ...p, _links: { webui: `/spaces/KB/pages/${p.id}` }, metadata: { labels: { results: p.labels.map((name) => ({ name })) } } });
    const att = u.pathname.match(/^\/wiki\/rest\/api\/content\/(\d+)\/child\/attachment$/);
    if (att) {
      const p = pages.get(att[1]);
      if (!p) return new Response("gone", { status: 404 });
      p.files ??= new Map();
      if (method === "GET") return json({ results: [...p.files.keys()].map((title) => ({ title })) });
      if (init.headers["X-Atlassian-Token"] !== "no-check") return new Response("XSRF check failed", { status: 403 });
      const file = init.body.get("file");
      p.files.set(file.name, Buffer.from(await file.arrayBuffer()));
      return json({ results: [{ title: file.name }] });
    }
    const m = u.pathname.match(/^\/wiki\/rest\/api\/content(?:\/(\d+))?$/);
    if (!m) return new Response("no route", { status: 404 });
    if (method === "GET" && m[1]) return pages.has(m[1]) ? json(view(pages.get(m[1]))) : new Response("gone", { status: 404 });
    if (method === "GET") return json({ results: [...pages.values()].filter((p) => p.title === u.searchParams.get("title")).map(view) });
    const b = JSON.parse(init.body);
    if (method === "POST") {
      if ([...pages.values()].some((p) => p.title === b.title)) return new Response("A page with this title already exists", { status: 400 });
      const p = { id: String(next++), title: b.title, parent: b.ancestors?.[0]?.id, body: b.body.storage.value, version: { number: 1 }, labels: b.metadata.labels.map((l) => l.name) };
      pages.set(p.id, p);
      return json(view(p));
    }
    const p = pages.get(m[1]);
    if (b.version.number !== p.version.number + 1) return new Response("version conflict", { status: 409 });
    Object.assign(p, { title: b.title, parent: b.ancestors?.[0]?.id, body: b.body.storage.value, version: { number: b.version.number } });
    return json(view(p));
  };
  return { f, pages, calls, byTitle: (t) => [...pages.values()].find((p) => p.title === t) };
}

test("Confluence: page tree, page links, conflicts on Confluence edits, orphans", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-confluence-"));
  try {
    const store = new KbStore(root);
    const fm = (id, type, title, extra = {}) => ({ id, type, title, status: "verified", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] }, ...extra });
    await store.write({ fm: fm("REQ-export", "Requirement", "Export orders"), body: "# Export orders\n\n## Summary\nManagers export orders. Uses [Order](../data/entities/ENT-order.md) and ![flow](../_assets/x.svg).\n\n## Empty\n\n## Flow\n```mermaid\nflowchart LR\n  a --> b\n```\n" });
    await store.write({ fm: fm("ENT-order", "Entity", "Order"), body: "# Order\n\n## Summary\n<!-- kbx:auto:summary -->\nAn order.<br>Placed by a customer.\n<!-- /kbx:auto:summary -->\n" });
    await store.write({ fm: fm("STORY-x", "Story", "Some story"), body: "# Some story\n" });
    await mkdir(store.abs("_docs"), { recursive: true });
    await writeFile(store.abs("_docs/hld.md"), "<!-- generated -->\n# High-Level Design: Shop\n\nSee [Export orders](../requirements/REQ-export.md).\n");
    const config = { baseUrl: "https://acme.atlassian.net/wiki", space: "KB", parentId: "1" };

    // pages: tree order, work items left to trackers, page links by title
    const pages = buildPages({ nodes: (await store.loadAll()).nodes, docs: [{ name: "hld", path: "_docs/hld.md", markdown: await readFile(store.abs("_docs/hld.md"), "utf8") }], product: "shop", config });
    assert.deepEqual(pages.map((p) => [p.key, p.parent ?? "-"]), [["root", "-"], ["dir:_docs", "root"], ["dir:_docs/technical", "dir:_docs"], ["doc:hld", "dir:_docs/technical"], ["dir:data", "root"], ["ENT-order", "dir:data"], ["dir:requirements", "root"], ["REQ-export", "dir:requirements"]]);
    const req = pages.find((p) => p.key === "REQ-export").storage;
    assert.match(req, /<ac:link><ri:page ri:content-title="Order" \/><ac:link-body>Order<\/ac:link-body><\/ac:link>/);
    assert.match(req, /<ac:structured-macro ac:name="code"><ac:parameter ac:name="title">Diagram \(Mermaid\)<\/ac:parameter><ac:plain-text-body><!\[CDATA\[flowchart LR\n  a --> b\]\]>/);
    assert.match(req, /<em>flow \(image in the KB: _assets\/x\.svg\)<\/em>/);
    assert.doesNotMatch(req, /Empty|kbx:auto|<br>/);
    assert.match(pages.find((p) => p.key === "ENT-order").storage, /An order\.<br\/>Placed by a customer\./);
    assert.match(pages.find((p) => p.key === "doc:hld").storage, /ri:content-title="Export orders"/);
    assert.equal(pages.find((p) => p.key === "doc:hld").title, "High-Level Design: Shop");

    // dry run: no client, no network, nothing written
    const dry = await publishConfluence({ store, config, product: "shop", dryRun: true });
    assert.equal(dry.changes.filter((c) => c.action === "create").length, 8);
    assert.equal(await readPublishFile(store), undefined);

    // publish
    const cf = fakeConfluence();
    const client = createConfluence({ config, env: { CONFLUENCE_API_TOKEN: "t", CONFLUENCE_EMAIL: "me@acme.test" }, fetch: cf.f });
    const r1 = await publishConfluence({ store, client, config, product: "shop", now: () => "2026-12-06" });
    assert.deepEqual(r1.changes.map((c) => c.action), Array(8).fill("create"));
    assert.equal(cf.byTitle("shop knowledge base").parent, "1");
    assert.equal(cf.byTitle("Order").parent, cf.byTitle("shop · Data").id);
    assert.deepEqual(cf.byTitle("Order").labels, ["kbx"]);
    const file = await readPublishFile(store);
    assert.equal(file.pages["ENT-order"].url, `https://acme.atlassian.net/wiki/spaces/KB/pages/${cf.byTitle("Order").id}`);

    // nothing changed: no requests at all
    cf.calls.length = 0;
    const r2 = await publishConfluence({ store, client, config, product: "shop" });
    assert.deepEqual([r2.changes.length, r2.unchanged, cf.calls.length], [0, 8, 0]);

    // KB edit → update; someone edited the Order page in Confluence → conflict until --force
    const ent = (await store.loadAll()).nodes.find((n) => n.fm.id === "ENT-order");
    await store.write({ ...ent, body: ent.body.replace("An order.", "A customer order.") });
    const reqN = (await store.loadAll()).nodes.find((n) => n.fm.id === "REQ-export");
    await store.write({ ...reqN, body: reqN.body.replace("Managers export orders.", "Managers export orders as CSV.") });
    cf.byTitle("Order").version.number = 5;
    const r3 = await publishConfluence({ store, client, config, product: "shop" });
    assert.deepEqual(r3.changes.map((c) => [c.key, c.action]), [["ENT-order", "conflict"], ["REQ-export", "update"]]);
    assert.match(cf.byTitle("Export orders").body, /as CSV/);
    assert.doesNotMatch(cf.byTitle("Order").body, /customer order/);
    const r4 = await publishConfluence({ store, client, config, product: "shop", force: true });
    assert.equal(r4.changes.find((c) => c.key === "ENT-order").action, "update");
    assert.match(cf.byTitle("Order").body, /customer order/);
    assert.equal((await readPublishFile(store)).pages["ENT-order"].version, 6);
    assert.deepEqual(r4.changes.map((c) => c.key), ["ENT-order"], "--force rewrites only what differs");
    // --force also restores a page edited in Confluence whose KB content did not change
    const exp = cf.byTitle("Export orders");
    exp.version.number++;
    exp.body = "edited";
    const rf = await publishConfluence({ store, client, config, product: "shop", force: true });
    assert.deepEqual(rf.changes.map((c) => [c.key, c.action]), [["REQ-export", "update"]]);
    assert.match(cf.byTitle("Export orders").body, /as CSV/);

    // a page kbx did not create already has a new node's title; a removed node is reported, not deleted
    cf.pages.set("9", { id: "9", title: "Invoice", body: "theirs", version: { number: 3 }, labels: [] });
    await store.write({ fm: fm("ENT-invoice", "Entity", "Invoice"), body: "# Invoice\n" });
    await store.remove(reqN.path);
    const r5 = await publishConfluence({ store, client, config, product: "shop" });
    const by = Object.fromEntries(r5.changes.map((c) => [c.key, c.action]));
    assert.equal(by["ENT-invoice"], "conflict");
    assert.equal(by["REQ-export"], "orphan");
    assert.equal(cf.pages.get("9").body, "theirs");
    assert.ok(cf.byTitle("Export orders"), "orphans are left in Confluence");

    // credentials: required; Data Center PAT is a bearer token
    assert.throws(() => createConfluence({ config, env: {} }), /CONFLUENCE_API_TOKEN/);
    let auth;
    const dc = createConfluence({ config: { ...config, baseUrl: "https://wiki.acme.test" }, env: { CONFLUENCE_API_TOKEN: "pat" }, fetch: async (_u, i) => ((auth = i.headers.Authorization), new Response("{}", { status: 404 })) });
    assert.equal(await dc.get("1"), undefined);
    assert.equal(auth, "Bearer pat");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Confluence: documents in reading order, capability BRDs under their page, start here, the kinds readers use", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-confluence-tree-"));
  try {
    const store = new KbStore(root);
    const fm = (id, type, title) => ({ id, type, title, status: "verified", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] } });
    await store.write({ fm: fm("CAP-billing", "Capability", "Billing"), body: "# Billing\n\n## Summary\nPay for plans.\n" });
    await store.write({ fm: fm("ENT-plan", "Entity", "Plan"), body: "# Plan\n\n## Summary\nA plan.\n" });
    await store.write({ fm: fm("COMP-button", "Component", "Button"), body: "# Button\n" });
    await store.write({ fm: fm("STK-ann", "Stakeholder", "Ann"), body: "# Ann\n" });
    const docs = { "book.md": "# The book", "brd.md": "# BRD: Shop", "tdd.md": "# TDD: Shop", "hld.md": "# HLD: Shop", "lld.md": "# LLD: Shop", "test-strategy.md": "# Test strategy", "openapi.json": "{}",
      "capabilities/CAP-billing/index.md": "# Billing\n\nIts documents: [Business Requirements](brd.md)", "capabilities/CAP-billing/brd.md": "# Business requirements: Billing",
      "modules/payments/brd.md": "# BRD: Payments", "modules/payments/tdd.md": "# TDD: Payments", "services/api/tdd.md": "# TDD: API" };
    for (const [f, t] of Object.entries(docs)) {
      await mkdir(path.dirname(store.abs(`_docs/${f}`)), { recursive: true });
      await writeFile(store.abs(`_docs/${f}`), t + "\n");
    }
    const composed = await readComposedDocs(store);
    assert.deepEqual(composed.map((d) => d.name).sort(), ["book", "brd", "capabilities/CAP-billing/brd", "capabilities/CAP-billing/index", "hld", "lld", "modules/payments/brd", "modules/payments/tdd", "services/api/tdd", "tdd", "test-strategy"]);
    const pages = buildPages({ nodes: (await store.loadAll()).nodes, docs: composed, product: "Shop", config: { baseUrl: "https://x.test/wiki", space: "KB" } });
    const under = (k) => pages.filter((p) => p.parent === k).map((p) => p.key);
    assert.deepEqual(under("dir:_docs"), ["dir:_docs/business", "dir:_docs/technical", "dir:_docs/planning"]);
    assert.deepEqual(under("dir:_docs/business"), ["doc:book", "doc:brd", "doc:capabilities/CAP-billing/index", "doc:modules/payments/brd"]);
    assert.deepEqual(under("doc:capabilities/CAP-billing/index"), ["doc:capabilities/CAP-billing/brd"]);
    assert.deepEqual(under("dir:_docs/technical"), ["doc:tdd", "doc:hld", "doc:services/api/tdd", "doc:modules/payments/tdd", "doc:lld"]);
    assert.deepEqual(under("dir:_docs/planning"), ["doc:test-strategy"]);
    const keys = pages.map((p) => p.key);
    assert.ok(keys.indexOf("doc:capabilities/CAP-billing/index") < keys.indexOf("doc:capabilities/CAP-billing/brd"), "parents before children");
    // the document keeps its title; the KB page of the same name gets its id
    assert.equal(pages.find((p) => p.key === "doc:capabilities/CAP-billing/index").title, "Billing");
    assert.equal(pages.find((p) => p.key === "CAP-billing").title, "Billing (CAP-billing)");
    assert.match(pages.find((p) => p.key === "doc:capabilities/CAP-billing/index").storage, /ri:content-title="Business requirements: Billing"/);
    // components and people's names are not published unless asked for
    assert.ok(!keys.includes("COMP-button") && !keys.includes("STK-ann"));
    assert.ok(!DEFAULT_TYPES.includes("Stakeholder") && !DEFAULT_TYPES.includes("SecurityControl"));
    const all = buildPages({ nodes: (await store.loadAll()).nodes, docs: composed, product: "Shop", config: { baseUrl: "https://x.test/wiki", space: "KB", types: ["all"] } });
    assert.ok(all.some((p) => p.key === "COMP-button") && all.some((p) => p.key === "STK-ann"));
    // start here: what to read first
    const start = pages.find((p) => p.key === "root").storage;
    assert.match(start, /<h2>Start here<\/h2>/);
    assert.match(start, /Business readers and new joiners[\s\S]*ri:content-title="The book"[\s\S]*ri:content-title="BRD: Shop"[\s\S]*Shop · Business documents/);
    assert.match(start, /Developers[\s\S]*ri:content-title="TDD: Shop"[\s\S]*ri:content-title="HLD: Shop"[\s\S]*Shop · Technical documents/);
    assert.match(start, /ri:content-title="Shop · Data"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Confluence diagrams: pictures attached with their code folded, code, a Mermaid app's macro", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-confluence-diagrams-"));
  try {
    const store = new KbStore(root);
    const fm = (id, type, title) => ({ id, type, title, status: "verified", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] } });
    const flow = "flowchart LR\n  a --> b";
    const broken = "flowchart LR\n  a -->";
    await store.write({ fm: fm("CAP-billing", "Capability", "Billing"), body: `# Billing\n\n## Flow\n\`\`\`mermaid\n${flow}\n\`\`\`\n\n## Other\n\`\`\`mermaid\n${broken}\n\`\`\`\n` });
    await mkdir(store.abs("_docs"), { recursive: true });
    await writeFile(store.abs("_docs/hld.md"), `# HLD: Shop\n\n\`\`\`mermaid\n${flow}\n\`\`\`\n`);
    assert.deepEqual(mermaidBlocks(`x\n\`\`\`mermaid\n${flow}\n\`\`\`\n`), [flow]);
    assert.equal(diagramFile(flow), diagramFile(flow));
    assert.notEqual(diagramFile(flow), diagramFile(broken));
    assert.equal(diagramMode({}), "picture+code");
    assert.equal(diagramMode({ diagrams: "macro" }), "picture+code", "no macro name: the default");
    const config = { baseUrl: "https://acme.atlassian.net/wiki", space: "KB" };
    const nodes = (await store.loadAll()).nodes;
    const docs = await readComposedDocs(store);
    const page = (cfg, drawn = new Set([flow])) => buildPages({ nodes, docs, product: "Shop", config: cfg, diagrams: { mode: diagramMode(cfg), macro: cfg.mermaidMacro, drawn } }).find((p) => p.key === "CAP-billing");

    const both = page(config);
    assert.match(both.storage, new RegExp(`<ac:image ac:alt="Diagram"><ri:attachment ri:filename="${diagramFile(flow)}" /></ac:image>`));
    assert.match(both.storage, /<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Diagram source \(Mermaid\)<\/ac:parameter><ac:rich-text-body><ac:structured-macro ac:name="code">/);
    assert.match(both.storage, /a -->\]\]>/, "a diagram that could not be drawn shows its code");
    assert.deepEqual([...both.pictures.keys()], [diagramFile(flow)]);
    const pic = page({ ...config, diagrams: "picture" });
    assert.match(pic.storage, /ri:attachment/);
    assert.doesNotMatch(pic.storage, /Diagram source/);
    const code = page({ ...config, diagrams: "code" });
    assert.doesNotMatch(code.storage, /ri:attachment/);
    assert.equal(code.pictures, undefined);
    const macro = page({ ...config, diagrams: "macro", mermaidMacro: "mermaid-cloud" });
    assert.match(macro.storage, /<ac:structured-macro ac:name="mermaid-cloud"><ac:plain-text-body><!\[CDATA\[flowchart LR\n  a --> b\]\]><\/ac:plain-text-body><\/ac:structured-macro>/);
    assert.doesNotMatch(macro.storage, /ri:attachment/);

    // publish: pictures drawn once per diagram, uploaded once per page, before the page is updated
    const cf = fakeConfluence();
    const client = createConfluence({ config, env: { CONFLUENCE_API_TOKEN: "t", CONFLUENCE_EMAIL: "me@acme.test" }, fetch: cf.f });
    const asked = [];
    const draw = async (codes) => (asked.push(codes), new Map(codes.filter((c) => c === flow).map((c) => [c, new Uint8Array([137, 80, 78, 71])])));
    const r1 = await publishConfluence({ store, client, config, product: "Shop", draw });
    assert.deepEqual(r1.changes.filter((c) => c.action === "error"), []);
    assert.deepEqual(asked, [[flow, broken]], "each diagram once, over all pages");
    assert.deepEqual([...cf.byTitle("Billing").files.keys()], [diagramFile(flow)]);
    assert.deepEqual([...cf.byTitle("HLD: Shop").files.keys()], [diagramFile(flow)]);
    assert.deepEqual([...cf.byTitle("Billing").files.get(diagramFile(flow))], [137, 80, 78, 71]);
    // nothing changed: no upload, no page write
    cf.calls.length = 0;
    await publishConfluence({ store, client, config, product: "Shop", draw });
    assert.deepEqual(cf.calls.filter((c) => !c.startsWith("GET")), []);
    // a changed diagram: its new picture is attached before the page is updated
    const cap = (await store.loadAll()).nodes.find((n) => n.fm.id === "CAP-billing");
    await store.write({ ...cap, body: cap.body.replace("a --> b", "a --> c") });
    const draw2 = async (codes) => new Map(codes.filter((c) => c !== broken).map((c) => [c, new Uint8Array([1])]));
    cf.calls.length = 0;
    const r3 = await publishConfluence({ store, client, config, product: "Shop", draw: draw2 });
    assert.deepEqual(r3.changes.map((c) => [c.key, c.action]), [["CAP-billing", "update"]]);
    const writes = cf.calls.filter((c) => !c.startsWith("GET"));
    assert.match(writes[0], /^POST .*\/child\/attachment$/);
    assert.match(writes[1], /^PUT /);
    assert.ok(cf.byTitle("Billing").files.has(diagramFile("flowchart LR\n  a --> c")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
