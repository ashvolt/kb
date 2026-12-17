import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Command } from "commander";
import { createInterface } from "node:readline/promises";
import pc from "picocolors";
import { listKiroModels, type KiroModel } from "@kbx/llm";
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
      console.log(`  ${pc.bold("kbx kiro models --set")}                  ${pc.dim("pick the writer and critic models from Kiro's list")}`);
      console.log(`  ${pc.bold("kbx --llm kiro doctor")}                  ${pc.dim("checks kiro-cli answers")}`);
      console.log(`  ${pc.bold("kbx --llm kiro discover --enrich")}       ${pc.dim("any model step; --llm local (or nothing) uses the local models")}`);
      console.log(pc.yellow(`\n  With --llm kiro, prompts (code facts, KB text) go to Kiro's cloud service. The local profile is unchanged.`));
      if (!o.global) console.log(pc.dim(`  If kiro-cli reports the agent is not found (exit code 4), run kbx kiro init --global.`));
    });

  kiro
    .command("models")
    .description("list the models kiro-cli offers you and pick the ones kbx's Kiro writer and critic use")
    .option("--set", "pick the writer and critic models by number (asks; answers may be piped in)")
    .option("--writer <model>", "set the writer model (summaries, features, intake, document sections): a number from the list, an id, or default")
    .option("--critic <model>", "set the critic model (verify --critique): a number from the list, an id, or default")
    .option("--profile <name>", "LLM profile to change (default: kiro if it exists, else the base settings)")
    .option("--force", "accept a model id that is not in Kiro's list")
    .option("--json", "print the list as JSON")
    .action(async (o: { set?: boolean; writer?: string; critic?: string; profile?: string; force?: boolean; json?: boolean }) => {
      const cfg = await loadConfig();
      const file = path.join(cfg.root, CONFIG_FILE);
      const raw = JSON.parse(await readFile(file, "utf8")) as { llm?: RawLlm };
      const target = kiroTarget(raw, o.profile);
      const command = target.writer?.cfg.command ?? target.critic?.cfg.command ?? "kiro-cli";

      let list: KiroModel[];
      try {
        list = (await listKiroModels(command, { cwd: cfg.workAbs })).models;
      } catch (e) {
        if (!o.force) throw e;
        console.log(pc.yellow(`⚠ ${(e as Error).message}
  --force: ids are saved without checking them against Kiro's list.`));
        list = [];
      }
      if (o.json) return void console.log(JSON.stringify({ models: list, writer: target.writer?.cfg.model ?? null, critic: target.critic?.cfg.model ?? null, profile: target.label }, null, 2));

      printModels(list, target);
      if (!target.writer && !target.critic) {
        console.log(pc.yellow(`\nNo Kiro provider in ${target.label}. Run ${pc.bold("kbx kiro init")} first, then ${pc.bold("kbx kiro models --set")}.`));
        return;
      }

      const pick = (v: string, role: string): string | null | undefined => {
        const t = v.trim();
        if (!t) return undefined; // keep
        if (/^(default|none|unset)$/i.test(t)) return null;
        if (/^\d+$/.test(t)) {
          const m = list[Number(t) - 1];
          if (!m) throw new Error(`${role}: there is no model number ${t} (1 to ${list.length})`);
          return m.id;
        }
        if (list.length && !list.some((m) => m.id === t) && !o.force) throw new Error(`${role}: "${t}" is not in Kiro's list (use a number or an id above, or --force)`);
        return t;
      };

      let writer = o.writer !== undefined ? pick(o.writer, "writer") : undefined;
      let critic = o.critic !== undefined ? pick(o.critic, "critic") : undefined;
      if (o.set) {
        const ask = await asker();
        try {
          if (target.writer && o.writer === undefined) writer = pick((await ask(`\nWriter model (summaries, features, intake, document sections) [number or id; Enter keeps ${target.writer.cfg.model ?? "Kiro's default"}; "default" clears]: `)) ?? "", "writer");
          if (target.critic && target.critic !== target.writer && o.critic === undefined) {
            const w = writer === undefined ? target.writer?.cfg.model : writer;
            critic = pick((await ask(`Critic model (verify --critique; a different model than the writer catches more mistakes) [Enter keeps ${target.critic.cfg.model ?? "Kiro's default"}]: `)) ?? "", "critic");
            const c = critic === undefined ? target.critic.cfg.model : critic;
            if (w && c && w === c && target.writer !== target.critic) console.log(pc.dim("  Writer and critic use the same model; a different critic model catches more mistakes."));
          }
        } finally {
          ask.close();
        }
      }
      if (writer === undefined && critic === undefined) {
        if (!o.set) console.log(pc.dim(`\nPick models: kbx kiro models --set (or --writer <n> --critic <n>). For one run only: kbx --kiro-model <id> <command>.`));
        return;
      }

      const changed: string[] = [];
      const apply = (p: KiroProvider | undefined, v: string | null | undefined, role: string) => {
        if (!p || v === undefined) return;
        if (v === null) delete p.cfg.model;
        else p.cfg.model = v;
        changed.push(`${role} (${p.name}) → ${v ?? "Kiro's default"}`);
      };
      apply(target.writer, writer, "writer");
      if (target.critic !== target.writer) apply(target.critic, critic, "critic");
      else if (critic !== undefined && writer === undefined) apply(target.critic, critic, "writer and critic");
      await writeFile(file, JSON.stringify(raw, null, 2) + "\n", "utf8");
      for (const c of changed) console.log(`${pc.green("✓")} ${c} ${pc.dim(`(${CONFIG_FILE}, ${target.label})`)}`);
      console.log(`\nNext: ${pc.bold(`kbx${target.profile && target.profile !== raw.llm?.profile ? ` --llm ${target.profile}` : ""} doctor`)} ${pc.dim("checks Kiro answers with it")}`);
      console.log(pc.dim("  Cached model answers are per model: steps rerun with the new model where their inputs are not cached for it yet."));
    });
}

