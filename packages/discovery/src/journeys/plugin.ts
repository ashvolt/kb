import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { makeId, nodePath, type Edges, type KbNode, type NodeDraft } from "@kbx/spec";
import { definePlugin } from "../plugin.js";
import { matchRoute, type Routable } from "../runtime/routes.js";
import { describeTarget, normLabel, type RawJourney, type RawStep, type Target } from "./steps.js";
import { parseE2e } from "./tests.js";
import { parseHar, parseTrace, unzip } from "./recordings.js";

export const JOURNEYS_PLUGIN_ID = "discovery.journeys";

export interface JourneysOptions {
  /** e2e test files (globs, repo-relative). Default: Playwright and Cypress spec files anywhere. */
  tests?: string[];
  /**
   * Recorded sessions: HAR files, Playwright trace.zip files or unzipped trace folders (globs), or
   * { path, role, title } to say who was using the app. Default: *.har and trace.zip in the repo.
   */
  recordings?: (string | { path: string; role?: string; title?: string })[];
  /** Globs never read. */
  ignore?: string[];
}

/** One step of a UserFlow as stored in `attrs.steps`. */
export interface FlowStep {
  n: number;
  kind: RawStep["kind"];
  /** What happened, in words: `open /orders`, `click “Save”`, `POST /api/orders (201)`. */
  text: string;
  page?: string;
  interaction?: string;
  endpoint?: string;
  /** The action was not recorded, only the request it sent: matched to the one action that sends it. */
  inferred?: true;
  /** Nothing in the KB matched it. */
  unmatched?: true;
}

