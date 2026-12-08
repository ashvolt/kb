import path from "node:path";
import { makeId, slugify, type EdgeType, type NodeType } from "@kbx/spec";
import { locRef, normalizeRoutePath, type Fact, type ScanResult } from "./facts.js";
import type { ApiContract } from "./contract.js";

/** A node as the generator sees it, before merging with what is already on disk. */
export interface Draft {
  id: string;
  type: NodeType;
  title: string;
  attrs: Record<string, unknown>;
  edges: Partial<Record<EdgeType, string[]>>;
  code: string[]; // evidence refs
  tags: string[];
}

type F<K extends Fact["kind"]> = Extract<Fact, { kind: K }>;

const SKIP_SEGMENTS = new Set(["api", "v1", "v2", "v3", "rest", "public", "internal", ":param", ""]);

export function deriveDrafts(scan: ScanResult): Map<string, Draft> {
  const drafts = new Map<string, Draft>();
  const of = <K extends Fact["kind"]>(k: K) => scan.facts.filter((f): f is F<K> => f.kind === k);

  const put = (d: Omit<Draft, "edges" | "code" | "tags"> & Partial<Draft>, evidence?: string) => {
    let cur = drafts.get(d.id);
    if (!cur) {
      cur = { edges: {}, code: [], tags: [], ...d };
      drafts.set(d.id, cur);
    } else {
      cur.attrs = { ...cur.attrs, ...d.attrs };
    }
    if (evidence && !cur.code.includes(evidence)) cur.code.push(evidence);
    return cur;
  };
  const link = (from: Draft, rel: EdgeType, to: string) => {
    if (from.id === to) return;
    const arr = (from.edges[rel] ??= []);
    if (!arr.includes(to)) arr.push(to);
  };

  // ---- Product root
  const productName = scan.projectName ?? path.basename(scan.repo);
  const product = put({ id: makeId("Product", productName), type: "Product", title: titleCase(productName), attrs: {} });
  const moduleFor = (resource: string) => {
    const m = put({ id: makeId("Module", resource), type: "Module", title: titleCase(resource), attrs: { resource } });
    link(m, "part_of", product.id);
    return m;
  };

  /** Entities/pages: module decided at the end from the APIs they touch; this is the fallback. */
  const fallbackRes = new Map<string, string>();

  // ---- Endpoints
  const endpointIndex: { method: string; norm: string; id: string }[] = [];
  for (const e of of("endpoint")) {
    const norm = normalizeRoutePath(e.path);
    const id = makeId("Endpoint", `${e.method}-${norm.replace(/:param/g, "by-id")}`);
    const d = put(
      { id, type: "Endpoint", title: `${e.method} ${norm}`, attrs: { method: e.method, path: norm, rawPath: e.path, framework: e.framework, handler: e.handler, ...contractAttrs(e.contract) } },
      locRef(e.loc),
    );
    d.tags = uniq([...d.tags, "api", e.framework]);
    endpointIndex.push({ method: e.method, norm, id });
    const res = resourceOf(norm);
    if (res) link(d, "part_of", moduleFor(res).id);
  }

  // ---- Entities
  const entities = of("entity");
  for (const en of entities) {
    const d = put({ id: makeId("Entity", en.name), type: "Entity", title: en.name, attrs: { fields: en.fields, framework: en.framework } }, locRef(en.loc));
    d.tags = uniq([...d.tags, "data", en.framework]);
    fallbackRes.set(d.id, plural(slugify(en.name)));
  }
  // Endpoint -> Entity (name heuristic; validator will confirm later)
  for (const ep of endpointIndex) {
    const segs = ep.norm.split("/").filter((s) => !SKIP_SEGMENTS.has(s));
    for (const en of entities) {
      const target = slugify(en.name);
      if (segs.some((s) => singular(slugify(s)) === target)) {
        link(drafts.get(ep.id)!, ep.method === "GET" || ep.method === "HEAD" ? "reads" : "writes", makeId("Entity", en.name));
      }
    }
  }

  // ---- Components
  const comps = of("component");
  const compId = (name: string) => makeId("Component", name);
  for (const c of comps) {
    const d = put({ id: compId(c.name), type: "Component", title: c.name, attrs: { isPage: c.isPage } }, locRef(c.loc));
    d.tags = uniq([...d.tags, "ui"]);
    for (const r of c.renders) if (comps.some((x) => x.name === r)) link(d, "renders", compId(r));
  }

  // ---- API calls: Component -> Endpoint
  const unresolved = new Map<string, string[]>();
  for (const call of of("api-call")) {
    const norm = normalizeRoutePath(call.path);
    const hit = matchEndpoint(endpointIndex, call.method, norm);
    const owner = call.inComponent ? drafts.get(compId(call.inComponent)) : undefined;
    if (hit && owner) link(owner, "calls", hit.id);
    else if (owner) (unresolved.get(owner.id) ?? unresolved.set(owner.id, []).get(owner.id)!).push(`${call.method} ${norm}`);
    if (owner && !owner.code.includes(locRef(call.loc))) owner.code.push(locRef(call.loc));
  }
  for (const [id, calls] of unresolved) drafts.get(id)!.attrs.unresolvedCalls = uniq(calls);

  // ---- Pages (routes). A component flagged as a page without a route still becomes a Page.
  const routedComponents = new Set<string>();
  for (const r of of("ui-route")) {
    const norm = normalizeRoutePath(r.path);
    const id = makeId("Page", norm === "/" ? "home" : norm.replace(/:param/g, "detail"));
    const label = r.component ? humanize(r.component) : titleCase(norm.split("/").filter(Boolean).pop() ?? "Home");
    const d = put({ id, type: "Page", title: `${label}`, attrs: { route: norm, rawRoute: r.path, component: r.component, framework: r.framework } }, locRef(r.loc));
    d.tags = uniq([...d.tags, "ux"]);
    if (r.component) {
      routedComponents.add(r.component);
      if (drafts.has(compId(r.component))) link(d, "renders", compId(r.component));
    }
    // error pages (/404, /500, /_error) share one module instead of a module each
    const res = /^\/(\d{3}|_?error)$/.test(norm) ? "errors" : resourceOf(norm);
    if (res) fallbackRes.set(d.id, res);
  }
  // several routes rendered by components with the same name ("Settings Page" for /settings/account,
  // /settings/billing, …): title them by route so each page is recognisable
  const routedPages = [...drafts.values()].filter((d) => d.type === "Page" && typeof d.attrs.route === "string");
  const byRoute = (d: Draft) => {
    const parts = String(d.attrs.route).split("/").filter(Boolean).map((s) => (s === ":param" ? "Detail" : titleCase(s)));
    return parts.length ? parts.join(" › ") : "Home";
  };
  // twice: a route title can itself clash with another page's name ("Settings" and a component called "settings")
  for (let pass = 0; pass < 2; pass++) {
    const sameTitle = new Map<string, Draft[]>();
    for (const d of routedPages) sameTitle.set(d.title.toLowerCase(), [...(sameTitle.get(d.title.toLowerCase()) ?? []), d]);
    for (const group of sameTitle.values()) if (group.length > 1) for (const d of group) d.title = byRoute(d);
  }

  for (const c of comps) {
    if (!c.isPage || routedComponents.has(c.name)) continue;
    const d = put({ id: makeId("Page", c.name.replace(/(Page|Screen|View)$/, "") || c.name), type: "Page", title: humanize(c.name), attrs: { route: null, component: c.name } }, locRef(c.loc));
    d.tags = uniq([...d.tags, "ux", "unrouted"]);
    link(d, "renders", compId(c.name));
    fallbackRes.set(d.id, slugify(c.name.replace(/(Page|Screen|View)$/, "")));
  }

  // ---- Module assignment: join the module of the endpoints this node reads/writes or (via renders) calls
  const endpointsTouching = (d: Draft): string[] => {
    if (d.type === "Entity")
      return endpointIndex.map((e) => drafts.get(e.id)!).filter((e) => [...(e.edges.reads ?? []), ...(e.edges.writes ?? [])].includes(d.id)).map((e) => e.id);
    const seen = new Set<string>();
    const eps: string[] = [];
    const stack = [d.id];
    while (stack.length) {
      const x = drafts.get(stack.pop()!);
      if (!x || seen.has(x.id)) continue;
      seen.add(x.id);
      eps.push(...(x.edges.calls ?? []));
      stack.push(...(x.edges.renders ?? []));
    }
    return eps;
  };
  for (const [id, fallback] of fallbackRes) {
    const d = drafts.get(id)!;
    const mods = endpointsTouching(d).flatMap((e) => drafts.get(e)?.edges.part_of ?? []);
    link(d, "part_of", mostCommon(mods) ?? moduleFor(fallback).id);
  }

  // Deterministic output: same code -> byte-identical files (keeps git diffs and rebuilds quiet)
  for (const d of drafts.values()) {
    d.code.sort();
    for (const rel of Object.keys(d.edges) as EdgeType[]) d.edges[rel]!.sort();
  }
  return drafts;
}

