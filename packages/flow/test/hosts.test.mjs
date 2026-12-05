// Git host adapters: remote URL parsing and the REST calls each host gets (fake fetch, no network).
// Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHost, parseRemote } from "../dist/index.js";

test("remote URLs map to hosts", () => {
  assert.deepEqual(parseRemote("git@github.com:acme/shop.git"), { kind: "github", host: "github.com", owner: "acme", repo: "shop" });
  assert.deepEqual(parseRemote("https://github.com/acme/shop"), { kind: "github", host: "github.com", owner: "acme", repo: "shop" });
  assert.deepEqual(parseRemote("https://gitlab.com/acme/team/shop.git"), { kind: "gitlab", host: "gitlab.com", owner: "acme/team", repo: "shop" });
  assert.deepEqual(parseRemote("ssh://git@gitlab.acme.io:2222/acme/shop.git"), { kind: "gitlab", host: "gitlab.acme.io", owner: "acme", repo: "shop" });
  assert.deepEqual(parseRemote("https://acme@dev.azure.com/acme/Shop%20App/_git/shop"), { kind: "azure", host: "dev.azure.com", owner: "acme", project: "Shop%20App", repo: "shop" });
  assert.deepEqual(parseRemote("git@ssh.dev.azure.com:v3/acme/Shop/shop"), { kind: "azure", host: "dev.azure.com", owner: "acme", project: "Shop", repo: "shop" });
  assert.deepEqual(parseRemote("https://acme.visualstudio.com/Shop/_git/shop"), { kind: "azure", host: "acme.visualstudio.com", owner: "acme", project: "Shop", repo: "shop" });
  assert.deepEqual(parseRemote("https://me@bitbucket.org/acme/shop.git"), { kind: "bitbucket", host: "bitbucket.org", owner: "acme", repo: "shop" });
  assert.equal(parseRemote("https://git.internal/acme/shop.git").kind, "git");
  assert.equal(parseRemote("C:/repos/shop.git"), undefined);
});

function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    for (const [re, res] of routes) {
      if (re.test(`${init.method} ${url}`)) return new Response(JSON.stringify(typeof res === "function" ? res() : res), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  return { f, calls };
}

const git = (remote) => ({ remoteUrl: async () => remote });

test("GitHub: open, approvals from latest review per user, merged state", async () => {
  const { f, calls } = fakeFetch([
    [/^POST .*\/repos\/acme\/shop\/pulls$/, { number: 7, html_url: "https://github.com/acme/shop/pull/7", title: "CR: x", state: "open", draft: true }],
    [/^GET .*\/pulls\/7\/reviews/, [{ user: { login: "ann" }, state: "CHANGES_REQUESTED" }, { user: { login: "ann" }, state: "APPROVED" }, { user: { login: "bob" }, state: "COMMENTED" }]],
    [/^GET .*\/pulls\/7$/, { number: 7, html_url: "u", title: "CR: x", state: "closed", merged_at: "2026-12-01" }],
  ]);
  const host = await createHost({ git: git("git@github.com:acme/shop.git"), env: { GITHUB_TOKEN: "t0k" }, fetch: f, workDir: "." });
  const pr = await host.open({ source: "cr/x", target: "main", title: "CR: x", body: "b", draft: true });
  assert.deepEqual(pr, { id: "7", url: "https://github.com/acme/shop/pull/7", title: "CR: x", state: "open", draft: true, approvals: ["ann"] });
  assert.deepEqual(calls[0].body, { title: "CR: x", head: "cr/x", base: "main", body: "b", draft: true });
  assert.equal(calls[0].headers.authorization, "Bearer t0k");
  assert.equal(calls[0].url, "https://api.github.com/repos/acme/shop/pulls");
  assert.equal((await host.get("7")).state, "merged");
});

test("GitLab, Azure DevOps, Bitbucket: request shapes and state mapping", async () => {
  {
    const { f, calls } = fakeFetch([
      [/^POST .*\/projects\/acme%2Fshop\/merge_requests$/, { iid: 3, web_url: "w", title: "Draft: t", state: "opened", draft: true }],
      [/\/merge_requests\/3\/approvals$/, { approved_by: [{ user: { username: "cy" } }] }],
    ]);
    const host = await createHost({ git: git("https://gitlab.com/acme/shop.git"), env: { GITLAB_TOKEN: "g" }, fetch: f, workDir: "." });
    const pr = await host.open({ source: "cr/x", target: "main", title: "t", body: "b", draft: true });
    assert.equal(calls[0].headers["private-token"], "g");
    assert.equal(calls[0].body.title, "Draft: t");
    assert.deepEqual([pr.id, pr.state, pr.approvals], ["3", "open", ["cy"]]);
  }
  {
    const { f, calls } = fakeFetch([
      [/^POST https:\/\/dev\.azure\.com\/acme\/Shop\/_apis\/git\/repositories\/shop\/pullrequests\?api-version=7\.1$/, { pullRequestId: 11, title: "t", status: "active", reviewers: [{ uniqueName: "dee@acme", vote: 10 }, { uniqueName: "eve@acme", vote: -5 }] }],
      [/^GET .*pullrequests\/11\?/, { pullRequestId: 11, title: "t", status: "completed", reviewers: [] }],
    ]);
    const host = await createHost({ git: git("https://dev.azure.com/acme/Shop/_git/shop"), env: { AZURE_DEVOPS_TOKEN: "pat" }, fetch: f, workDir: "." });
    const pr = await host.open({ source: "cr/x", target: "main", title: "t", body: "x".repeat(5000) });
    assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from(":pat").toString("base64")}`);
    assert.equal(calls[0].body.sourceRefName, "refs/heads/cr/x");
    assert.ok(calls[0].body.description.length <= 4000, "Azure's description limit");
    assert.deepEqual([pr.id, pr.url, pr.approvals], ["11", "https://dev.azure.com/acme/Shop/_git/shop/pullrequest/11", ["dee@acme"]]);
    assert.equal((await host.get("11")).state, "merged");
  }
  {
    const { f, calls } = fakeFetch([
      [/^POST https:\/\/api\.bitbucket\.org\/2\.0\/repositories\/acme\/shop\/pullrequests$/, { id: 5, title: "t", state: "OPEN", links: { html: { href: "h" } }, participants: [{ approved: true, user: { nickname: "fay" } }] }],
      [/^GET .*pullrequests\/5$/, { id: 5, title: "t", state: "DECLINED", links: { html: { href: "h" } } }],
    ]);
    const host = await createHost({ git: git("git@bitbucket.org:acme/shop.git"), env: { BITBUCKET_USERNAME: "me", BITBUCKET_APP_PASSWORD: "pw" }, fetch: f, workDir: "." });
    const pr = await host.open({ source: "cr/x", target: "main", title: "t", body: "b" });
    assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from("me:pw").toString("base64")}`);
    assert.deepEqual(calls[0].body.destination, { branch: { name: "main" } });
    assert.deepEqual([pr.id, pr.approvals], ["5", ["fay"]]);
    assert.equal((await host.get("5")).state, "closed");
  }
});

test("missing token is a clear error; plain git needs none", async () => {
  await assert.rejects(createHost({ git: git("git@github.com:acme/shop.git"), env: {}, workDir: "." }), /set GITHUB_TOKEN or GH_TOKEN/);
  const plain = await createHost({ git: git("https://git.internal/acme/shop.git"), env: {}, workDir: "." });
  assert.equal(plain.kind, "git");
  assert.equal(plain.reviews, false);
});
