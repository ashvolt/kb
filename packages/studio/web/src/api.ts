export interface TypeInfo {
  name: string;
  prefix: string;
  folder: string;
  set: string;
  workItem: boolean;
  /** Shown inside its page (Interaction, Form), not listed. */
  part?: boolean;
}

export interface Meta {
  manifest: { product: string; view: string; spec: string; docs: string[] } | null;
  user: string | null;
  mode: "local" | "team";
  types: TypeInfo[];
  edges: { name: string; out: string; in: string }[];
  statuses: string[];
  workItemStates: string[];
  /** Change requests available (git repository). */
  flow: boolean;
  /** CR actions allowed (local mode). */
  flowWrite: boolean;
  /** Guided interview available. */
  interview: boolean;
  /** Download as PDF / Word available (kbx studio gives the writer). */
  exports?: boolean;
}

export interface InterviewQuestion {
  key: string;
  section: "product" | "people" | "capabilities" | "features" | "quality" | "context";
  text: string;
  help: string;
  list: boolean;
  optional?: boolean;
  choices?: string[];
}

export interface InterviewState {
  questions: InterviewQuestion[];
  answered: number;
}

export interface CrListItem {
  id: string;
  title: string;
  status: string;
  state: string;
  branch?: string;
  pr?: string;
  changes: number;
  work: Record<string, number>;
}

export interface CrNodeChange {
  id: string;
  type: string;
  title: string;
  kind: "added" | "removed" | "modified";
  status: { before?: string; after?: string };
  summary: string[];
  fields: { path: string; before?: unknown; after?: unknown; added?: string[]; removed?: string[] }[];
  sections: { heading: string; before?: string; after?: string; generated: boolean }[];
}

export interface CrWorkItem {
  id: string;
  type: string;
  title: string;
  state?: string;
  kind?: string;
  parent?: string;
  planned: boolean;
}

export type CrAction = "switch" | "submit" | "approve" | "plan" | "accept";

export interface CrDetail {
  id: string;
  title: string;
  status: string;
  state: string;
  branch?: string;
  base?: string;
  baseRev?: string;
  pr?: string;
  requestedBy?: string;
  approvedBy?: string[];
  approvedAt?: string;
  acceptedBy?: string;
  acceptedAt?: string;
  currentBranch: string;
  reviewedVersion: boolean | null;
  changes: CrNodeChange[];
  work: CrWorkItem[];
  warnings: string[];
  actions: CrAction[];
}

