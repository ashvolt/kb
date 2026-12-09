import { z } from "zod";

export const ProviderSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("openai-compatible"),
    /** Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1 · vLLM: http://host:8000/v1 */
    baseUrl: z.string(),
    model: z.string(),
    apiKeyEnv: z.string().optional(),
    /** Context window in tokens. Ollama otherwise uses 4096 and silently drops the start of longer prompts. */
    contextLength: z.number().int().positive().optional(),
    /** Per request. Local models on a CPU can take minutes for long prompts. */
    timeoutMs: z.number().int().positive().optional(),
    /** Thinking models (qwen3, deepseek-r1) on Ollama: false skips the hidden reasoning, much faster on a CPU. */
    think: z.boolean().optional(),
    /** Sampling temperature. Default 0: the same input gives the same answer, so reruns do not change the KB. */
    temperature: z.number().min(0).max(2).optional(),
  }),
  z.object({
    kind: z.literal("anthropic"),
    model: z.string().default("claude-opus-5-5"),
    effort: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  }),
  /** Kiro through its CLI (kiro-cli chat --no-interactive): one process per prompt, no API key needed beyond kiro-cli login. */
  z.object({
    kind: z.literal("kiro"),
    /** Custom agent (kbx kiro init writes kbx-writer and kbx-critic). */
    agent: z.string().optional(),
    /** Kiro model id (kiro-cli chat --list-models). Unset: the agent's or Kiro's default. */
    model: z.string().optional(),
    command: z.string().default("kiro-cli"),
    /** Agent harness; pinned because the default differs between CLI versions. */
    harness: z.enum(["v2", "v3"]).default("v3"),
    extraArgs: z.array(z.string()).default([]),
    /** Folder kiro-cli runs in. Default: <workDir>/kiro, away from the code. */
    cwd: z.string().optional(),
    timeoutMs: z.number().int().positive().optional(),
  }),
  /** Any command-line tool that reads a prompt and prints the answer. */
  z.object({
    kind: z.literal("command"),
    command: z.string(),
    args: z.array(z.string()).default([]),
    promptVia: z.enum(["stdin", "arg"]).default("stdin"),
    cwd: z.string().optional(),
    timeoutMs: z.number().int().positive().optional(),
    /** Cache identity; change it when the tool's model changes. */
    model: z.string().optional(),
    /** True only if the tool keeps data on this machine. */
    local: z.boolean().default(false),
    /** The service the tool sends data to; a profile approves it with cloud: [service]. */
    service: z.string().optional(),
  }),
]);
export type ProviderConfig = z.infer<typeof ProviderSchema>;

/** Pipeline steps that may use a model. Each is routed to a provider independently. */
export const LLM_TASKS = ["summarize", "generate", "critique", "code"] as const;
export type LlmTask = (typeof LLM_TASKS)[number];

const RoutesSchema = z.partialRecord(z.enum(LLM_TASKS), z.string());

/** A named set of routes (and extra providers) that can be switched per run: kbx --llm kiro … */
export const LlmProfileSchema = z.object({
  providers: z.record(z.string(), ProviderSchema).default({}),
  routes: RoutesSchema,
  localOnly: z.boolean().optional(),
  /** Cloud services this profile may send data to while localOnly is true, e.g. ["kiro"]. Every other cloud provider stays blocked. */
  cloud: z.array(z.string()).optional(),
  /** Calls a step may run at once (see LlmConfig.concurrency). */
  concurrency: z.number().int().min(1).max(16).optional(),
});
export type LlmProfile = z.infer<typeof LlmProfileSchema>;

export const LlmConfigSchema = z.object({
  providers: z.record(z.string(), ProviderSchema).default({}),
  /** task -> provider name. Unset task = step skipped. */
  routes: RoutesSchema.default({}),
  /** Hard privacy switch: refuse any provider that is not on localhost (except services listed in cloud). */
  localOnly: z.boolean().default(true),
  /** Cloud services approved while localOnly is true. Usually set by a profile, not here. */
  cloud: z.array(z.string()).default([]),
  profiles: z.record(z.string(), LlmProfileSchema).optional(),
  /**
   * How many model calls one step (features, enrich, intake, critique) runs at once: the work is split
   * across that many kiro-cli processes or API requests. --jobs overrides it. Unset: 3 for cloud
   * providers (Kiro, APIs), 1 for a local model (one GPU gains little).
   */
  concurrency: z.number().int().min(1).max(16).optional(),
  /** Profile used when no --llm flag or KBX_LLM is given. */
  profile: z.string().optional(),
});
export type LlmConfig = z.infer<typeof LlmConfigSchema>;

/**
 * The configuration a run actually uses: the chosen profile's routes and providers laid over the base.
 * `name` comes from --llm or KBX_LLM; without it llm.profile is used; with neither, the base config as is.
 */
export function resolveLlmConfig(cfg: LlmConfig, name?: string): LlmConfig & { activeProfile?: string } {
  const chosen = name || cfg.profile;
  if (!chosen) return cfg;
  const p = cfg.profiles?.[chosen];
  if (!p) {
    const known = Object.keys(cfg.profiles ?? {});
    throw new Error(`LLM profile "${chosen}" is not defined${known.length ? `; known profiles: ${known.join(", ")}` : ": add it under llm.profiles in kbx.config.json"}`);
  }
  return {
    ...cfg,
    providers: { ...cfg.providers, ...p.providers },
    routes: p.routes,
    localOnly: p.localOnly ?? cfg.localOnly,
    cloud: p.cloud ?? cfg.cloud,
    concurrency: p.concurrency ?? cfg.concurrency,
    activeProfile: chosen,
  };
}

export const DEFAULT_LLM_CONFIG: LlmConfig = LlmConfigSchema.parse({
  providers: {
    local: { kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "qwen2.5-coder:7b" },
    claude: { kind: "anthropic", model: "claude-opus-5-5", effort: "high" },
  },
  routes: { summarize: "local", generate: "local", critique: "local", code: "local" },
  localOnly: true,
});
