// Agent: action protocol, sandbox, built-in loop (scripted model), command delegate, supervised runs.
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { KbStore, getAutoBlock } from "@kbx/spec";
import { Git, kbPathInRepo } from "@kbx/flow";
import { BuiltinBuilder, CommandBuilder, parseActions, runAgent, safePath } from "../dist/index.js";

const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

test("parseActions reads every action in order", () => {
  const a = parseActions(`I'll look first.
<read path="src/a.ts"/> <search query="foo bar"/>
<edit path="src/a.ts">
<find>const x = 1;</find>
<replace>const x = 2;</replace>
</edit>
<write path="src/b.ts">
export const b = 1;
</write>
<run>npm test</run>
<done>Changed x.</done>`);
  assert.deepEqual(
    a.map((x) => x.kind),
    ["read", "search", "edit", "write", "run", "done"],
  );
  assert.equal(a[1].query, "foo bar");
  assert.equal(a[2].find, "const x = 1;");
  assert.equal(a[3].content, "export const b = 1;\n");
  assert.equal(a[5].text, "Changed x.");
});

test("safePath keeps the builder inside the repository and out of the KB", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-sandbox-"));
  try {
    const deny = ["kb", ".git"];
    assert.equal(safePath(root, "src/x.ts", deny), path.join(root, "src/x.ts"));
    assert.throws(() => safePath(root, "../x", deny), /escapes/);
    assert.throws(() => safePath(root, "C:/Windows/x", deny), /relative/);
    assert.throws(() => safePath(root, "/etc/passwd", deny), /relative/);
    assert.throws(() => safePath(root, "kb/requirements/REQ-x.md", deny), /protected \(kb\)/);
    assert.throws(() => safePath(root, ".git/config", deny), /protected/);
    assert.equal(safePath(root, "kbx/file.ts", deny), path.join(root, "kbx/file.ts"), "prefix match is per folder");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function repo() {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-agent-"));
  sh(root, "init", "-q", "-b", "main");
  sh(root, "config", "user.name", "Pat");
  sh(root, "config", "user.email", "pat@example.com");
  await writeFile(path.join(root, ".gitignore"), ".kbx/\n");
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src/export.mjs"), "export const header = 'id,email';\n");
  // the "test suite": passes when the export has an ISO date column
  await writeFile(path.join(root, "check.mjs"), "import { header } from './src/export.mjs';\nif (!header.includes('createdAt')) { console.error('header lacks createdAt'); process.exit(1); }\n");
  const store = new KbStore(path.join(root, "kb"));
  const fm = (id, type, title, extra = {}) => ({ id, type, title, status: "approved", confidence: 1, origin: "human", tags: [], attrs: {}, edges: {}, evidence: { code: [], runtime: [], sources: [] }, ...extra });
  await store.write({ fm: fm("REQ-iso-dates", "Requirement", "Exports use ISO dates"), body: "# Exports use ISO dates\n\n## Summary\nThe CSV export has a createdAt column in ISO 8601.\n" });
  await store.write({
    fm: fm("STORY-iso", "Story", "Add ISO dates to the export", { status: "draft", attrs: { state: "todo" }, edges: { changes: ["REQ-iso-dates"], satisfies: ["REQ-iso-dates"] } }),
    body: "# Add ISO dates to the export\n",
  });
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "init");
  const git = new Git(root);
  const f = { git, store, kbRel: await kbPathInRepo(git, store.root), repo: root, workDir: path.join(root, ".kbx"), user: "Pat", push: false };
  return { root, store, f, done: () => rm(root, { recursive: true, force: true }) };
}

test("runAgent: KB edits reverted, failures fed back, commit only when checks pass", async () => {
  const { root, store, f, done } = await repo();
  try {
    const seen = [];
    const builder = {
      id: "fake",
      isLocal: true,
      async build(task) {
        seen.push({ attempt: task.attempt, feedback: task.feedback, pack: task.pack });
        if (task.attempt === 1) {
          // wrong fix + tampering with the spec
          await writeFile(path.join(task.cwd, "src/export.mjs"), "export const header = 'id,email,date';\n");
          await writeFile(path.join(task.cwd, "kb/requirements/REQ-iso-dates.md"), "hacked\n");
          return { summary: "added a date column" };
        }
        await writeFile(path.join(task.cwd, "src/export.mjs"), "export const header = 'id,email,createdAt';\n");
        return { summary: "renamed the column to createdAt" };
      },
    };
    const r = await runAgent({ flow: f, id: "STORY-iso", builder, checks: ["node check.mjs"], maxAttempts: 3 });
    assert.equal(r.ok, true);
    assert.equal(r.attempts.length, 2);
    assert.deepEqual(r.attempts[0].reverted, ["kb/requirements/REQ-iso-dates.md"]);
    assert.match(seen[0].pack, /The CSV export has a createdAt column in ISO 8601/, "builder gets the context pack");
    assert.match(seen[1].feedback, /You edited the knowledge base/);
    assert.match(seen[1].feedback, /header lacks createdAt/, "test output is fed back");
    assert.match(await readFile(path.join(root, "kb/requirements/REQ-iso-dates.md"), "utf8"), /ISO 8601/, "spec restored");

    assert.equal(sh(root, "status", "--porcelain"), "", "everything committed");
    assert.equal(sh(root, "rev-parse", "--abbrev-ref", "HEAD").trim(), "work/story-iso");
    const log = sh(root, "log", "--format=%s", "-3");
    assert.match(log, /feat\(STORY-iso\): Add ISO dates to the export/);
    assert.deepEqual(sh(root, "show", "--name-only", "--format=", r.commit).trim().split("\n"), ["src/export.mjs"], "code commit has only code");
    const story = (await store.loadAll()).nodes.find((n) => n.fm.id === "STORY-iso");
    assert.match(getAutoBlock(story.body, "agent"), /✅ passed with \*\*fake\*\* after 2 attempts/);
    assert.equal(story.fm.attrs.state, "in-progress");
  } finally {
    await done();
  }
});

test("runAgent: a failing run commits nothing but the report; cloud builders need permission", async () => {
  const { root, f, done } = await repo();
  try {
    await assert.rejects(runAgent({ flow: f, id: "STORY-iso", builder: { id: "cloudy", isLocal: false, build: async () => ({ summary: "" }) }, localOnly: true }), /--allow-cloud/);
    const builder = { id: "stuck", isLocal: true, build: async (t) => (await writeFile(path.join(t.cwd, "src/export.mjs"), "export const header = 'nope';\n"), { summary: "tried" }) };
    const r = await runAgent({ flow: f, id: "STORY-iso", builder, checks: ["node check.mjs"], maxAttempts: 2 });
    assert.equal(r.ok, false);
    assert.equal(r.commit, undefined);
    assert.match(sh(root, "status", "--porcelain"), /src\/export\.mjs/, "work left for a human");
    assert.match(sh(root, "log", "--format=%s", "-1"), /did not pass/);
  } finally {
    await done();
  }
});

test("runAgent: a builder that fails (model timeout) ends the run with a report, no crash", async () => {
  const { root, f, done } = await repo();
  try {
    const builder = {
      id: "slow",
      isLocal: true,
      build: async (t) => {
        await writeFile(path.join(t.cwd, "src/export.mjs"), "export const header = 'half';\n");
        throw new Error("request failed: The operation was aborted due to timeout");
      },
    };
    const r = await runAgent({ flow: f, id: "STORY-iso", builder, maxAttempts: 3 });
    assert.equal(r.ok, false);
    assert.equal(r.gaveUp, true);
    assert.equal(r.attempts.length, 1, "no retries after a builder failure");
    assert.match(r.attempts[0].summary, /builder failed: .*timeout/);
    assert.match(sh(root, "status", "--porcelain"), /src\/export\.mjs/, "partial work left for a human");
    assert.match(sh(root, "log", "--format=%s", "-1"), /did not pass/);
  } finally {
    await done();
  }
});

test("built-in loop: reads, edits, runs only allowed commands, cannot touch the KB", async () => {
  const { root, f, done } = await repo();
  try {
    const replies = [
      `<read path="src/export.mjs"/><write path="kb/requirements/REQ-iso-dates.md">x</write><run>rm -rf /</run>`,
      `<edit path="src/export.mjs">\n<find>'id,email'</find>\n<replace>'id,email,createdAt'</replace>\n</edit>\n<run>node check.mjs</run>`,
      `<done>Added createdAt to the header.</done>`,
    ];
    const prompts = [];
    const llm = { name: "scripted", isLocal: true, ping: async () => true, complete: async (req) => (prompts.push(req), replies.shift()) };
    const builder = new BuiltinBuilder({ llm, kbRel: "kb", commands: ["node check.mjs"] });
    const r = await runAgent({ flow: f, id: "STORY-iso", builder, checks: ["node check.mjs"] });
    assert.equal(r.ok, true, JSON.stringify(r.attempts));
    assert.match(prompts[0].system, /Do not edit the knowledge base/);
    assert.match(prompts[0].prompt, /src\/export\.mjs/, "file list included");
    assert.ok(!prompts[0].prompt.includes("kb/requirements"), "KB hidden from the file list");
    assert.match(prompts[1].prompt, /\[read src\/export\.mjs\]\n   1  export const header = 'id,email';/);
    assert.match(prompts[1].prompt, /\[write kb\/requirements\/REQ-iso-dates\.md\] error: .*protected \(kb\)/);
    assert.match(prompts[1].prompt, /\[run rm -rf \/\] refused/);
    assert.match(prompts[2].prompt, /\[run node check\.mjs\] exit 0/);
    assert.equal(r.attempts[0].summary, "Added createdAt to the header.");
    assert.ok(existsSync(path.join(root, ".kbx/agent/STORY-iso-attempt-1.transcript.md")));
  } finally {
    await done();
  }
});

test("command builder: any CLI agent gets the prompt file", async () => {
  const { root, f, done } = await repo();
  try {
    const script = path.join(root, ".kbx", "fake-agent.mjs");
    await mkdir(path.dirname(script), { recursive: true });
    await writeFile(
      script,
      "import { readFileSync, writeFileSync } from 'node:fs';\nconst p = readFileSync(process.argv[2], 'utf8');\nif (!p.includes('Context pack')) process.exit(3);\nwriteFileSync('src/export.mjs', \"export const header = 'id,email,createdAt';\\n\");\nconsole.log('done by fake CLI');\n",
    );
    const builder = new CommandBuilder({ id: "fake-cli", command: process.execPath, args: [script, "{promptFile}"], local: true, kbRel: "kb" });
    const r = await runAgent({ flow: f, id: "STORY-iso", builder, checks: ["node check.mjs"] });
    assert.equal(r.ok, true, JSON.stringify(r.attempts));
    assert.match(r.attempts[0].summary, /done by fake CLI/);
  } finally {
    await done();
  }
});

test("builtin builder: a write that throws away most of an existing file is refused (use edit)", async () => {
  const { droppedLines } = await import("../dist/builtin.js");
  const file = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n");
  assert.equal(droppedLines("a\nb\n", "c\n"), undefined, "small files may be rewritten");
  assert.deepEqual(droppedLines(file, "line 0\nline 1\nnew"), { dropped: 8, total: 10 });
  assert.deepEqual(droppedLines(file, `${file}\nextra`), { dropped: 0, total: 10 });
});
