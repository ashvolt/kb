import type { LlmProvider, LlmRequest, OutgoingGuard } from "./types.js";
import { debugLog } from "./debug.js";

/** Messages providers give when they are asked too often (HTTP 429, Kiro / Bedrock throttling). */
const RATE_LIMITED = /\b429\b|rate.?limit|too many requests|throttl|quota exceeded|slow down/i;

/**
 * What every pipeline step gets from the router: the provider, plus
 * - `concurrency`: how many calls the step may run at once on it (llm.concurrency, --jobs);
 * - every call written to the debug log (task, provider, sizes, time, outcome);
 * - a wait-and-retry when the provider says it is rate limited (only then: other errors are the
 *   step's to handle).
 */
export class InstrumentedProvider implements LlmProvider {
  constructor(
    private readonly inner: LlmProvider,
    readonly task: string,
    readonly concurrency: number,
    private readonly retries = 4,
    /** First wait after a rate limit; doubles each time, at most 60 s. */
    private readonly baseDelayMs = 5_000,
    /** Runs on every call to a provider that is not local, before it is sent. */
    private readonly guard?: OutgoingGuard,
  ) {}

  get name() {
    return this.inner.name;
  }
  get model() {
    return this.inner.model;
  }
  get isLocal() {
    return this.inner.isLocal;
  }
  get service() {
    return this.inner.service;
  }
  ping() {
    return this.inner.ping();
  }

  async complete(req: LlmRequest): Promise<string> {
    const tag = `llm ${this.task} via ${this.inner.name}${this.inner.model ? ` (${this.inner.model})` : ""}`;
    if (this.guard && !this.inner.isLocal) {
      const [system, prompt] = this.guard([req.system ?? "", req.prompt], { to: this.inner.service ?? this.inner.name, task: `model call: ${this.task}` });
      req = { ...req, prompt: prompt!, ...(req.system !== undefined ? { system: system! } : {}) };
    }
    for (let attempt = 0; ; attempt++) {
      const t = Date.now();
      try {
        const out = await this.inner.complete(req);
        debugLog(`${tag}: ${req.prompt.length} chars in, ${out.length} out, ${Date.now() - t} ms`, true);
        return out;
      } catch (e) {
        const msg = (e as Error).message;
        if (attempt < this.retries && RATE_LIMITED.test(msg)) {
          const wait = Math.min(60_000, this.baseDelayMs * 2 ** attempt);
          debugLog(`${tag}: rate limited, retrying in ${wait / 1000} s (${attempt + 1}/${this.retries}): ${msg.slice(0, 200)}`);
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        debugLog(`${tag}: failed after ${Date.now() - t} ms: ${msg.slice(0, 300)}`, true);
        throw e;
      }
    }
  }
}

/** How many calls a step runs at once when nothing is set: cloud CLIs and APIs take several, one local GPU does not gain. */
export function defaultConcurrency(p: Pick<LlmProvider, "isLocal">): number {
  return p.isLocal ? 1 : 3;
}

/** The concurrency a step uses on a provider (from the router), 1 for a bare provider. */
export function concurrencyOf(p: unknown): number {
  return p instanceof InstrumentedProvider ? p.concurrency : 1;
}
