import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { loadPlugin, runDiscovery } from "@kbx/discovery";
import { llmRouter } from "./llm.js";
import type { KbStore } from "@kbx/spec";
import { verifyKb } from "@kbx/verify";
import { BUILDER_PRESETS, BuiltinBuilder, CommandBuilder, runAgent, type Builder, type CheckResult } from "@kbx/agent";
import { context, mergeHow } from "./flow-cmds.js";
import type { ResolvedConfig } from "./config.js";

const ok = (m: string) => console.log(`${pc.green("✓")} ${m}`);
const warn = (m: string) => console.log(`${pc.yellow("⚠")} ${m}`);
const note = (m: string) => console.log(`  ${pc.dim(m)}`);

function makeBuilder(cfg: ResolvedConfig, name: string, kbRel: string): Builder {
  if (name === "builtin") {
    const llm = llmRouter(cfg).for("code");
    if (!llm) throw new Error('llm.routes.code is not set: the built-in builder needs a model (or use --builder claude-code / aider)');
    return new BuiltinBuilder({ llm, kbRel, commands: cfg.agent.commands ?? cfg.agent.checks, maxTurns: cfg.agent.maxTurns });
  }
  const custom = cfg.agent.builders[name];
  const preset = BUILDER_PRESETS[name];
  if (!custom && !preset) throw new Error(`unknown builder "${name}" (builtin, ${Object.keys(BUILDER_PRESETS).join(", ")}, or add it to agent.builders)`);
  return new CommandBuilder({ ...(preset ?? {}), ...(custom ?? {}), id: name, kbRel } as ConstructorParameters<typeof CommandBuilder>[0]);
}

/** Node types discovery finds in code: a spec node of these types must be found there once built. */
const IN_CODE = new Set(["Endpoint", "Entity", "Page", "Component"]);

/**
 * Rediscover (static by default) and verify. Fails when
 * - a spec node of the work item has a failing check,
 * - a spec node that lives in code (endpoint, entity, page, component) is not found in the code,
 * - something that was found in the code before this work started is gone (unless the work removes it).
 */
export function specVerifier(cfg: Pick<ResolvedConfig, "root" | "repoAbs" | "workAbs" | "discovery">, store: KbStore, plugins: string[]) {
  let before: Set<string> | undefined; // found in code when the work started (first call: the builder's KB edits are reverted by then)
  return async (spec: string[]): Promise<CheckResult> => {
    before ??= new Set((await store.loadAll()).nodes.filter((n) => n.fm.evidence.code.length).map((n) => n.fm.id));
    const loaded = await Promise.all(plugins.map((p) => loadPlugin(p, cfg.root)));
    await runDiscovery({ plugins: loaded, repo: cfg.repoAbs, kb: store, workDir: cfg.workAbs, options: cfg.discovery.options });
    const r = await verifyKb({ kb: store, repo: cfg.repoAbs, workDir: cfg.workAbs });
    const byId = new Map((await store.loadAll()).nodes.map((n) => [n.fm.id, n]));
    const want = new Set(spec);
    const failed = r.results.filter((x) => want.has(x.id)).flatMap((x) => x.checks.filter((c) => c.outcome === "fail").map((c) => `${x.id}: ${c.check}: ${c.message}`));
    for (const id of spec) {
      const n = byId.get(id);
      if (!n || !IN_CODE.has(n.fm.type) || n.fm.status === "deprecated" || n.fm.evidence.code.length) continue;
      const where = typeof n.fm.attrs.rawPath === "string" ? ` (${n.fm.attrs.method ?? ""} ${n.fm.attrs.rawPath})`.replace("( ", "(") : "";
      failed.push(`${id}: not found in the code${where}: build it as the spec describes`);
    }
    for (const id of before) {
      const n = byId.get(id);
      if (!n || n.fm.evidence.code.length || (want.has(id) && n.fm.status === "deprecated")) continue;
      failed.push(`${id}: ${n.fm.type} "${n.fm.title}" was in the code before this work and is gone now: keep existing behaviour`);
    }
    return { name: "kbx verify (spec nodes)", ok: failed.length === 0, output: failed.join("\n") || "no failures" };
  };
}

