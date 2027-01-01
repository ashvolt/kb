import type { LlmConfig, LlmTask, ProviderConfig } from "./config.js";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import { CommandProvider } from "./command.js";
import type { LlmProvider, OutgoingGuard } from "./types.js";
import { InstrumentedProvider, defaultConcurrency } from "./instrument.js";

export function createProvider(name: string, cfg: ProviderConfig): LlmProvider {
  switch (cfg.kind) {
    case "openai-compatible":
      return new OpenAICompatibleProvider(name, {
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        apiKey: cfg.apiKeyEnv ? process.env[cfg.apiKeyEnv] : undefined,
        contextLength: cfg.contextLength,
        timeoutMs: cfg.timeoutMs,
        think: cfg.think,
        temperature: cfg.temperature,
      });
    case "anthropic":
      return new AnthropicProvider(name, { model: cfg.model, effort: cfg.effort });
    case "kiro":
      return new CommandProvider(name, {
        command: cfg.command,
        args: kiroArgs(cfg),
        cwd: cfg.cwd,
        timeoutMs: cfg.timeoutMs,
        model: `${cfg.agent ?? "default"}/${cfg.model ?? "default"}`,
        service: "kiro",
        exitHints: {
          1: "the prompt may be too long for the model's context window",
          4: "agent or mode not available: run kbx kiro init, or kbx kiro init --global",
        },
      });
    case "command":
      return new CommandProvider(name, {
        command: cfg.command,
        args: cfg.args,
        promptVia: cfg.promptVia,
        cwd: cfg.cwd,
        timeoutMs: cfg.timeoutMs,
        model: cfg.model,
        local: cfg.local,
        service: cfg.service ?? cfg.command,
      });
  }
}

/**
 * kiro-cli in headless mode. No --trust-* flag on purpose: a headless run then refuses every tool,
 * so Kiro can only answer the prompt it is given, never read or change files.
 */
export function kiroArgs(cfg: Extract<ProviderConfig, { kind: "kiro" }>): string[] {
  return [
    "chat",
    "--no-interactive",
    `--${cfg.harness}`,
    ...(cfg.agent ? ["--agent", cfg.agent] : []),
    ...(cfg.model ? ["--model", cfg.model] : []),
    ...cfg.extraArgs,
  ];
}

/**
 * Routes each pipeline task (summarize / generate / critique / code) to a provider.
 * Lets you run cheap tasks on a small local model and code generation on a stronger one,
 * and use a *different* model for critique than for generation (generator vs discriminator).
 */
export class LlmRouter {
  private cache = new Map<string, LlmProvider>();
  private wrapped = new Map<string, InstrumentedProvider>();

  private told = new Set<string>();

  constructor(
    private readonly cfg: LlmConfig,
    /** Called once per cloud provider actually used, so the run says where data goes. */
    private readonly notify?: (message: string) => void,
    /** Checks each call to a cloud provider before it is sent (secrets, recorded values, masking on real data). */
    private readonly guard?: OutgoingGuard,
  ) {}

  /** Returns undefined when the task is not routed (step should be skipped). Throws on privacy violation. */
  for(task: LlmTask): LlmProvider | undefined {
    const name = this.cfg.routes[task];
    if (!name) return undefined;
    const pc = this.cfg.providers[name];
    if (!pc) throw new Error(`llm.routes.${task} -> "${name}" but no such provider in llm.providers`);
    let p = this.cache.get(name);
    if (!p) {
      p = createProvider(name, pc);
      this.cache.set(name, p);
    }
    if (!p.isLocal) {
      const approved = !!p.service && (this.cfg.cloud ?? []).includes(p.service);
      if (this.cfg.localOnly && !approved) {
        throw new Error(
          `Provider "${name}" sends code off this machine${p.service ? ` (to ${p.service})` : ""}, but llm.localOnly is true. ` +
            (p.service ? `Use a profile that approves it (cloud: ["${p.service}"]), or set "localOnly": false.` : `Set "localOnly": false in kbx.config.json to allow cloud providers.`),
        );
      }
      if (!this.told.has(name)) {
        this.told.add(name);
        this.notify?.(`${task}: data for this step goes to ${p.service ?? "a cloud service"} (provider "${name}")`);
      }
    }
    const key = `${task}|${name}`;
    let w = this.wrapped.get(key);
    if (!w) {
      const jobs = Number(process.env.KBX_JOBS) || this.cfg.concurrency || defaultConcurrency(p);
      w = new InstrumentedProvider(p, task, Math.max(1, Math.min(16, jobs)), undefined, undefined, this.guard);
      this.wrapped.set(key, w);
    }
    return w;
  }
}
