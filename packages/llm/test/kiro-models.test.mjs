// Reading kiro-cli's model list: Kiro documents the command but not its output shape. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseKiroModelsJson, parseKiroModelsText } from "../dist/index.js";

test("JSON: a list, { models }, objects or strings, default marked", () => {
  assert.deepEqual(parseKiroModelsJson('["auto","claude-sonnet-4.6"]').map((m) => m.id), ["auto", "claude-sonnet-4.6"]);
  const ms = parseKiroModelsJson(
    JSON.stringify({ default_model: "claude-sonnet-4.6", models: [{ model_id: "claude-sonnet-4.6", model_name: "Claude Sonnet 4.6", rate_multiplier: 1.3 }, { id: "auto", name: "Auto", description: "Kiro's model router" }] }),
  );
  assert.deepEqual(ms, [
    { id: "claude-sonnet-4.6", name: "Claude Sonnet 4.6", note: "1.3x credits", isDefault: true },
    { id: "auto", name: "Auto", note: "Kiro's model router" },
  ]);
  assert.equal(parseKiroModelsJson("not json"), undefined);
  assert.equal(parseKiroModelsJson('{"ok":true}'), undefined);
});

test("plain text: columns, bullets, tables, 'Name (id)', default markers; headings skipped", () => {
  const text = `Available models:

  Model                Name                Rate
  ---------------------------------------------
  auto                 Auto                1.0x
* claude-sonnet-4.6    Claude Sonnet 4.6   1.3x
  claude-opus-4.6      Claude Opus 4.6     2.2x  (default)
`;
  const ms = parseKiroModelsText(text);
  assert.deepEqual(ms.map((m) => m.id), ["auto", "claude-sonnet-4.6", "claude-opus-4.6"]);
  assert.equal(ms[1].name, "Claude Sonnet 4.6");
  assert.ok(ms[1].isDefault && ms[2].isDefault);
  assert.equal(ms[0].note, "1.0x");
  assert.deepEqual(parseKiroModelsText("| claude-haiku-4.5 | Claude Haiku 4.5 |\n- deepseek-3.2 - DeepSeek 3.2 (experimental)").map((m) => m.id), ["claude-haiku-4.5", "deepseek-3.2"]);
  assert.deepEqual(parseKiroModelsText("Claude Sonnet 4.5 (claude-sonnet-4.5)").map((m) => [m.id, m.name]), [["claude-sonnet-4.5", "Claude Sonnet 4.5"]]);
  assert.deepEqual(parseKiroModelsText("\x1b[1mModels\x1b[0m\nYou are logged in.\n"), []);
});
