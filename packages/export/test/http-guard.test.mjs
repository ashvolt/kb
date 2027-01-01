import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setEgress, readEgress } from "@kbx/spec";
import { Http } from "../dist/http.js";

test("a request body is checked before it is sent: masked on real data, stopped by a secret (never sent), each logged by host and path", async () => {
  const w = mkdtempSync(path.join(tmpdir(), "kbx-http-"));
  setEgress({ workAbs: w, real: true });
  const sent = [];
  const f = async (url, init) => (sent.push({ url, body: init.body }), new Response("{}", { status: 200 }));
  try {
    const http = new Http(f, {});
    await http.call("POST", "https://acme.atlassian.net/wiki/rest/api/content?x=1", { body: "Ask jane@contoso.com" });
    assert.equal(JSON.parse(sent[0].body).body, "Ask j***@c***");
    await assert.rejects(http.call("PUT", "https://acme.atlassian.net/wiki/rest/api/content/42", { body: "-----BEGIN RSA PRIVATE KEY-----" }), /a private key/);
    assert.equal(sent.length, 1);
    await http.call("GET", "https://acme.atlassian.net/wiki/rest/api/content/42");
    const log = readEgress(w);
    assert.deepEqual(log.map((e) => [e.to, e.task, !!e.blocked]), [["acme.atlassian.net", "POST /wiki/rest/api/content", false], ["acme.atlassian.net", "PUT /wiki/rest/api/content/42", true]]);
  } finally {
    setEgress(undefined);
  }
});