export function registerAgentCommands(program: Command) {
  const agent = program.command("agent").description("build work items from context packs (built-in local loop, Claude Code, Aider, any CLI agent)");

  agent
    .command("run <id>")
    .description("start the work item, let a builder implement it, check (tests + verify), retry with feedback, commit")
    .option("-b, --builder <name>", "builtin | claude-code | aider | a name from agent.builders")
    .option("-c, --check <cmd...>", "commands that must pass (default: agent.checks)")
    .option("-n, --attempts <n>", "maximum attempts", (v) => Number(v))
    .option("--submit", "open a pull request when the checks pass")
    .option("--allow-cloud", "allow a builder that sends code off this machine for this run")
    .option("--no-verify", "skip rediscover + verify of the spec nodes")
    .action(async (id: string, o: { builder?: string; check?: string[]; attempts?: number; submit?: boolean; allowCloud?: boolean; verify: boolean }) => {
      const { cfg, f } = await context();
      const builder = makeBuilder(cfg, o.builder ?? cfg.agent.builder, f.kbRel);
      const checks = o.check ?? cfg.agent.checks;
      if (!checks.length) warn("no checks configured (agent.checks or --check): only the spec verification guards this run");
      if (!builder.isLocal) warn(`${builder.id} sends code and the context pack off this machine`);
      const r = await runAgent({
        flow: f,
        id,
        builder,
        checks,
        verify: o.verify && cfg.agent.verifyWith.length ? specVerifier(cfg, f.store, cfg.agent.verifyWith) : undefined,
        maxAttempts: o.attempts ?? cfg.agent.maxAttempts,
        submit: o.submit,
        localOnly: cfg.llm.localOnly,
        // the built-in builder's model already passed the router's privacy check (localOnly or an approved profile service)
        allowCloud: o.allowCloud || builder instanceof BuiltinBuilder,
        log: (m) => note(m),
      });
      for (const a of r.attempts) {
        const checksTxt = a.checks.map((c) => `${c.ok ? pc.green("✓") : pc.red("✗")} ${c.name}`).join("  ");
        console.log(`  attempt ${a.attempt}: ${a.changed.length} file(s) changed${a.reverted.length ? pc.yellow(`, ${a.reverted.length} KB edit(s) reverted`) : ""}  ${checksTxt}`);
      }
      if (r.ok) {
        ok(`${pc.bold(id)} built on ${pc.cyan(r.branch)}${r.commit ? ` (${r.commit.slice(0, 10)})` : ""}`);
        if (r.pr) {
          const merge = await mergeHow(f, r.branch);
          ok(`${merge.plain ? "review" : "pull request"}: ${pc.cyan(r.pr.url)}`);
          note(`Next: ${merge.text}, then: kbx sync`);
        } else note(`Review the commit, then: kbx work submit ${id}`);
      } else {
        warn(`${pc.bold(id)} ${r.gaveUp ? "stopped by the builder" : "did not pass"}; changes left uncommitted on ${r.branch} for a person`);
        note(`transcripts: ${path.relative(process.cwd(), path.join(cfg.workAbs, "agent"))}`);
        process.exitCode = 1;
      }
    });

  agent
    .command("builders")
    .description("list available builders and whether they keep code local")
    .action(async () => {
      const { cfg } = await context();
      let code: string;
      try {
        const p = llmRouter(cfg).for("code");
        code = p ? `${p.name} ${p.isLocal ? pc.dim("(local)") : pc.yellow("(cloud)")}` : pc.dim("llm.routes.code not set");
      } catch (e) {
        code = pc.red((e as Error).message);
      }
      console.log(`  ${pc.bold("builtin")}      ${code}`);
      const all = { ...BUILDER_PRESETS, ...cfg.agent.builders };
      for (const [name, b] of Object.entries(all)) console.log(`  ${pc.bold(name.padEnd(12))} ${b.command} ${(b.args ?? []).join(" ")} ${b.local ? pc.dim("(local)") : pc.yellow("(cloud unless its model is local)")}`);
      note(`default: ${cfg.agent.builder}; checks: ${cfg.agent.checks.join(", ") || "none"}`);
    });
}