const DEFAULT_TESTS = ["**/*.{spec,test,e2e}.{ts,js,mjs,cjs,tsx,jsx}", "**/*.cy.{ts,js,tsx,jsx}"];
const DEFAULT_RECORDINGS = ["**/*.har", "**/trace.zip"];
const ALWAYS_IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**", "**/coverage/**"];
const E2E_MARK = /@playwright\/test|\bcy\s*\.\s*(visit|get|contains)\s*\(|\bpage\s*\.\s*goto\s*\(/;

interface Act {
  id: string;
  keys: Set<string>;
  event: string;
  parents: string[];
  calls: string[];
  navigates: string[];
}

export const journeysPlugin = definePlugin({
  id: JOURNEYS_PLUGIN_ID,
  mode: "brownfield",
  description: "User journeys from e2e tests (Playwright, Cypress) and recorded sessions (HAR, Playwright traces), scrubbed on import",
  async discover(ctx) {
    const o = ctx.options as JourneysOptions;
    const ignore = [...ALWAYS_IGNORE, ...(o.ignore ?? [])];
    const warnings: string[] = [];
    const journeys: RawJourney[] = [];

    // ---- e2e tests
    const testFiles = (await fg(o.tests ?? DEFAULT_TESTS, { cwd: ctx.repo, ignore, dot: false })).sort();
    let testFileCount = 0;
    for (const rel of testFiles) {
      const text = await readFile(path.join(ctx.repo, rel), "utf8");
      if (!E2E_MARK.test(text)) continue; // unit tests
      testFileCount++;
      try {
        journeys.push(...parseE2e(text, rel));
      } catch (e) {
        warnings.push(`${rel}: could not read the tests (${(e as Error).message})`);
      }
    }

    // ---- recordings
    const recs = (o.recordings ?? DEFAULT_RECORDINGS).map((r) => (typeof r === "string" ? { path: r } : r));
    let recordingCount = 0;
    for (const r of recs) {
      const hits = await fg(r.path, { cwd: ctx.repo, ignore, dot: true, onlyFiles: false, unique: true });
      for (const rel of hits.sort()) {
        const abs = path.join(ctx.repo, rel);
        try {
          const j = await readRecording(abs, rel.split(path.sep).join("/"));
          if (!j) continue;
          recordingCount++;
          journeys.push({ ...j, role: r.role ?? j.role, title: r.title ?? j.title });
        } catch (e) {
          warnings.push(`${rel}: could not read the recording (${(e as Error).message})`);
        }
      }
    }

    const { nodes } = await ctx.kb.loadAll();
    const drafts = toDrafts(journeys, nodes, warnings);
    ctx.log(`${journeys.length} journeys from ${testFileCount} test files and ${recordingCount} recordings`);
    const flows = drafts.filter((d) => d.type === "UserFlow");
    const steps = flows.flatMap((f) => (f.attrs?.steps ?? []) as FlowStep[]);
    return {
      drafts,
      warnings,
      stats: { testFiles: testFileCount, recordings: recordingCount, flows: flows.length, steps: steps.length, matched: steps.filter((s) => !s.unmatched).length },
    };
  },
});

async function readRecording(abs: string, rel: string): Promise<RawJourney | undefined> {
  const st = await stat(abs);
  if (st.isDirectory()) {
    const names = (await readdir(abs)).filter((n) => /\.(trace|network)$/.test(n));
    if (!names.length) return undefined;
    const files = new Map<string, string>();
    for (const n of names) files.set(n, await readFile(path.join(abs, n), "utf8"));
    return parseTrace(files, rel);
  }
  if (/\.har$/i.test(abs)) return parseHar(await readFile(abs, "utf8"), rel);
  if (/\.zip$/i.test(abs)) {
    const files = new Map<string, string>();
    for (const [n, data] of unzip(await readFile(abs))) if (/\.(trace|network)$/.test(n)) files.set(n, Buffer.from(data).toString("utf8"));
    return files.size ? parseTrace(files, rel) : undefined;
  }
  return undefined;
}

const stripCall = (s: string) => s.replace(/\(.*$/, "").replace(/^this\./, "");

/** KB nodes the steps can point at. */
function indexKb(nodes: KbNode[]) {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const pages: Routable[] = nodes.filter((n) => n.fm.type === "Page" && typeof n.fm.attrs.route === "string").map((n) => ({ id: n.fm.id, template: n.fm.attrs.route as string }));
  const endpoints: Routable[] = nodes
    .filter((n) => n.fm.type === "Endpoint" && typeof n.fm.attrs.path === "string")
    .map((n) => ({ id: n.fm.id, template: n.fm.attrs.path as string, method: String(n.fm.attrs.method ?? "").toUpperCase() || undefined }));
  const acts: Act[] = nodes
    .filter((n) => n.fm.type === "Interaction")
    .map((n) => {
      const el = (n.fm.attrs.element ?? {}) as { label?: string; control?: string };
      const handler = typeof n.fm.attrs.handler === "string" ? stripCall(n.fm.attrs.handler) : undefined;
      const keys = new Set([el.label, el.control, handler].filter((x): x is string => !!x).map(normLabel).filter(Boolean));
      return { id: n.fm.id, keys, event: String(n.fm.attrs.event ?? ""), parents: n.fm.edges.part_of ?? [], calls: n.fm.edges.calls ?? [], navigates: n.fm.edges.navigates_to ?? [] };
    });
  /** Components shown on a page (renders, transitively). */
  const shown = new Map<string, Set<string>>();
  const onPage = (page: string) => {
    let set = shown.get(page);
    if (set) return set;
    set = new Set([page]);
    const stack = [page];
    while (stack.length) for (const c of byId.get(stack.pop()!)?.fm.edges.renders ?? []) if (!set.has(c)) set.add(c), stack.push(c);
    shown.set(page, set);
    return set;
  };
  return { byId, pages, endpoints, acts, onPage };
}

type Kb = ReturnType<typeof indexKb>;

const CLICK_EVENTS = /click|submit|tap|press|ngsubmit/i;
const INPUT_EVENTS = /input|change|model|blur|keyup|keydown/i;

