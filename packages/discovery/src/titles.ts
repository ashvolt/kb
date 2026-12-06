import { slugify } from "@kbx/spec";

/**
 * Look up a title the way people (and models) refer to things: exactly, or a little shorter or longer
 * ("Place an order" for "Place an order online"). A near match counts only when it is the single one,
 * and only for titles long enough to mean something.
 */
export function findByTitle<T>(index: Map<string, T>, title: string): T | undefined {
  const s = slugify(title);
  const exact = index.get(s);
  if (exact !== undefined) return exact;
  if (s.length < 8) return undefined;
  const near = [...index.entries()].filter(([t]) => t.length >= 8 && (t.startsWith(`${s}-`) || s.startsWith(`${t}-`)));
  return near.length === 1 ? near[0]![1] : undefined;
}
