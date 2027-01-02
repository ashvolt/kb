import path from "node:path";
import { asBuiltOf, contractOf, entityModel, makeId, slugify, uniqueId, type ContractBody, type EdgeType, type KbNode, type NodeType } from "@kbx/spec";
import { locRef, normalizeRoutePath, type Column, type DataAccess, type Fact, type Reach, type ScanResult } from "./facts.js";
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
      {
        id,
        type: "Endpoint",
        title: `${e.method} ${norm}`,
        attrs: {
          method: e.method,
          path: norm,
          rawPath: e.path,
          framework: e.framework,
          handler: e.handler,
          ...contractAttrs(e.contract),
          ...(e.validation?.length ? { validation: e.validation } : {}),
          ...reachAttrs(e.reach),
        },
      },
      locRef(e.loc),
    );
    d.tags = uniq([...d.tags, "api", e.framework]);
    endpointIndex.push({ method: e.method, norm, id });
    const res = resourceOf(norm);
    if (res) link(d, "part_of", moduleFor(res).id);
  }

  // ---- Entities: models (ORM) first, then tables (SQL DDL, migrations), which join the model they store
  const entities = of("entity");
  const entityIds = new Map<string, string>(); // model name, table name, singular slug -> entity id
  const keysOf = (name: string) => [name, name.toLowerCase(), singular(slugify(name))];
  const entityFor = (name: string) => entityIds.get(name) ?? entityIds.get(name.toLowerCase()) ?? entityIds.get(singular(slugify(name)));
  const isTable = (en: F<"entity">) => en.framework === "sql" || en.framework === "knex";
  for (const en of [...entities.filter((e) => !isTable(e)), ...entities.filter(isTable)]) {
    const tableName = en.table ?? (isTable(en) ? en.name : undefined);
    const existing = (tableName && entityFor(tableName)) || entityFor(en.name);
    const id = existing ?? makeId("Entity", isTable(en) ? singular(en.name) : en.name);
    const title = existing ? drafts.get(existing)!.title : isTable(en) ? titleCase(singular(en.name)) : en.name;
    const prev = drafts.get(id);
    const attrs: Record<string, unknown> = { fields: mergeColumns((prev?.attrs.fields as Column[]) ?? [], en.fields) };
    if (!prev) attrs.framework = en.framework;
    if (tableName) attrs.table = tableName;
    if (prev && prev.attrs.framework !== en.framework) attrs.schemaFrom = uniq([...((prev.attrs.schemaFrom as string[]) ?? [String(prev.attrs.framework)]), en.framework]);
    const d = put({ id, type: "Entity", title, attrs }, locRef(en.loc));
    d.tags = uniq([...d.tags, "data", en.framework]);
    fallbackRes.set(d.id, plural(slugify(singular(en.name))));
    for (const k of [...keysOf(en.name), ...(tableName ? keysOf(tableName) : [])]) if (!entityIds.has(k)) entityIds.set(k, id);
  }
  // Endpoint -> Entity: the data operations the handler's code reaches; the URL's resource name only when none is found
  for (const ep of endpointIndex) {
    const d = drafts.get(ep.id)!;
    const access = (d.attrs.dataAccess as DataAccess[] | undefined) ?? [];
    for (const a of access) {
      let ent = entityFor(a.entity);
      // a table the code queries with SQL that no schema in the repo declares
      if (!ent && /SQL|knex/.test(a.call)) {
        ent = makeId("Entity", singular(a.entity));
        const t = put({ id: ent, type: "Entity", title: titleCase(singular(a.entity)), attrs: { fields: [], framework: "sql", table: a.entity, declared: false } }, a.ref);
        t.tags = uniq([...t.tags, "data", "sql"]);
        fallbackRes.set(ent, plural(slugify(singular(a.entity))));
        for (const k of keysOf(a.entity)) if (!entityIds.has(k)) entityIds.set(k, ent);
      }
      if (ent) link(d, a.op === "read" ? "reads" : "writes", ent);
    }
    if (access.length) continue;
    const segs = ep.norm.split("/").filter((s) => !SKIP_SEGMENTS.has(s));
    for (const en of entities) {
      const target = slugify(singular(en.name));
      const id = entityFor(en.table ?? en.name);
      if (id && segs.some((s) => singular(slugify(s)) === target)) link(drafts.get(ep.id)!, ep.method === "GET" || ep.method === "HEAD" ? "reads" : "writes", id);
    }
  }

  // ---- The neutral model of each entity (framework words go to asBuilt) and the contract of each API
  for (const d of drafts.values()) {
    if (d.type !== "Entity") continue;
    const cols = (d.attrs.fields as Column[]) ?? [];
    const fw = typeof d.attrs.framework === "string" ? d.attrs.framework : undefined;
    d.attrs.model = entityModel(cols, fw, (name) => entityFor(name));
    const built = asBuiltOf(cols, fw, typeof d.attrs.table === "string" ? d.attrs.table : undefined);
    if (Object.keys(built).length) d.attrs.asBuilt = built;
  }
  for (const ep of endpointIndex) {
    const d = drafts.get(ep.id)!;
    const c = contractOf({ fm: { attrs: d.attrs } } as unknown as KbNode);
    // what a successful answer carries: the entity the handler reads (one, or a list) or creates
    const access = (d.attrs.dataAccess as DataAccess[] | undefined) ?? [];
    const reads = access.filter((a) => a.op === "read");
    const writes = access.filter((a) => a.op === "write");
    const one = (call: string) => /\.(findById|findOne|findUnique|findFirst|get|getOne|findByPk|first|retrieve)\b/i.test(call) || /\bLIMIT 1\b/i.test(call);
    let body: ContractBody | undefined;
    const target = (a: DataAccess | undefined) => (a ? entityFor(a.entity) : undefined);
    if (ep.method === "GET" && reads.length === 1 && target(reads[0])) body = { ref: target(reads[0])!, ...(one(reads[0]!.call) || /\/:[^/]+$|\{[^}]+\}$/.test(ep.norm) ? {} : { list: true }) };
    else if ((ep.method === "POST" || ep.method === "PUT" || ep.method === "PATCH") && writes.length === 1 && target(writes[0]) && !/delete|remove|destroy/i.test(writes[0]!.call)) body = { ref: target(writes[0])! };
    if (body) for (const r of c.responses) if (r.seen && (r.status === 200 || r.status === 201) && !r.body) r.body = body;
    // a body passed on whole to one entity's write: its fields are that entity's
    if (c.request.body?.passThrough && !c.request.body.ref && writes.length === 1 && target(writes[0])) c.request.body.ref = target(writes[0]);
    d.attrs.contract = c;
  }

  // ---- Datastores: the database the code connects to (env variable names only, never values)
  const stores = of("datastore");
  for (const s of stores) {
    const d = put({ id: makeId("Integration", `${dbSlug(s.name)}-database`), type: "Integration", title: `${s.name} database`, attrs: { kind: "database", engine: s.name, client: s.client, ...(s.env.length ? { env: s.env } : {}) } }, locRef(s.loc));
    d.tags = uniq([...d.tags, "data", "database", s.client]);
    link(d, "part_of", product.id);
  }
  const sqlStore = stores.find((s) => !/MongoDB|Redis/.test(s.name));
  const mongoStore = stores.find((s) => s.name === "MongoDB");
  for (const d of drafts.values()) {
    if (d.type !== "Entity") continue;
    const store = d.attrs.framework === "mongoose" ? mongoStore : sqlStore;
    if (!store) continue;
    d.attrs.store = `${store.name} database`;
    link(d, "depends_on", makeId("Integration", `${dbSlug(store.name)}-database`));
  }

  // ---- Components
  const comps = of("component");
  const compId = (name: string) => makeId("Component", name);
  for (const c of comps) {
    const attrs: Record<string, unknown> = { isPage: c.isPage };
    if (c.framework) attrs.framework = c.framework;
    if (c.selector) attrs.selector = c.selector;
    if (c.inputs?.length) attrs.inputs = c.inputs;
    if (c.outputs?.length) attrs.outputs = c.outputs;
    if (c.template) attrs.template = c.template;
    if (c.styles?.length) attrs.styles = c.styles;
    if (c.ui) attrs.ui = c.ui;
    // components from a library (<Tabs>, <Card>, <DataGrid>): what the part of the screen is built as
    const lib = c.renders.filter((r) => !comps.some((x) => x.name === r));
    if (lib.length) attrs.uses = lib;
    const d = put({ id: compId(c.name), type: "Component", title: c.name, attrs }, locRef(c.loc));
    d.tags = uniq([...d.tags, "ui", ...(c.framework ? [c.framework] : [])]);
    if (c.template && !d.code.includes(c.template)) d.code.push(c.template);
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
  // calls made through services, hooks and API wrappers in other files (call graph)
  for (const c of comps) {
    const owner = drafts.get(compId(c.name));
    if (!owner) continue;
    for (const call of c.reach?.calls ?? []) {
      const norm = normalizeRoutePath(call.path);
      const hit = matchEndpoint(endpointIndex, call.method, norm);
      if (hit) link(owner, "calls", hit.id);
      else (unresolved.get(owner.id) ?? unresolved.set(owner.id, []).get(owner.id)!).push(`${call.method} ${norm}`);
    }
  }
  for (const [id, calls] of unresolved) {
    const owner = drafts.get(id)!;
    const left = uniq(calls).filter((c) => !(owner.edges.calls ?? []).some((e) => drafts.get(e)?.title === c));
    if (left.length) owner.attrs.unresolvedCalls = left;
  }

  // ---- Pages (routes). A component flagged as a page without a route still becomes a Page.
  const routedComponents = new Set<string>();
  for (const r of of("ui-route")) {
    const norm = normalizeRoutePath(r.path);
    const id = makeId("Page", norm === "/" ? "home" : norm.replace(/:param/g, "detail"));
    const label = r.component ? display(r.component) : titleCase(norm.split("/").filter(Boolean).pop() ?? "Home");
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
    const base = c.name.replace(/Component$/, "").replace(/(Page|Screen|View)$/, "") || c.name;
    const d = put({ id: makeId("Page", base), type: "Page", title: display(c.name), attrs: { route: null, component: c.name } }, locRef(c.loc));
    d.tags = uniq([...d.tags, "ux", "unrouted"]);
    link(d, "renders", compId(c.name));
    fallbackRes.set(d.id, slugify(base));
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

  // ---- Interactions: one user action on one element, linked to the APIs it reaches
  const pages = [...drafts.values()].filter((d) => d.type === "Page" && typeof d.attrs.route === "string");
  const usedIds = new Set<string>();
  for (const it of of("interaction")) {
    const comp = drafts.get(compId(it.component));
    // a handler nobody can name, that calls nothing and shows nothing (a prop passed on, a local toggle) is a
    // fact about the component's code, not something a user does: no page for it
    const reactionsAll = [...(it.reactions ?? []), ...(it.reach?.reactions ?? [])];
    const el = it.element as { label?: string; control?: string; testId?: string };
    const passOn = !it.handler || /^(this\.)?props\.|^set[A-Z]\w*$|^on[A-Z]\w*$|^emit$/.test(it.handler);
    if (passOn && !el.label && !el.control && !el.testId && !(it.reach?.calls ?? []).length && !it.validations?.length && !reactionsAll.length) continue;
    const what = it.element.label ?? it.element.control ?? it.handler ?? it.element.tag;
    const id = uniqueId("Interaction", `${it.component.replace(/Component$/, "")}-${it.event}-${what}`, usedIds);
    usedIds.add(id);
    const reactions = [...(it.reactions ?? []), ...(it.reach?.reactions ?? [])];
    const attrs: Record<string, unknown> = {
      component: it.component,
      element: it.element,
      event: it.event,
      framework: it.framework,
    };
    if (it.handler) attrs.handler = it.handler;
    if (it.condition) attrs.condition = it.condition;
    if (it.inList) attrs.inList = true;
    if (it.reach?.chain.length) attrs.chain = chainNames(it.reach);
    if (it.validations?.length) attrs.validations = it.validations;
    if (reactions.length) attrs.reactions = uniqBy(reactions, (r) => `${r.kind}|${r.text}|${r.branch}`);
    const label = it.element.label ? `“${it.element.label}”` : (it.handler ?? it.element.control ?? it.element.tag);
    const d = put({ id, type: "Interaction", title: `${display(it.component)}: ${label} (${it.event})`, attrs }, locRef(it.loc));
    d.tags = uniq([...d.tags, "ux", "interaction", it.framework]);
    if (comp) link(d, "part_of", comp.id);
    const unresolvedCalls: string[] = [];
    for (const call of it.reach?.calls ?? []) {
      const norm = normalizeRoutePath(call.path);
      const hit = matchEndpoint(endpointIndex, call.method, norm);
      if (hit) link(d, "calls", hit.id);
      else unresolvedCalls.push(`${call.method} ${norm}`);
      if (!d.code.includes(call.ref)) d.code.push(call.ref);
    }
    if (unresolvedCalls.length) d.attrs.unresolvedCalls = uniq(unresolvedCalls);
    for (const r of reactions) {
      if (r.kind !== "navigate") continue;
      const target = normalizeRoutePath(r.text);
      const page = pages.find((p) => p.attrs.route === target);
      if (page) link(d, "navigates_to", page.id);
    }
    const mod = mostCommon((d.edges.calls ?? []).flatMap((e) => drafts.get(e)?.edges.part_of ?? []));
    if (mod) link(d, "part_of", mod);
  }

  // Deterministic output: same code -> byte-identical files (keeps git diffs and rebuilds quiet)
  for (const d of drafts.values()) {
    d.code.sort();
    for (const rel of Object.keys(d.edges) as EdgeType[]) d.edges[rel]!.sort();
  }
  return drafts;
}

/** What the handler reaches in code: the functions it goes through and the data operations it does. */
function reachAttrs(r: Reach | undefined): Record<string, unknown> {
  if (!r) return {};
  const out: Record<string, unknown> = {};
  if (r.chain.length) out.handlerChain = chainNames(r);
  if (r.data.length) out.dataAccess = r.data.map((d) => ({ entity: d.entity, op: d.op, call: d.call, ref: d.ref, ...(d.columns?.length ? { columns: d.columns } : {}) }));
  return out;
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

/** Columns of one entity from several schemas (model + DDL + migrations): one per name, details combined. */
function mergeColumns(a: Column[], b: Column[]): Column[] {
  const out = a.map((c) => ({ ...c }));
  for (const c of b) {
    const hit = out.find((x) => x.name === c.name);
    if (!hit) out.push({ ...c });
    else for (const [k, v] of Object.entries(c)) if (v !== undefined && (hit as Record<string, unknown>)[k] === undefined) (hit as Record<string, unknown>)[k] = v;
  }
  return out;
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
/** A component name for people: Angular's `Component` suffix dropped. */
function display(name: string) {
  return humanize(name.replace(/(.)Component$/, "$1"));
}
function uniqBy<T>(a: T[], key: (x: T) => string) {
  const seen = new Set<string>();
  return a.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}
function uniq<T>(a: T[]) {
  return [...new Set(a)];
}

/** "PostgreSQL" -> "postgresql", "SQL Server" -> "sql-server" (no camel-case split inside product names). */
function dbSlug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/** Functions of a chain as readers can tell them apart: a bare exported `create` is named by its file (`orders.controller.create`). */
function chainNames(r: Reach): string[] {
  return r.chain.map((q, i) => {
    const at = r.chainLocs?.[i];
    if (q.includes(".") || q.includes(" ") || !at) return q;
    const base = path.basename(at.file, path.extname(at.file));
    return base === "index" ? `${path.basename(path.dirname(at.file))}.${q}` : `${base}.${q}`;
  });
}
