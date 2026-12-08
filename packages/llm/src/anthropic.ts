import Anthropic from "@anthropic-ai/sdk";
import { LlmError, type LlmProvider, type LlmRequest } from "./types.js";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Claude via the official SDK. Credentials resolve from the environment
 * (ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / `ant auth login` profile).
 * Cloud provider: blocked while config.llm.localOnly is true.
 */
export class AnthropicProvider implements LlmProvider {
  readonly isLocal = false;
  readonly service = "anthropic";
  private client: Anthropic | undefined;

  constructor(
    readonly name: string,
    private readonly opts: { model: string; effort: Effort },
  ) {}

  get model() {
    return this.opts.model;
  }

  private get api() {
    return (this.client ??= new Anthropic());
  }

  async ping(): Promise<boolean> {
    try {
      await this.api.models.retrieve(this.opts.model);
      return true;
    } catch {
      return false;
    }
  }

  async complete(req: LlmRequest): Promise<string> {
    try {
      // Streaming avoids HTTP timeouts on long generations; finalMessage() collects it.
      const msg = await this.api.beta.messages
        .stream({
          model: this.opts.model,
          max_tokens: req.maxTokens ?? 64000,
          ...(req.system ? { system: req.system } : {}),
          messages: [{ role: "user", content: req.prompt }],
          thinking: { type: "adaptive" },
          output_config: { effort: this.opts.effort },
          // On a safety decline, re-run on a fallback model inside the same call.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        } as Anthropic.Beta.Messages.MessageCreateParamsStreaming)
        .finalMessage();

      if (msg.stop_reason === "refusal") throw new LlmError("request declined (refusal)", this.name);
      const text = msg.content
        .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (msg.stop_reason === "max_tokens") process.emitWarning(`[${this.name}] output truncated at max_tokens`);
      return text.trim();
    } catch (e) {
      if (e instanceof LlmError) throw e;
      if (e instanceof Anthropic.APIError) throw new LlmError(`${e.status ?? ""} ${e.message}`, this.name);
      throw new LlmError((e as Error).message, this.name);
    }
  }
}
