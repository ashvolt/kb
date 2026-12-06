/** Chat models kbx works well with, best first. Tags as Ollama names them. */
export const PREFERRED_LOCAL_MODELS = [
  "qwen2.5-coder:7b",
  "qwen2.5:7b",
  "qwen2.5-coder:14b",
  "qwen2.5:14b",
  "qwen3:8b",
  "llama3.1:8b",
  "qwen2.5-coder:3b",
  "qwen2.5:3b",
  "qwen3:4b",
  "llama3.2:3b",
];

/**
 * Models installed in a local Ollama (`GET /api/tags`). undefined when Ollama does not answer.
 * Only ever asks the given local server.
 */
export async function ollamaModels(baseUrl = "http://localhost:11434", timeoutMs = 1500): Promise<string[] | undefined> {
  const root = baseUrl.replace(/\/v1\/?$/, "").replace(/\/$/, "");
  try {
    const res = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return undefined;
    const j = (await res.json()) as { models?: { name?: string }[] };
    return (j.models ?? []).map((m) => m.name ?? "").filter(Boolean);
  } catch {
    return undefined;
  }
}

/** The model to configure: the wanted one if installed, else the best installed chat model. */
export function pickLocalModel(installed: string[], wanted: string): string | undefined {
  const norm = (m: string) => (m.includes(":") ? m : `${m}:latest`);
  const have = new Set(installed.map(norm));
  if (have.has(norm(wanted))) return wanted;
  const known = PREFERRED_LOCAL_MODELS.find((m) => have.has(m));
  if (known) return known;
  return installed.find((m) => !/embed|minilm|bge|rerank/i.test(m));
}
