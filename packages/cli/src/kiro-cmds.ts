import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { CONFIG_FILE, loadConfig } from "./config.js";

const RULES = [
  "Each message is one complete task from kbx, a knowledge-base tool. It contains every fact you may use.",
  "Answer with exactly the output the task asks for (plain text or JSON) and nothing else: no greeting, no preamble, no closing remarks, no questions back.",
  "Use only the facts in the message. Never guess and never add details the facts do not show.",
  "Do not use tools: do not read files, search, or run commands. Everything you need is in the message.",
];

/** Kiro custom agents for kbx: text in, text out, no tools. */
export function kiroAgents(model?: string): Record<string, object> {
  const base = { tools: [], resources: [], includeMcpJson: false, ...(model ? { model } : {}) };
  return {
    "kbx-writer": {
      name: "kbx-writer",
      description: "Writes summaries, feature proposals and requirement extracts for kbx from the facts it is given. No tools.",
      prompt: ["You are the writer for kbx.", ...RULES].join("\n"),
      ...base,
    },
    "kbx-critic": {
      name: "kbx-critic",
      description: "Checks kbx summaries against the code facts it is given and returns a verdict. No tools.",
      prompt: ["You are the critic for kbx. You judge whether a text is supported by the facts given; be strict and specific.", ...RULES].join("\n"),
      ...base,
    },
  };
}

export function registerKiroCommands(program: Command) {
  const kiro = program.command("kiro").description("use Kiro (kiro-cli) as the model, instead of or next to local models");

  kiro
    .command("init")
    .description("write the kbx-writer and kbx-critic Kiro agents and add local/kiro LLM profiles to kbx.config.json")
    .option("--global", "write the agents to ~/.kiro/agents instead of the folder kbx runs kiro-cli in")
    .option("--model <id>", "Kiro model for both agents (kiro-cli chat --list-models)")
    .option("--critic-model <id>", "a different Kiro model for the critic (recommended when available)")
    .action(async (o: { global?: boolean; model?: string; criticModel?: string }) => {
      const cfg = await loadConfig();
      const dir = o.global ? path.join(os.homedir(), ".kiro", "agents") : path.join(cfg.workAbs, "kiro", ".kiro", "agents");
      await mkdir(dir, { recursive: true });
      const agents = kiroAgents(o.model);
      if (o.criticModel) Object.assign(agents["kbx-critic"]!, { model: o.criticModel });
      for (const [name, a] of Object.entries(agents)) await writeFile(path.join(dir, `${name}.json`), JSON.stringify(a, null, 2) + "\n", "utf8");
      console.log(`${pc.green("✓")} agents kbx-writer, kbx-critic → ${dir}`);

      // profiles go into the file as written, not the resolved config
      const file = path.join(cfg.root, CONFIG_FILE);
      const raw = JSON.parse(await readFile(file, "utf8")) as { llm?: Record<string, unknown> };
      const llm = (raw.llm ??= {}) as { routes?: Record<string, string>; profiles?: Record<string, unknown> };
      const profiles = (llm.profiles ??= {});
      const added: string[] = [];
      if (!profiles.local) {
        profiles.local = { routes: llm.routes ?? { summarize: "local", generate: "local", critique: "local", code: "local" } };
        added.push("local");
      }
      if (!profiles.kiro) {
        profiles.kiro = {
          providers: {
            "kiro-writer": { kind: "kiro", agent: "kbx-writer" },
            "kiro-critic": { kind: "kiro", agent: "kbx-critic" },
          },
          routes: { summarize: "kiro-writer", generate: "kiro-writer", critique: "kiro-critic", code: "kiro-writer" },
          cloud: ["kiro"],
        };
        added.push("kiro");
      }
      if (added.length) {
        await writeFile(file, JSON.stringify(raw, null, 2) + "\n", "utf8");
        console.log(`${pc.green("✓")} ${CONFIG_FILE}: profile(s) ${added.join(", ")} added. Without --llm, runs use ${(llm as { profile?: string }).profile ?? "the base routes"} as before.`);
      } else console.log(pc.dim(`  ${CONFIG_FILE} already has local and kiro profiles; left as is`));

      console.log(`\nNext:`);
      console.log(`  ${pc.bold("kiro-cli login")}                         ${pc.dim("once, if not logged in")}`);
      console.log(`  ${pc.bold("kbx --llm kiro doctor")}                  ${pc.dim("checks kiro-cli answers")}`);
      console.log(`  ${pc.bold("kbx --llm kiro discover --enrich")}       ${pc.dim("any model step; --llm local (or nothing) uses the local models")}`);
      console.log(pc.yellow(`\n  With --llm kiro, prompts (code facts, KB text) go to Kiro's cloud service. The local profile is unchanged.`));
      if (!o.global) console.log(pc.dim(`  If kiro-cli reports the agent is not found (exit code 4), run kbx kiro init --global.`));
    });
}
