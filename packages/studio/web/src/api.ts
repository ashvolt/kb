export interface TypeInfo {
  name: string;
  prefix: string;
  folder: string;
  set: string;
  workItem: boolean;
}

export interface Meta {
  manifest: { product: string; view: string; spec: string; docs: string[] } | null;
  user: string | null;
  mode: "local" | "team";
  types: TypeInfo[];
  edges: { name: string; out: string; in: string }[];
  statuses: string[];
  workItemStates: string[];
}

export interface NodeSummary {
  id: string;
  type: string;
  title: string;
  status: string;
  confidence: number;
  origin: string;
  owner: string | null;
  tags: string[];
  state: string | null;
  assignee: string | null;
  path: string;
  summary: string;
}

export interface Frontmatter {
  id: string;
  type: string;
  title: string;
  status: string;
  confidence: number;
  origin: string;
  owner?: string;
  tags: string[];
  attrs: Record<string, unknown>;
  edges: Record<string, string[]>;
  evidence: { code: string[]; runtime: string[]; sources: string[] };
  external?: Record<string, string>;
  updated?: string;
  [k: string]: unknown;
}

export interface NodeDetail {
  fm: Frontmatter;
  body: string;
  path: string;
  rev: string;
  incoming: { rel: string; id: string; title: string; type: string }[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown, raw = false): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { ...(body !== undefined && !raw ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "x-kbx": "1" } : {}) },
    body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
    throw new ApiError(res.status, j.message ?? j.error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

export const api = {
  meta: () => call<Meta>("GET", "/api/meta"),
  nodes: () => call<{ nodes: NodeSummary[]; issues: { path: string; message: string }[] }>("GET", "/api/nodes"),
  node: (id: string) => call<NodeDetail>("GET", `/api/nodes/${encodeURIComponent(id)}`),
  save: (id: string, fm: Frontmatter, body: string, rev: string) => call<{ rev: string }>("PUT", `/api/nodes/${encodeURIComponent(id)}`, { fm, body, rev }),
  create: (input: { type: string; title: string; status?: string; edges?: Record<string, string[]>; attrs?: Record<string, unknown> }) =>
    call<{ id: string }>("POST", "/api/nodes", input),
  docs: () => call<{ templates: { name: string; title: string; source: string }[] }>("GET", "/api/docs"),
  doc: (name: string) => call<{ name: string; title: string; path: string; markdown: string; warnings: string[] }>("GET", `/api/docs/${encodeURIComponent(name)}`),
  graph: () => call<{ nodes: { id: string; type: string; title: string; status: string }[]; edges: { source: string; target: string; rel: string }[] }>("GET", "/api/graph"),
  search: (q: string) => call<{ results: { id: string; type: string; title: string; snippet: string }[] }>("GET", `/api/search?q=${encodeURIComponent(q)}`),
  asset: async (p: string): Promise<string | undefined> => {
    const r = await fetch(`/api/assets/${p.split("/").map(encodeURIComponent).join("/")}`);
    return r.ok ? r.text() : undefined;
  },
  putAsset: (p: string, data: string) => call<{ path: string }>("PUT", `/api/assets/${p.split("/").map(encodeURIComponent).join("/")}`, data, true),
};

/** Subscribe to on-disk KB changes (discovery runs, git pulls, other editors). */
export function onKbChange(fn: (paths: string[]) => void): () => void {
  const es = new EventSource("/api/events");
  es.addEventListener("change", (e) => fn(JSON.parse((e as MessageEvent).data).paths));
  return () => es.close();
}