export interface FlowResult {
  message: string;
  url?: string;
  details?: string[];
  id?: string;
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

export type LayoutFileKind = "generated" | "document" | "people" | "template" | "sample" | "page";

export interface LayoutInfo {
  name: string;
  source: "builtin" | "kb";
  dir: string;
  /** Listed in kb.yaml layouts (written by kbx docs). */
  inKb: boolean;
  written: boolean;
}

export interface LayoutFile {
  path: string;
  kind: LayoutFileKind;
  title: string;
  editable: boolean;
}

export interface LayoutPage {
  path: string;
  kind: LayoutFileKind;
  out: string;
  markdown: string;
  warnings: string[];
  needs: { type: string; how: string }[];
  editable: boolean;
  rev: string;
}

/** A document a per-node template makes: the BRD of one capability, the page of one CR. */
export interface NodeDocItem {
  template: string;
  label: string;
  id: string;
  title: string;
  /** Route name: its path under _docs/ without .md (capabilities/CAP-x/brd). */
  name: string;
}

export type TemplateRef = { doc: string } | { layout: string; path: string };

export interface EditableTemplate {
  path: string;
  text: string;
  overridden: boolean;
  builtin: boolean;
  doc?: string;
  rev: string;
}

const templateQuery = (ref: TemplateRef) =>
  "doc" in ref ? `doc=${encodeURIComponent(ref.doc)}` : `layout=${encodeURIComponent(ref.layout)}&path=${encodeURIComponent(ref.path)}`;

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

export interface RuntimeRun {
  id: string;
  title: string;
  /** test: a journey test run; session: recorded by a person; autopilot: walked by kbx. */
  kind: "test" | "session" | "autopilot";
  source: string;
  file?: string;
  role?: string;
  at?: string;
  durationMs?: number;
  /** A test run's outcome from Playwright: passed, failed, timedOut, skipped… */
  outcome?: string;
  error?: string;
  steps: number;
  calls: number;
  failedCalls: number;
  pages: number;
}

/** The reports (src/reports.ts on the server). */
export interface ReportSummary {
  name: "sla" | "debt" | "security";
  title: string;
  exists: boolean;
  counts: Record<string, number>;
  generatedAt?: string;
  source: "kb" | "local" | "shared" | "summary";
}
export interface ReportFinding {
  id: string;
  kind?: string;
  level: string;
  measured?: string;
  title: string;
  subject?: string;
  fix?: string;
  why?: string;
  causes?: string[];
  where?: string[];
  file?: string;
  line?: number;
  workflows?: { title: string; id?: string }[];
  status?: string;
  note?: string;
  seen?: boolean;
  effort?: string;
  [k: string]: unknown;
}
export interface ReportData extends ReportSummary {
  findings: ReportFinding[];
  command: string;
  note?: string;
}

/** The lenses (src/lens.ts on the server). */
export interface LensItem {
  id: string;
  title: string;
  type: string;
  status: string;
}
export type Coverage = "test-passed" | "test-failed" | "recorded" | "walked" | "none";
export interface LensFeature extends LensItem {
  kind?: string;
  module?: LensItem;
  flows: (LensItem & { kind: "test" | "session" | "autopilot" | "other"; outcome?: string })[];
  coverage: Coverage;
  tests: { passed: number; failed: number };
}
export interface BusinessLens {
  capabilities: (LensItem & { features: LensFeature[]; area?: LensItem })[];
  unassigned: LensFeature[];
  stale: number;
}
export interface LensModule extends LensItem {
  areas: LensModule[];
  pages: LensItem[];
  components: LensItem[];
  endpoints: LensItem[];
  entities: LensItem[];
  features: LensItem[];
}
export interface TechnicalLens {
  services: (LensItem & { dependsOn: LensItem[]; path?: string })[];
  modules: LensModule[];
  stale: number;
}

/** The workflow report (src/report.ts on the server). */
export interface ReportCall {
  method: string;
  path: string;
  /** get: asks for data; send: sends or changes data. */
  way: "get" | "send";
  /** The data it is about, in words ("order lines"). */
  about: string;
  /** Who is signed in, settings, tokens: every screen asks; of no interest to a business reader. */
  routine?: true;
  status?: number;
  ms?: number;
  /** It failed: the reason, or its error status. */
  failed?: string;
  endpoint?: { id: string; title: string; summary?: string };
  query?: string[];
  sends?: string[];
  returns?: string[];
  /** Real data, on the recording machine only. */
  url?: string;
  request?: unknown;
  response?: unknown;
}

export interface ReportStep {
  n: number;
  kind: string;
  /** ms from Start. */
  t?: number;
  tab?: number;
  /** What the person did, as a sentence. */
  action: string;
  /** fill, select, check: the field and what was entered. */
  field?: string;
  value?: string;
  screen?: { id?: string; title: string };
  interaction?: { id: string; title: string };
  /** How the element is found: role, test id, form control, selector. */
  target?: Record<string, string>;
  /** What the screen did. */
  effects: string[];
  /** Messages the app showed. */
  shows: string[];
  calls: ReportCall[];
  /** Where its screenshot is served. */
  shot?: string;
  unmatched?: true;
}

export interface ReportPart {
  title: string;
  /** mark: the person named it while recording; auto: a business step kbx found from the steps. */
  by: "mark" | "auto";
  /** What happened in it, in a line. */
  detail?: string;
  /** Something in it did not work. */
  failed?: string;
  steps: ReportStep[];
}

export interface WorkflowReport {
  id: string;
  title: string;
  kind: "test" | "session" | "autopilot";
  role?: string;
  at?: string;
  durationMs?: number;
  outcome?: { status: string; error?: string };
  start: string;
  end: string;
  /** What this report shows, and whether real values can be asked for. */
  values: "real" | "masked";
  realAvailable: boolean;
  parts: ReportPart[];
  /** What was entered, last value per field and screen. */
  entered: { field: string; value: string; screen?: string; step: number }[];
  /** Data asked for and sent, in words, with how often. */
  data: { way: "get" | "send"; about: string; times: number; failed: number }[];
  counts: { steps: number; calls: number; failed: number; tabs: number; screens: number };
  slowest?: { step: number; method: string; path: string; ms: number };
  background: { method: string; path: string; status?: number; count: number; p95Ms?: number }[];
}

/** A feature's business process (src/server.ts, @kbx/docs process.ts). */
export interface ProcessBox {
  id: string;
  kind: string;
  label: string;
  state: "code" | "seen" | "test" | "confirmed" | "edited" | "stale";
  seen: number;
  tested: number;
  ref?: string;
  lane?: string;
  confirmed?: { by?: string; at?: string };
  fresh?: boolean;
}
export interface ProcessView {
  model: { feature: string; title: string; boxes: ProcessBox[]; unseen: { box: string; path: string }[]; coverage: { steps: number; seen: number; runs: number } };
  mermaid: string;
  edits: { rename?: Record<string, string>; hide?: string[]; add?: { id: string; label: string; after: string }[]; confirmed?: Record<string, { by?: string; at?: string }> };
}

/** A screen's parts, actions and ways in (src/server.ts, @kbx/docs screen.ts). */
export interface ScreenRegion {
  id: string;
  name: string;
  component: string;
  patterns: { key: string; family: string; label: string }[];
  actions: { id: string; label: string; kind: string; leadsTo: { screen?: string; screenTitle?: string; dialog?: string; api?: string[] }; condition?: string; code?: string; seen: number; tested: number; feature?: { id: string; title: string }; capability?: { id: string; title: string } }[];
  regions: ScreenRegion[];
  owner: ScreenOwner;
  named: "code" | "model" | "person";
  confirmed?: { by?: string; at?: string };
  alsoOn: string[];
  reads: string[];
  code?: string;
  seen: number;
  tested: number;
  seenAs: string[];
}
/** Whose a part is: from the code (its actions' features and capabilities) or set by a person. */
export interface ScreenOwner {
  kind: "capability" | "feature" | "shared" | "navigation" | "unknown";
  ids: string[];
  titles: string[];
  source: "code" | "person";
}
export interface ScreenView {
  screen: string;
  title: string;
  name: string;
  hub: boolean;
  owners: { id: string; title: string }[];
  route?: string;
  needsId: boolean;
  waysIn: { kind: string; from: string; fromId?: string }[];
  regions: ScreenRegion[];
  roles: string[];
  conditions: string[];
  leadsTo?: { id: string; title: string }[];
  runs: { recordings: number; tests: number; recordedOnly: { label: string; kind: string; where: string; times: number }[]; tabs: string[]; steps: string[]; paths: { actions: string[]; runs: number }[] };
}

/** The findings register and the questions queue (src/server.ts, @kbx/docs findings.ts). */
export interface FindingRow {
  id: string;
  kind: string;
  layer: "business" | "code";
  title: string;
  why: string;
  detail: string;
  screens: { id: string; title: string }[];
  capabilities: { id: string; title: string }[];
  decide: string;
  evidence: string[];
  status: "open" | "accepted" | "fixed" | "ignored";
  decision?: { status?: string; note?: string; by?: string; at?: string };
  reopened?: boolean;
}
export interface QuestionRow {
  id: string;
  kind: string;
  text: string;
  why: string;
  decide: string;
  open: boolean;
  answer?: { answer?: string; by?: string; at?: string };
  reopened?: boolean;
}
export interface QueueRow {
  id: string;
  kind: string;
  text: string;
  why: string;
  affects: string[];
  decide: string;
  reopened?: boolean;
}
export interface FindingsView {
  findings: FindingRow[];
  questions: QuestionRow[];
  queue: QueueRow[];
}
export interface ImpactView {
  impact: { matched: { id: string; title: string }[] };
  business: string;
  developer: string;
  pr: string;
}

export interface SignoffRowView {
  id: string;
  title: string;
  layer: "business" | "code";
  by?: string;
  at: string;
  note?: string;
  state: "signed" | "check again" | "gone";
  changed: { added: string[]; removed: string[] };
}
export interface SignoffsView {
  signoffs: SignoffRowView[];
  signable: { id: string; title: string; type: string }[];
}

export const api = {
  signoffs: () => call<SignoffsView>("GET", "/api/signoffs"),
  signoff: (body: { id: string; layer: "business" | "code"; note?: string; remove?: boolean }) => call<unknown>("POST", "/api/signoff", body),
  register: (view: "business" | "developer") => call<FindingsView>("GET", `/api/findings?view=${view}`),
  decideFinding: (id: string, body: { status?: string; answer?: string; note?: string }) => call<unknown>("POST", `/api/findings/${encodeURIComponent(id)}`, body),
  impact: (q: string) => call<ImpactView>("GET", `/api/impact?q=${encodeURIComponent(q)}`),
  screen: (id: string) => call<ScreenView>("GET", `/api/screen/${encodeURIComponent(id)}`),
  editScreen: (id: string, body: { op: string; part: string; name?: string; owner?: string }) => call<ScreenView>("POST", `/api/screen/${encodeURIComponent(id)}`, body),
  process: (id: string) => call<ProcessView>("GET", `/api/process/${encodeURIComponent(id)}`),
  editProcess: (id: string, op: string, box: string, label?: string) => call<ProcessView>("POST", `/api/process/${encodeURIComponent(id)}`, { op, box, label }),
  report: (id: string, values: "real" | "masked") => call<WorkflowReport>("GET", `/api/report/${encodeURIComponent(id)}?values=${values}`),
  business: () => call<BusinessLens>("GET", "/api/lens/business"),
  technical: () => call<TechnicalLens>("GET", "/api/lens/technical"),
  meta: () => call<Meta>("GET", "/api/meta"),
  runtime: () => call<{ runs: RuntimeRun[]; report: boolean }>("GET", "/api/runtime"),
  nodes: () => call<{ nodes: NodeSummary[]; issues: { path: string; message: string }[] }>("GET", "/api/nodes"),
  node: (id: string) => call<NodeDetail>("GET", `/api/nodes/${encodeURIComponent(id)}`),
  save: (id: string, fm: Frontmatter, body: string, rev: string) => call<{ rev: string }>("PUT", `/api/nodes/${encodeURIComponent(id)}`, { fm, body, rev }),
  create: (input: { type: string; title: string; status?: string; edges?: Record<string, string[]>; attrs?: Record<string, unknown> }) =>
    call<{ id: string }>("POST", "/api/nodes", input),
  docs: () =>
    call<{ templates: { name: string; title: string; source: string; each?: string }[]; nodeDocs: NodeDocItem[] }>("GET", "/api/docs"),
  template: (ref: TemplateRef) => call<EditableTemplate>("GET", `/api/template?${templateQuery(ref)}`),
  saveTemplate: (ref: TemplateRef, text: string, rev: string) => call<{ rev: string }>("PUT", `/api/template?${templateQuery(ref)}`, { text, rev }),
  resetTemplate: (ref: TemplateRef) => call<{ ok: true }>("DELETE", `/api/template?${templateQuery(ref)}`),
  doc: (name: string) =>
    call<{ name: string; template: string; title: string; path: string; markdown: string; warnings: string[] }>("GET", name.includes("/") ? `/api/doc?path=${encodeURIComponent(name)}` : `/api/docs/${encodeURIComponent(name)}`),
  layouts: () => call<{ layouts: LayoutInfo[] }>("GET", "/api/layouts"),
  layoutFiles: (name: string) => call<{ name: string; dir: string; files: LayoutFile[] }>("GET", `/api/layouts/${encodeURIComponent(name)}/files`),
  layoutPage: (name: string, path: string) => call<LayoutPage>("GET", `/api/layouts/${encodeURIComponent(name)}/page?path=${encodeURIComponent(path)}`),
  saveLayoutPage: (name: string, path: string, markdown: string, rev: string) =>
    call<{ rev: string }>("PUT", `/api/layouts/${encodeURIComponent(name)}/page?path=${encodeURIComponent(path)}`, { markdown, rev }),
  newLayoutPage: (name: string, folder: string, title: string) => call<{ path: string }>("POST", `/api/layouts/${encodeURIComponent(name)}/pages`, { folder, title }),
  graph: () => call<{ nodes: { id: string; type: string; title: string; status: string; coverage?: string }[]; edges: { source: string; target: string; rel: string }[] }>("GET", "/api/graph"),
  reports: () => call<{ reports: ReportSummary[] }>("GET", "/api/reports"),
  findings: (name: string) => call<ReportData>("GET", `/api/reports/${encodeURIComponent(name)}`),
  decide: (name: string, ids: string[], change: { status?: string; level?: string | null; note?: string }) => call<ReportData>("POST", `/api/reports/${encodeURIComponent(name)}/decisions`, { ids, ...change }),
  search: (q: string) => call<{ results: { id: string; type: string; title: string; snippet: string }[] }>("GET", `/api/search?q=${encodeURIComponent(q)}`),
  asset: async (p: string): Promise<string | undefined> => {
    const r = await fetch(`/api/assets/${p.split("/").map(encodeURIComponent).join("/")}`);
    return r.ok ? r.text() : undefined;
  },
  flowStatus: () => call<{ branch: string; host: string; reviews: boolean; user?: string }>("GET", "/api/flow/status"),
  crs: () => call<{ crs: CrListItem[] }>("GET", "/api/flow/crs"),
  cr: (id: string) => call<CrDetail>("GET", `/api/flow/crs/${encodeURIComponent(id)}`),
  openCr: (title: string, summary?: string) => call<FlowResult & { id: string }>("POST", "/api/flow/crs", { title, summary }),
  crAction: (id: string, action: CrAction, body: { by?: string[] } = {}) => call<FlowResult>("POST", `/api/flow/crs/${encodeURIComponent(id)}/${action}`, body),
  flowSync: () => call<FlowResult>("POST", "/api/flow/sync", {}),
  interview: () => call<InterviewState>("GET", "/api/interview"),
  answer: (key: string, text: string) => call<{ created: string[]; updated: string[] }>("POST", "/api/interview", { key, text }),
  putAsset: (p: string, data: string) => call<{ path: string }>("PUT", `/api/assets/${p.split("/").map(encodeURIComponent).join("/")}`, data, true),
};

/** Subscribe to on-disk KB changes (discovery runs, git pulls, other editors). */
export function onKbChange(fn: (paths: string[]) => void): () => void {
  const es = new EventSource("/api/events");
  es.addEventListener("change", (e) => fn(JSON.parse((e as MessageEvent).data).paths));
  return () => es.close();
}