// ---------------------------------------------------------------------------- helpers

type RawProvider = { kind?: string; model?: string; command?: string; agent?: string };
type RawLlm = { providers?: Record<string, RawProvider>; routes?: Record<string, string>; profiles?: Record<string, { providers?: Record<string, RawProvider>; routes?: Record<string, string> }>; profile?: string };
interface KiroProvider {
  name: string;
  cfg: RawProvider;
}
interface KiroTarget {
  label: string;
  profile?: string;
  writer?: KiroProvider;
  critic?: KiroProvider;
}

/** Where the Kiro writer and critic are configured: the named profile, the kiro profile, or the base settings. */
export function kiroTarget(raw: { llm?: RawLlm }, profile?: string): KiroTarget {
  const llm = (raw.llm ??= {});
  const name = profile ?? (llm.profiles?.kiro ? "kiro" : undefined);
  if (profile && !llm.profiles?.[profile]) throw new Error(`no LLM profile "${profile}" in ${CONFIG_FILE} (profiles: ${Object.keys(llm.profiles ?? {}).join(", ") || "none"})`);
  const scope = name ? llm.profiles![name]! : llm;
  const routes = { ...(name ? llm.routes : {}), ...(scope.routes ?? {}) };
  const find = (task: string): KiroProvider | undefined => {
    const pn = routes[task];
    if (!pn) return undefined;
    // a profile's provider overrides the base one of the same name; changes go where it is defined
    const cfg = scope.providers?.[pn] ?? llm.providers?.[pn];
    return cfg?.kind === "kiro" ? { name: pn, cfg } : undefined;
  };
  const writer = find("generate") ?? find("summarize");
  const critic = find("critique");
  return { label: name ? `profile ${name}` : "base settings", profile: name, writer, critic: critic && writer && critic.cfg === writer.cfg ? writer : critic };
}

function printModels(list: KiroModel[], t: KiroTarget) {
  if (!list.length) return void console.log(pc.dim("No model list from Kiro."));
  console.log(pc.bold(`Kiro models (${list.length}):`));
  const w = Math.max(...list.map((m) => m.id.length));
  list.forEach((m, i) => {
    const roles = [t.writer?.cfg.model === m.id ? "writer" : "", t.critic?.cfg.model === m.id ? "critic" : ""].filter(Boolean);
    console.log(
      `  ${String(i + 1).padStart(2)}. ${m.id.padEnd(w)}  ${m.name ?? ""}${m.note ? pc.dim(`  ${m.note}`) : ""}${m.isDefault ? pc.dim("  (Kiro's default)") : ""}${roles.length ? pc.green(`  ← kbx ${roles.join(", ")}`) : ""}`,
    );
  });
  const show = (p: KiroProvider | undefined, role: string) => p && console.log(pc.dim(`  kbx ${role}: ${p.cfg.model ?? "Kiro's default (no model set)"}${p.cfg.model && !list.some((m) => m.id === p.cfg.model) ? pc.yellow(" — not in this list") : ""}`));
  show(t.writer, "writer");
  if (t.critic !== t.writer) show(t.critic, "critic");
}

/** Questions on a terminal, or answers piped in one per line. */
async function asker(): Promise<((q: string) => Promise<string | null>) & { close: () => void }> {
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const closed = new Promise<null>((r) => rl.once("close", () => r(null)));
    return Object.assign((q: string) => Promise.race([rl.question(q), closed]), { close: () => rl.close() });
  }
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  const lines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  return Object.assign(async (q: string) => {
    const line = lines.shift();
    if (line !== undefined) console.log(q + line);
    return line ?? null;
  }, { close: () => {} });
}
