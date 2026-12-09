/**
 * Runs `fn` over `items` with at most `n` running at once and returns the results in the items'
 * order. Used to split one step's model calls across several model instances (kiro-cli processes,
 * Ollama slots); the caller applies the results in order, so the outcome does not depend on `n`.
 */
export async function mapPool<T, R>(items: readonly T[], n: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
  return out;
}
