import pc from "picocolors";
import { LlmRouter } from "@kbx/llm";
import { guardMany } from "@kbx/spec";
import type { ResolvedConfig } from "./config.js";

/** The LLM router for a run. Says (on stderr, once per provider) when a step's data leaves this machine. */
export function llmRouter(cfg: ResolvedConfig): LlmRouter {
  return new LlmRouter(cfg.llm, (m) => console.error(pc.yellow(`☁ ${m}`)), (texts, meta) => guardMany(texts, meta));
}
