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
]);
export type ProviderConfig = z.infer<typeof ProviderSchema>;

/** Pipeline steps that may use a model. Each is routed to a provider independently. */
export const LLM_TASKS = ["summarize", "generate", "critique", "code"] as const;
export type LlmTask = (typeof LLM_TASKS)[number];

export const LlmConfigSchema = z.object({
  providers: z.record(z.string(), ProviderSchema).default({}),
  /** task -> provider name. Unset task = step skipped. */
  routes: z.partialRecord(z.enum(LLM_TASKS), z.string()).default({}),
  /** Hard privacy switch: refuse any provider that is not on localhost. */
  localOnly: z.boolean().default(true),
});
export type LlmConfig = z.infer<typeof LlmConfigSchema>;

export const DEFAULT_LLM_CONFIG: LlmConfig = LlmConfigSchema.parse({
  providers: {
    local: { kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", model: "qwen2.5-coder:7b" },
    claude: { kind: "anthropic", model: "claude-opus-5-5", effort: "high" },
  },
  routes: { summarize: "local", generate: "local", critique: "local", code: "local" },
  localOnly: true,
});
