import { LlmError, isLoopback, type LlmProvider, type LlmRequest } from "./types.js";

/** Ollama's own default (4096) is too small for code and documents: longer prompts lose their start. */
export const DEFAULT_OLLAMA_CONTEXT = 16_384;
/** Wait before the one retry of a dropped connection; tests set KBX_LLM_RETRY_MS=0. */
const RETRY_DELAY_MS = Number(process.env.KBX_LLM_RETRY_MS ?? 2000);

/**
 * Any server speaking the OpenAI chat-completions wire format:
 * Ollama, LM Studio, vLLM, llama.cpp server, LocalAI, LiteLLM proxy.
 *
 * Ollama is detected and spoken to through its native /api/chat, the only way to set the context
 * window per request (num_ctx). Elsewhere the OpenAI format is used as is.
 */
export class OpenAICompatibleProvider implements LlmProvider {
  readonly isLocal: boolean;
  private ollama?: Promise<boolean>;

  constructor(
    readonly name: string,
    private readonly opts: { baseUrl: string; model: string; apiKey?: string; timeoutMs?: number; contextLength?: number; think?: boolean; temperature?: number },
  ) {
    this.isLocal = isLoopback(opts.baseUrl);
  }

  /** The host data goes to when the server is not on this machine. */
  get service() {
    try {
      return new URL(this.opts.baseUrl).hostname;
    } catch {
      return undefined;
    }
  }

  get model() {
    return this.opts.model;
  }

  private url(p: string) {
    return this.opts.baseUrl.replace(/\/+$/, "") + p;
  }

  /** Server root without the OpenAI /v1 suffix. */
  private root() {
    return this.opts.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  }

  private headers() {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.opts.apiKey) h.authorization = `Bearer ${this.opts.apiKey}`;
    return h;
  }

  private get timeout() {
    return this.opts.timeoutMs ?? (this.isLocal ? 900_000 : 300_000);
  }

  /** Ollama answers GET /api/version with {"version": …}. */
  private isOllama(): Promise<boolean> {
    this.ollama ??= fetch(`${this.root()}/api/version`, { headers: this.headers(), signal: AbortSignal.timeout(3000) })
      .then(async (r) => r.ok && typeof ((await r.json()) as { version?: unknown }).version === "string")
      .catch(() => false);
    return this.ollama;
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
    const maxTokens = req.maxTokens ?? 4096;
    const temperature = this.opts.temperature ?? 0;
    const ollama = await this.isOllama();
    const [url, body] = ollama
      ? [
          `${this.root()}/api/chat`,
          { model: this.opts.model, messages, stream: true, ...(this.opts.think === undefined ? {} : { think: this.opts.think }), options: { num_ctx: this.opts.contextLength ?? DEFAULT_OLLAMA_CONTEXT, num_predict: maxTokens, temperature, seed: 0 } },
        ]
      : [this.url("/chat/completions"), { model: this.opts.model, messages, max_tokens: maxTokens, temperature, seed: 0, stream: true }];
    const stop = new AbortController();
    // one retry when the connection drops or the server errors before answering (a local runner
    // restarting between models does this); a timeout is not retried, it would only cost the same again
    let res: Response | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(url, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(this.timeout), stop.signal]) });
      } catch (e) {
        const name = (e as Error).name;
        if (attempt === 0 && name !== "TimeoutError" && name !== "AbortError") {
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
          continue;
        }
        throw new LlmError(`request failed: ${(e as Error).message}`, this.name);
      }
      if (res.status >= 500 && attempt === 0) {
        await res.body?.cancel();
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        continue;
      }
      break;
    }
    if (!res.ok) throw new LlmError(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`, this.name);
    // read as it streams, so a model stuck in a loop is stopped early instead of running to the token limit
    let raw = "";
    let lines = 0;
    try {
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += dec.decode(value, { stream: true });
        const n = raw.length >> 11; // check about every 2 KB
        if (n > lines) {
          lines = n;
          const sofar = streamedText(raw.slice(0, raw.lastIndexOf("\n") + 1)) ?? "";
          if (isLooping(sofar)) {
            stop.abort();
            throw new LlmError(`the model started repeating itself after ${sofar.length} characters; answer discarded`, this.name);
          }
        }
      }
      raw += dec.decode();
    } catch (e) {
      if (e instanceof LlmError) throw e;
      throw new LlmError(`request failed: ${(e as Error).message}`, this.name);
    }
    const text = streamedText(raw);
    if (text === undefined) throw new LlmError("no content in response", this.name);
    // Some local reasoning models inline their chain of thought; strip it.
    return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  }
}

/**
 * A degenerate answer: the same stretch of text over and over (small models do this, until the token limit).
 * True when the last 80 characters occur at least 5 times in the last 2,400.
 */
export function isLooping(text: string): boolean {
  if (text.length < 1200) return false;
  const tail = text.slice(-80);
  if (!tail.trim()) return false;
  const win = text.slice(-2400);
  let count = 0;
  for (let i = win.indexOf(tail); i >= 0; i = win.indexOf(tail, i + 1)) if (++count >= 5) return true;
  return false;
}

type Chunk = { choices?: { message?: { content?: string }; delta?: { content?: string } }[]; message?: { content?: string } };

/**
 * The answer text from a streamed reply (requests stream so a slow model sends headers at once and
 * does not run into the HTTP client's header timeout): Ollama NDJSON lines, OpenAI SSE `data:` lines,
 * or a plain JSON body from servers that ignore `stream`.
 */
export function streamedText(raw: string): string | undefined {
  const piece = (c: Chunk) => c.message?.content ?? c.choices?.[0]?.delta?.content ?? c.choices?.[0]?.message?.content;
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let out: string | undefined;
  for (const line of lines) {
    const data = line.startsWith("data:") ? line.slice(5).trim() : line;
    if (data === "[DONE]" || line.startsWith("event:") || line.startsWith(":")) continue;
    let c: Chunk;
    try {
      c = JSON.parse(data) as Chunk;
    } catch {
      // a pretty-printed plain JSON body spans several lines
      try {
        c = JSON.parse(raw) as Chunk;
      } catch {
        return out;
      }
      const t = piece(c);
      return typeof t === "string" ? t : out;
    }
    const t = piece(c);
    if (typeof t === "string") out = (out ?? "") + t;
  }
  return out;
}