/** The one Interaction a test step acts on, preferring the current page's. */
function findAct(kb: Kb, t: Target, kind: RawStep["kind"], page: string | undefined): Act | undefined {
  const keys = [t.label, t.testId].filter((x): x is string => !!x).map(normLabel).filter(Boolean);
  if (!keys.length) return undefined;
  const events = kind === "click" ? CLICK_EVENTS : INPUT_EVENTS;
  const pick = (xs: Act[]) => {
    if (xs.length <= 1) return xs[0];
    const byEvent = xs.filter((a) => events.test(a.event));
    return byEvent.length === 1 ? byEvent[0] : undefined;
  };
  const all = kb.acts.filter((a) => keys.some((k) => a.keys.has(k)));
  if (page) {
    const here = kb.onPage(page);
    const local = all.filter((a) => a.parents.some((p) => here.has(p)));
    if (local.length) return pick(local);
  }
  return pick(all);
}

function linkSteps(j: RawJourney, kb: Kb): FlowStep[] {
  const out: Omit<FlowStep, "n">[] = [];
  let page: string | undefined;
  const pageFor = (p: string) => matchRoute(p, kb.pages)?.id;
  for (const s of j.steps) {
    switch (s.kind) {
      case "open": {
        page = pageFor(s.path);
        out.push({ kind: "open", text: `open ${s.path}`, ...(page ? { page } : { unmatched: true }) });
        break;
      }
      case "see": {
        if (s.path) {
          const p = pageFor(s.path);
          if (p) page = p;
          out.push({ kind: "see", text: `arrive at ${s.path}`, ...(p ? { page: p } : { unmatched: true }) });
        } else out.push({ kind: "see", text: `see “${s.text ?? ""}”` });
        break;
      }
      case "call": {
        const ep = matchRoute(s.path, kb.endpoints, s.method || undefined);
        const text = `${s.method || "call"} ${s.path}${s.status ? ` (${s.status})` : ""}`;
        // a recording only has the request: name the action on this page that sends it, if exactly one does
        const prev = out[out.length - 1];
        const prevCalls = prev?.interaction ? kb.acts.find((a) => a.id === prev.interaction)?.calls ?? [] : [];
        if (ep && !j.test && s.method && s.method !== "GET" && !prevCalls.includes(ep.id) && page) {
          const here = kb.onPage(page);
          const senders = kb.acts.filter((a) => a.calls.includes(ep.id) && a.parents.some((p) => here.has(p)));
          const one = senders.length === 1 ? kb.byId.get(senders[0]!.id) : undefined;
          const label = (one?.fm.attrs.element as { label?: string } | undefined)?.label;
          if (one) out.push({ kind: "click", text: label ? `click “${label}”` : "click", interaction: one.fm.id, inferred: true });
        }
        out.push({ kind: "call", text, ...(ep ? { endpoint: ep.id } : { unmatched: true }) });
        break;
      }
      default: {
        const act = findAct(kb, s.target, s.kind, page);
        out.push({ kind: s.kind, text: `${s.kind} ${describeTarget(s.target)}`, ...(act ? { interaction: act.id } : s.kind === "click" ? { unmatched: true } : {}) });
        if (act?.navigates.length === 1) page = act.navigates[0];
      }
    }
  }
  return out.map((s, i) => ({ n: i + 1, ...s }));
}

const NODE_PREFIX_TC = makeId("TestCase", "x").slice(0, -1);

const SOURCE_NAME: Record<RawJourney["source"], string> = { playwright: "Playwright test", cypress: "Cypress test", har: "HAR recording", trace: "Playwright trace" };

