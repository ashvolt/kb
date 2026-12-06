export interface LlmRequest {
  system?: string;
  prompt: string;
  maxTokens?: number;
}

export interface LlmProvider {
  readonly name: string;
  /** The model behind the provider; part of every cache key, so switching models never reuses old answers. */
  readonly model?: string;
  /** True when data never leaves this machine (loopback endpoint). */
  readonly isLocal: boolean;
  complete(req: LlmRequest): Promise<string>;
  /** Cheap reachability check so pipelines can skip LLM steps gracefully. */
  ping(): Promise<boolean>;
}

/** Identity for caches: provider name plus model. */
export function cacheId(llm: Pick<LlmProvider, "name" | "model">): string {
  return llm.model ? `${llm.name}:${llm.model}` : llm.name;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly provider: string,
  ) {
    super(`[${provider}] ${message}`);
  }
}

export function isLoopback(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h.endsWith(".localhost");
  } catch {
    return false;
  }
}
