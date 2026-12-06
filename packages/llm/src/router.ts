import type { LlmConfig, LlmTask, ProviderConfig } from "./config.js";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { LlmProvider } from "./types.js";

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
  }
}

/**
 * Routes each pipeline task (summarize / generate / critique / code) to a provider.
 * Lets you run cheap tasks on a small local model and code generation on a stronger one,
 * and use a *different* model for critique than for generation (generator vs discriminator).
 */
export class LlmRouter {
  private cache = new Map<string, LlmProvider>();

  constructor(private readonly cfg: LlmConfig) {}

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
    if (this.cfg.localOnly && !p.isLocal) {
      throw new Error(
        `Provider "${name}" sends code off this machine, but llm.localOnly is true. ` +
          `Set "localOnly": false in kbx.config.json to allow cloud providers.`,
      );
    }
    return p;
  }
}
