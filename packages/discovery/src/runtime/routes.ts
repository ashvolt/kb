/**
 * Turning concrete URLs seen in the browser (/orders/42?x=1) into the route templates
 * used by static discovery (/orders/:param), so runtime evidence lands on the same nodes.
 */

const ID_SEGMENT = [
  /^\d+$/, // 42
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // uuid
  /^[0-9a-f]{24}$/i, // mongo ObjectId
  /^[0-9a-f]{16,}$/i, // hashes
  /^[A-Z]{2,5}-\d+$/, // SKU-12, ORD-7
  /^(?=.*\d)[A-Za-z0-9_-]{12,}$/, // opaque tokens with digits
];

export function isIdSegment(seg: string): boolean {
  return ID_SEGMENT.some((re) => re.test(seg));
}

/** /orders/42/ -> /orders/:param  (query and hash dropped, trailing slash removed) */
export function templateOf(pathname: string): string {
  const segs = pathname.split("/").filter(Boolean).map((s) => (isIdSegment(decodeURIComponent(s)) ? ":param" : s));
  return "/" + segs.join("/");
}

/** Regex for a template whose parameters are ":name", "{name}" or "*" segments. */
export function templateRegex(template: string): RegExp {
  const body = template
    .split("/")
    .filter(Boolean)
    .map((s) => (/^:|^\{.*\}$|^\*$/.test(s) ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^/${body}/?$`);
}

export interface Routable {
  id: string;
  template: string;
  method?: string;
}

/**
 * Best known template for a concrete path: the most specific match (fewest parameters,
 * then longest), so /orders/export/csv beats /orders/:param.
 */
export function matchRoute<T extends Routable>(pathname: string, known: T[], method?: string): T | undefined {
  const clean = "/" + pathname.split("/").filter(Boolean).join("/");
  let best: { r: T; score: number } | undefined;
  for (const r of known) {
    // a handler for every method (Next.js API routes, @RequestMapping) answers any request; an exact one wins
    const any = !!r.method && /^(ANY|ALL)$/i.test(r.method);
    if (method && r.method && r.method !== method && !any) continue;
    if (!templateRegex(r.template).test(clean)) continue;
    const params = r.template.split("/").filter((s) => /^:|^\{|^\*$/.test(s)).length;
    const score = r.template.length - params * 1000 - (any && method ? 500 : 0);
    if (!best || score > best.score) best = { r, score };
  }
  return best?.r;
}

/** Simple glob for ignore lists: "*" within a segment, "**" across segments. */
export function globMatch(pattern: string, pathname: string): boolean {
  const re = pattern
    .split("**")
    .map((p) => p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*"))
    .join(".*");
  return new RegExp(`^${re}$`).test(pathname);
}
