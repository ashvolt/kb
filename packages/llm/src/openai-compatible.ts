import { LlmError, isLoopback, type LlmProvider, type LlmRequest } from "./types.js";

/**
 * Any server speaking the OpenAI chat-completions wire format:
 * Ollama, LM Studio, vLLM, llama.cpp server, LocalAI, LiteLLM proxy.
 */
export class OpenAICompatibleProvider implements LlmProvider {
  readonly isLocal: boolean;

  constructor(
    readonly name: string,
    private readonly opts: { baseUrl: string; model: string; apiKey?: string; timeoutMs?: number },
  ) {
    this.isLocal = isLoopback(opts.baseUrl);
  }

  private url(p: string) {
    return this.opts.baseUrl.replace(/\/+$/, "") + p;
  }

  private headers() {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.opts.apiKey) h.authorization = `Bearer ${this.opts.apiKey}`;
    return h;
  }

  async ping(): Promise<boolean> {
    try {
      const r = await fetch(this.url("/models"), { headers: this.headers(), signal: AbortSignal.timeout(3000) });
      return r.ok;
    } catch {
      return false;
    }
  }

  async complete(req: LlmRequest): Promise<string> {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      { role: "user", content: req.prompt },
    ];
    let res: Response;
    try {
      res = await fetch(this.url("/chat/completions"), {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ model: this.opts.model, messages, max_tokens: req.maxTokens ?? 4096, stream: false }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 300_000),
      });
    } catch (e) {
      throw new LlmError(`request failed: ${(e as Error).message}`, this.name);
    }
    if (!res.ok) throw new LlmError(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`, this.name);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new LlmError("no content in response", this.name);
    // Some local reasoning models inline their chain of thought; strip it.
    return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  }
}