export function toDrafts(journeys: RawJourney[], nodes: KbNode[], warnings: string[]): NodeDraft[] {
  const kb = indexKb(nodes);
  const drafts: NodeDraft[] = [];
  const used = new Set<string>();
  const roles = new Map<string, { flows: string[]; code: string[]; runtime: string[] }>();
  const ordered = [...journeys].sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  for (const j of ordered) {
    if (!j.steps.length) {
      warnings.push(`${j.file}${j.line ? `:${j.line}` : ""}: “${j.title}” has no steps kbx can read`);
      continue;
    }
    let id = makeId("UserFlow", j.title);
    for (let i = 2; used.has(id); i++) id = makeId("UserFlow", `${j.title}-${i}`);
    used.add(id);
    const steps = linkSteps(j, kb);
    const where = j.line ? `${j.file}#L${j.line}` : j.file;
    const edges: Edges = {};
    const add = (k: keyof Edges, v?: string) => {
      if (!v) return;
      const list = (edges[k] ??= []);
      if (!list.includes(v)) list.push(v);
    };
    for (const s of steps) {
      add("navigates_to", s.page);
      add("performs", s.interaction);
      add("calls", s.endpoint);
    }
    const unmatched = steps.filter((s) => s.unmatched).length;
    if (unmatched === steps.length) warnings.push(`${where}: “${j.title}” matches nothing in the KB (run static discovery first?)`);
    const attrs: Record<string, unknown> = { source: j.source, file: j.file, steps };
    if (j.line) attrs.line = j.line;
    if (j.role) attrs.role = j.role;
    const evidence = j.test ? { code: [where] } : { runtime: [`recorded in ${j.file}`] };
    drafts.push({
      id,
      type: "UserFlow",
      title: j.title,
      attrs,
      edges,
      evidence,
      tags: ["journey", j.source],
      confidence: j.test ? 0.75 : 0.6,
      blocks: { journey: { heading: "Steps", content: renderSteps(id, j, steps, kb) } },
    });
    if (j.test) {
      const verifies = [id, ...(edges.performs ?? []), ...(edges.calls ?? [])];
      drafts.push({
        id: `${NODE_PREFIX_TC}${id.slice(id.indexOf("-") + 1)}`,
        type: "TestCase",
        title: j.title,
        attrs: { kind: "e2e", automation: j.source, file: j.file, ...(j.line ? { line: j.line } : {}) },
        edges: { verifies },
        evidence: { code: [where] },
        tags: ["e2e", j.source],
        confidence: 0.8,
      });
    }
    if (j.role) {
      const r = roles.get(j.role) ?? { flows: [], code: [], runtime: [] };
      r.flows.push(id);
      (j.test ? r.code : r.runtime).push(j.test ? where : `recorded in ${j.file}`);
      roles.set(j.role, r);
    }
  }
  for (const [name, r] of roles) drafts.push({ id: makeId("Role", name), type: "Role", title: name, edges: { performs: r.flows }, evidence: { code: r.code, runtime: r.runtime }, confidence: 0.6 });
  return drafts;
}

const escapeMd = (s: string) => s.replace(/[|*_`[\]<>]/g, (c) => `\\${c}`);

function renderSteps(id: string, j: RawJourney, steps: FlowStep[], kb: Kb): string {
  const from = path.posix.dirname(nodePath("UserFlow", id));
  const link = (target?: string) => {
    const n = target ? kb.byId.get(target) : undefined;
    return n ? `[${escapeMd(n.fm.title)}](${path.posix.relative(from, n.path)})` : target ? `\`${target}\`` : "";
  };
  const lines: string[] = [];
  lines.push(`${SOURCE_NAME[j.source]} \`${j.line ? `${j.file}:${j.line}` : j.file}\`${j.role ? `, as **${escapeMd(j.role)}**` : ""}.`, "");
  for (const s of steps) {
    const parts = [escapeMd(s.text)];
    if (s.page) parts.push(`→ ${link(s.page)}`);
    if (s.interaction) {
      parts.push(`→ ${link(s.interaction)}`);
      const calls = kb.acts.find((a) => a.id === s.interaction)?.calls ?? [];
      if (calls.length && s.kind !== "call") parts.push(`(calls ${calls.map(link).join(", ")})`);
    }
    if (s.endpoint) parts.push(`→ ${link(s.endpoint)}`);
    if (s.inferred) parts.push("_(inferred from the request it sent)_");
    if (s.unmatched) parts.push("_(not found in the KB)_");
    lines.push(`${s.n}. ${parts.join(" ")}`);
  }
  return lines.join("\n");
}