/** Interface facts read from the handler, kept only where the code shows something (no empty keys in the KB). */
function contractAttrs(c: ApiContract | undefined): Record<string, unknown> {
  if (!c) return {};
  const request: Record<string, unknown> = {};
  if (c.path.length) request.path = c.path;
  if (c.query.length) request.query = c.query;
  if (c.body.length) request.body = c.body;
  if (c.bodyType) request.bodyType = c.bodyType;
  if (c.bodyPassThrough) request.bodyPassThrough = true;
  return {
    ...(Object.keys(request).length ? { request } : {}),
    ...(c.responses.length ? { responses: c.responses } : {}),
    ...(c.auth.length ? { auth: c.auth } : {}),
  };
}

function matchEndpoint(index: { method: string; norm: string; id: string }[], method: string, norm: string) {
  const methodOk = (m: string) => m === method || m === "ANY" || m === "ALL";
  return (
    index.find((e) => methodOk(e.method) && e.norm === norm) ??
    // axios baseURL / proxy prefixes: "/orders" on the client vs "/api/orders" on the server
    index.find((e) => methodOk(e.method) && (e.norm.endsWith(norm) || norm.endsWith(e.norm)) && Math.min(e.norm.length, norm.length) > 1)
  );
}

export function resourceOf(norm: string): string | undefined {
  const s = norm.split("/").find((x) => !SKIP_SEGMENTS.has(x));
  return s ? slugify(s) : undefined;
}

function mostCommon(xs: string[]): string | undefined {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
}

function singular(s: string) {
  if (s.endsWith("ies")) return s.slice(0, -3) + "y";
  if (/(ses|xes|zes|ches|shes)$/.test(s)) return s.slice(0, -2);
  if (s.endsWith("s") && !s.endsWith("ss")) return s.slice(0, -1);
  return s;
}
function plural(s: string) {
  if (s.endsWith("s")) return s;
  if (/[^aeiou]y$/.test(s)) return s.slice(0, -1) + "ies";
  return s + "s";
}
function titleCase(s: string) {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
function humanize(name: string) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}
function uniq<T>(a: T[]) {
  return [...new Set(a)];
}
