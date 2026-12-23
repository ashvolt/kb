import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { makeId, nodePath, uniqueId, type Edges, type KbNode, type NodeDraft } from "@kbx/spec";
import { definePlugin, pluginAssetPath } from "../plugin.js";
import { matchRoute, type Routable } from "../runtime/routes.js";
import { describeScreenStep, describeTarget, describeUi, normLabel, SCREEN_STEP, type RawJourney, type RawStep, type Target } from "./steps.js";
import { parseE2e } from "./tests.js";
import { parseHar, parseSession, parseTrace, unzip } from "./recordings.js";
import { mergeWalks } from "./merge.js";
import { walkedAttrs } from "../record/coverage.js";
import { CODE_FILE, RESULTS_FILE } from "./run.js";
import { SESSION_SUFFIX, type UiChange } from "../record/session.js";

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
  /**
   * Folders with `kbx record` sessions (`*.kbx-session.json`), absolute or repo-relative.
   * Default: the work dir's `recordings` folder (.kbx/recordings).
   */
  sessions?: string[];
  /**
   * What the KB gets of the values entered in recorded sessions: "masked" (default, j***@x.com), "real" (test
   * data only: they are committed with the KB) or "none".
   */
  valuesInKb?: "masked" | "real" | "none";
  /**
   * Put session screenshots into the KB (_assets/discovery.journeys/flows/…). They show real data, so by
   * default only with valuesInKb "real".
   */
  screenshotsInKb?: boolean;
  /**
   * Folders with Playwright test results (`kbx journeys run`), absolute or repo-relative: their
   * trace.zip files are imported as test runs. Default: the work dir's `test-results` folder.
   */
  traces?: string[];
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
  /** Recorded sessions: ms from the start. */
  t?: number;
  /** call: how long it took, ms. */
  ms?: number;
  /** call: HTTP status. */
  status?: number;
  /** call: why it failed (net::ERR_…). */
  failed?: string;
  /** call: the step (n) that caused it. */
  causedBy?: number;
  /** KB-relative screenshot after the step. */
  shot?: string;
  /** open / see: the screen's title or heading. */
  screen?: string;
  /** "Mark step" label starting here. */
  mark?: string;
  /** Messages the app showed after the step. */
  shows?: string[];
  /** What was entered or chosen (masked unless valuesInKb is "real"). */
  value?: string;
  /** press, submit: the key used. */
  key?: string;
  /** What changed on the screen after the step. */
  ui?: UiChange[];
  /** The browser tab, when the recording used more than one. */
  tab?: number;
  /** Merged walks: which one it is from (attrs.parts), and its number there. */
  from?: { part: number; n: number };
  /** Recorded actions: where on the screen it happened (dialog, tab, step, form, named part), outermost first. */
  within?: { kind: string; name?: string }[];
  /** call: query parameter names, and the fields sent and returned with their types. */
  query?: string[];
  sends?: string[];
  returns?: string[];
}

const DEFAULT_TESTS = ["**/*.{spec,test,e2e}.{ts,js,mjs,cjs,tsx,jsx}", "**/*.cy.{ts,js,tsx,jsx}"];
const DEFAULT_RECORDINGS = ["**/*.har", "**/trace.zip"];
// .kbx holds recorded sessions (with their raw traces) and test runs: read from there only through `sessions` and `traces`
const ALWAYS_IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**", "**/coverage/**", "**/.kbx/**"];
const E2E_MARK = /@playwright\/test|\bcy\s*\.\s*(visit|get|contains)\s*\(|\bpage\s*\.\s*goto\s*\(/;

interface Act {
  id: string;
  keys: Set<string>;
  /** The element's tag in the code (tr, Button), and whether the code gives it a fixed label. */
  tag?: string;
  labelled: boolean;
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
        journeys.push(...withCovers(parseE2e(text, rel), text));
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

    // ---- test runs (kbx journeys run): traces with timings
    for (const dir of [...new Set((o.traces ?? [path.resolve(ctx.workDir, "..", "test-results")]).map((d) => path.resolve(ctx.repo, d)))]) {
      const files = (await fg("**/trace.zip", { cwd: dir, absolute: true, suppressErrors: true }).catch(() => [])).sort();
      const outcomes = await runOutcomes(path.join(dir, RESULTS_FILE));
      const code = await readFile(path.join(dir, CODE_FILE), "utf8").then((t) => JSON.parse(t) as Record<string, string>, () => undefined);
      for (const abs of files) {
        const shown = path.relative(ctx.repo, abs).split(path.sep).join("/");
        try {
          const j = await readRecording(abs, shown);
          if (!j) continue;
          recordingCount++;
          const outcome = outcomes.get(path.resolve(abs).toLowerCase());
          journeys.push({ ...j, ...(outcome ? { outcome } : {}), ...(code ? { code } : {}), title: j.testRun ? `Test run: ${j.title}` : `Test run: ${path.basename(path.dirname(abs)).replace(/-(chromium|firefox|webkit|msedge|chrome)(-retry\d+)?$/, "").replace(/-[0-9a-f]{5}-/, "-").replace(/[-_]+/g, " ")}` });
        } catch (e) {
          warnings.push(`${shown}: could not read the trace (${(e as Error).message})`);
        }
      }
    }

    // ---- kbx record sessions
    let sessionCount = 0;
    const sessionDirs = (o.sessions ?? [path.resolve(ctx.workDir, "..", "recordings")]).map((d) => path.resolve(ctx.repo, d));
    for (const dir of [...new Set(sessionDirs)]) {
      const files = (await fg(`**/*${SESSION_SUFFIX}`, { cwd: dir, absolute: true, ignore: ["**/raw/**"], suppressErrors: true }).catch(() => [])).sort();
      for (const abs of files) {
        const shown = path.relative(ctx.repo, abs).split(path.sep).join("/");
        try {
          journeys.push(parseSession(await readFile(abs, "utf8"), shown, abs, o.valuesInKb));
          sessionCount++;
        } catch (e) {
          warnings.push(`${shown}: could not read the session (${(e as Error).message})`);
        }
      }
    }

    const { nodes } = await ctx.kb.loadAll();
    // the same workflow recorded again (same title and role): the newest session is the flow. The autopilot's
    // walks of a module are merged instead: each walked only what the earlier ones had not
    const pages = new Set(nodes.filter((n) => n.fm.type === "Page" && n.fm.status !== "stale" && n.fm.status !== "deprecated").map((n) => n.fm.id));
    const same = new Map<string, RawJourney[]>();
    for (const j of journeys) {
      if (!j.session) continue;
      const k = `${j.title.toLowerCase()}|${j.role ?? ""}|${j.session.mode === "auto"}`;
      same.set(k, [...(same.get(k) ?? []), j]);
    }
    const flows = [...same.values()].map((js) => (js[0]!.session!.mode === "auto" ? mergeWalks(js, (p) => pages.has(p)) : js.reduce((a, b) => (b.session!.recordedAt > a.session!.recordedAt ? b : a))));
    journeys.splice(0, journeys.length, ...journeys.filter((j) => !j.session), ...flows);

    const shots: { path: string; from: string }[] = [];
    const drafts = toDrafts(journeys, nodes, warnings, { shots, screenshotsInKb: o.screenshotsInKb ?? o.valuesInKb === "real" });
    const assets: { path: string; data: Uint8Array }[] = [];
    for (const s of shots) {
      try {
        assets.push({ path: s.path, data: await readFile(s.from) });
      } catch {
        warnings.push(`screenshot missing: ${s.from}`);
      }
    }
    ctx.log(`${journeys.length} journeys from ${testFileCount} test files, ${recordingCount} recordings and ${sessionCount} recorded sessions`);
    const made = drafts.filter((d) => d.type === "UserFlow");
    const steps = made.flatMap((f) => (f.attrs?.steps ?? []) as FlowStep[]);
    return {
      drafts,
      warnings,
      assets,
      stats: { testFiles: testFileCount, recordings: recordingCount, sessions: sessionCount, flows: made.length, steps: steps.length, matched: steps.filter((s) => !s.unmatched).length },
    };
  },
});

/** Generated tests name their feature in the header and the criteria each test covers in a comment. */
function withCovers(js: RawJourney[], text: string): RawJourney[] {
  const feature = text.match(/generated by kbx from (FEAT-[\w-]+)/)?.[1];
  const lines = text.split(/\r?\n/);
  return js.map((j) => {
    const verifies = feature ? [feature] : [];
    if (j.line)
      for (let i = j.line; i < Math.min(lines.length, j.line + 6); i++) {
        const m = lines[i]!.match(/\/\/\s*covers:\s*(.+)$/);
        if (m) verifies.push(...m[1]!.split(/[,\s]+/).filter(Boolean));
        if (i > j.line && /\btest\s*\(/.test(lines[i]!)) break;
      }
    return verifies.length ? { ...j, verifies } : j;
  });
}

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
      const el = (n.fm.attrs.element ?? {}) as { label?: string; control?: string; tag?: string };
      const handler = typeof n.fm.attrs.handler === "string" ? stripCall(n.fm.attrs.handler) : undefined;
      const keys = new Set([el.label, el.control, handler].filter((x): x is string => !!x).map(normLabel).filter(Boolean));
      return { id: n.fm.id, keys, tag: el.tag, labelled: !!el.label, event: String(n.fm.attrs.event ?? ""), parents: n.fm.edges.part_of ?? [], calls: n.fm.edges.calls ?? [], navigates: n.fm.edges.navigates_to ?? [] };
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
  return byLabel(kb, t, kind, page) ?? (kind === "click" ? byTag(kb, t, page) : undefined);
}

/**
 * A click on something whose text is data (a table row showing a document's title): no label in the code can
 * match it. The element's tags (its own, and those in its selector: `tbody > tr.cursor-pointer > td`) can, when
 * exactly one click action on this page sits on such a tag and has no fixed label.
 */
function byTag(kb: Kb, t: Target, page: string | undefined): Act | undefined {
  if (!page) return undefined;
  const tags = new Set([t.tag, ...(t.selector ?? "").split(">").map((x) => x.trim().match(/^([a-z][a-z0-9]*)/i)?.[1])].filter((x): x is string => !!x).map((x) => x.toLowerCase()));
  const here = kb.onPage(page);
  const xs = kb.acts.filter((a) => !a.labelled && a.tag && tags.has(a.tag.toLowerCase()) && CLICK_EVENTS.test(a.event) && a.parents.some((p) => here.has(p)));
  return xs.length === 1 ? xs[0] : undefined;
}

function byLabel(kb: Kb, t: Target, kind: RawStep["kind"], page: string | undefined): Act | undefined {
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
  let lastAction = 0;
  const pageFor = (p: string) => matchRoute(p, kb.pages)?.id;
  const timing = (s: RawStep) => ({
    ...(s.t !== undefined ? { t: s.t } : {}),
    ...(s.shot ? { shot: s.shot } : {}),
    ...(s.screen ? { screen: s.screen } : {}),
    ...(s.mark ? { mark: s.mark } : {}),
    ...(s.shows?.length ? { shows: s.shows } : {}),
    ...(s.value !== undefined ? { value: s.value } : {}),
    ...(s.key ? { key: s.key } : {}),
    ...(s.ui?.length ? { ui: s.ui } : {}),
    ...(s.tab ? { tab: s.tab } : {}),
    ...(s.part !== undefined && s.n ? { from: { part: s.part, n: s.n } } : {}),
  });
  // each tab is on a page of its own
  const pageIn = new Map<number, string | undefined>();
  let tab = 1;
  for (const s of j.steps) {
    if (s.tab && s.tab !== tab) {
      pageIn.set(tab, page);
      tab = s.tab;
      page = pageIn.get(tab);
    }
    switch (s.kind) {
      case "open": {
        page = pageFor(s.path);
        out.push({ kind: "open", text: `open ${s.path}`, ...(page ? { page } : { unmatched: true }), ...timing(s) });
        lastAction = out.length;
        break;
      }
      case "see": {
        if (s.path || s.site) {
          const p = s.path ? pageFor(s.path) : undefined;
          if (p) page = p;
          out.push({ kind: "see", text: describeScreenStep(s), ...(p ? { page: p } : s.site ? {} : { unmatched: true }), ...timing(s) });
          lastAction = out.length;
        } else out.push({ kind: "see", text: `see “${s.text ?? ""}”`, ...timing(s) });
        break;
      }
      case "call": {
        const ep = matchRoute(s.path, kb.endpoints, s.method || undefined);
        const text = `${s.method || "call"} ${s.path}${s.status ? ` (${s.status})` : ""}`;
        // a recording only has the request: name the action on this page that sends it, if exactly one does
        const prev = out[out.length - 1];
        const prevCalls = prev?.interaction ? kb.acts.find((a) => a.id === prev.interaction)?.calls ?? [] : [];
        if (ep && !j.test && !j.session && s.method && s.method !== "GET" && !prevCalls.includes(ep.id) && page) {
          const here = kb.onPage(page);
          const senders = kb.acts.filter((a) => a.calls.includes(ep.id) && a.parents.some((p) => here.has(p)));
          const one = senders.length === 1 ? kb.byId.get(senders[0]!.id) : undefined;
          const label = (one?.fm.attrs.element as { label?: string } | undefined)?.label;
          if (one) out.push({ kind: "click", text: label ? `click “${label}”` : "click", interaction: one.fm.id, inferred: true });
        }
        out.push({
          kind: "call",
          text,
          ...(ep ? { endpoint: ep.id } : { unmatched: true }),
          ...(s.status !== undefined ? { status: s.status } : {}),
          ...(s.durationMs !== undefined ? { ms: s.durationMs } : {}),
          ...(s.failed ? { failed: s.failed } : {}),
          ...(s.caused ? { causedBy: lastAction } : {}),
          ...(s.query ? { query: s.query } : {}),
          ...(s.sends ? { sends: s.sends } : {}),
          ...(s.returns ? { returns: s.returns } : {}),
          ...(s.t !== undefined ? { t: s.t } : {}),
        });
        break;
      }
      default: {
        const act = findAct(kb, s.target, s.kind === "submit" || s.kind === "dblclick" ? "click" : s.kind, page);
        const verb = s.kind === "press" ? `press ${s.key ?? "a key"} in` : s.kind === "dblclick" ? "double-click" : s.kind;
        out.push({
          kind: s.kind,
          text: `${verb} ${describeTarget(s.target)}`,
          // the screen it happened on: an action's place is its screen › part (the screen model)
          ...(page ? { page } : {}),
          ...(act ? { interaction: act.id } : s.kind === "click" || s.kind === "dblclick" || s.kind === "submit" ? { unmatched: true } : {}),
          ...(s.target.within?.length ? { within: s.target.within } : {}),
          ...timing(s),
        });
        lastAction = out.length;
        if (act?.navigates.length === 1) page = act.navigates[0];
      }
    }
  }
  // causedBy points at the action's index in `out` (1-based): the same as its n
  return out.map((s, i) => ({ n: i + 1, ...s }));
}

const NODE_PREFIX_TC = makeId("TestCase", "x").slice(0, -1);

const SOURCE_NAME: Record<RawJourney["source"], string> = { playwright: "Playwright test", cypress: "Cypress test", har: "HAR recording", trace: "Playwright trace", recording: "Recorded session" };

export function toDrafts(
  journeys: RawJourney[],
  nodes: KbNode[],
  warnings: string[],
  /** shots: screenshots to copy into the KB (asset path, source file). */
  out: { shots?: { path: string; from: string }[]; screenshotsInKb?: boolean } = {},
): NodeDraft[] {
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
    const id = uniqueId("UserFlow", j.title, used);
    used.add(id);
    const steps = linkSteps(j, kb);
    // screenshots of a recorded session become KB assets (or stay local)
    if (j.session) {
      let shown = 0;
      for (const s of steps) {
        if (s.kind !== "call") shown++;
        if (!s.shot) continue;
        if (out.screenshotsInKb === false || !out.shots) {
          delete s.shot;
          continue;
        }
        const rel = `flows/${id}/${String(shown).padStart(3, "0")}${path.extname(s.shot) || ".jpg"}`;
        out.shots.push({ path: rel, from: path.resolve(j.session.dir, s.shot) });
        s.shot = pluginAssetPath(JOURNEYS_PLUGIN_ID, rel);
      }
    }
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
    // the code it was recorded against, for the pages it is about
    const code = j.session?.code ?? j.code;
    if (code) {
      const about = [...new Set([...steps.map((s) => s.page), ...(j.session?.walk ?? []).map((w) => w.page)])].filter((p): p is string => !!p && !!code[p]).sort();
      if (about.length) attrs.code = Object.fromEntries(about.map((p) => [p, code[p]!]));
    }
    if (j.session?.walk?.length) attrs.walk = walkedAttrs(j.session.walk);
    if (j.session?.parts) attrs.parts = j.session.parts;
    if (j.session) {
      attrs.recordedAt = j.session.recordedAt;
      attrs.durationMs = j.session.durationMs;
      attrs.mode = j.session.mode;
      if (j.session.module) attrs.module = j.session.module;
      if (j.session.background.length) attrs.background = j.session.background;
      if (j.session.unreached?.length) attrs.unreached = j.session.unreached;
    }
    if (j.line) attrs.line = j.line;
    if (j.role) attrs.role = j.role;
    if (j.outcome) attrs.outcome = j.outcome;
    const evidence = j.test ? { code: [where] } : { runtime: (j.session?.parts?.map((p) => p.file) ?? [j.file]).map((f) => `recorded in ${f}`) };
    drafts.push({
      id,
      type: "UserFlow",
      title: j.title,
      attrs,
      edges,
      evidence,
      tags: ["journey", j.source, ...(j.session?.mode === "auto" ? ["autopilot"] : [])],
      confidence: j.test ? 0.75 : j.session ? 0.7 : 0.6,
      blocks: { journey: { heading: "Steps", content: steps.some((s) => s.t !== undefined) ? renderTimed(id, j, steps, kb) : renderSteps(id, j, steps, kb) } },
    });
    if (j.test) {
      const verifies = [...new Set([id, ...(j.verifies ?? []).filter((v) => kb.byId.has(v)), ...(edges.performs ?? []), ...(edges.calls ?? [])])];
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
    if (s.page && (s.kind === "open" || s.kind === "see")) parts.push(`→ ${link(s.page)}`);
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

// ---------------------------------------------------------------- recorded sessions: table and diagrams

const clock = (ms?: number) => {
  if (ms === undefined) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** Mermaid label text: no characters that end a label or a statement. */
const mm = (s: string) => s.replace(/["`;#<>{}[\]|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** The screen in a step's text ("arrive at /orders" → "/orders"). */
const screenName = (text: string) => text.match(SCREEN_STEP)?.[1] || text;

function renderTimed(id: string, j: RawJourney, steps: FlowStep[], kb: Kb): string {
  const from = path.posix.dirname(nodePath("UserFlow", id));
  const title = (target?: string) => (target ? kb.byId.get(target)?.fm.title ?? target : "");
  const link = (target?: string) => {
    const n = target ? kb.byId.get(target) : undefined;
    return n ? `[${escapeMd(n.fm.title)}](${path.posix.relative(from, n.path)})` : target ? `\`${target}\`` : "";
  };
  const actions = steps.filter((s) => s.kind !== "call");
  const calls = steps.filter((s) => s.kind === "call");
  const byCause = new Map<number, FlowStep[]>();
  for (const c of calls) if (c.causedBy) byCause.set(c.causedBy, [...(byCause.get(c.causedBy) ?? []), c]);
  const slow = [...calls].sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0))[0];
  const ses = j.session;
  const lines: string[] = [];

  // ---- header
  const head = [
    `${ses?.mode === "auto" ? "Autopilot walk" : ses?.mode === "test" ? "Journey test run" : SOURCE_NAME[j.source]} \`${j.file}\``,
    j.role ? `as **${escapeMd(j.role)}**` : "",
    ses?.recordedAt ? `on ${ses.recordedAt.slice(0, 10)}` : "",
    ses?.parts ? `with ${ses.parts.length - 1} earlier walk${ses.parts.length === 2 ? "" : "s"} (each page as last walked)` : "",
  ].filter(Boolean);
  const facts = [
    ses ? clock(ses.durationMs) : "",
    `${actions.length} steps`,
    `${calls.length} calls`,
    ...(new Set(actions.map((s) => s.tab).filter(Boolean)).size > 1 ? [`${new Set(actions.map((s) => s.tab).filter(Boolean)).size} browser tabs`] : []),
    slow?.ms !== undefined ? `slowest ${escapeMd(slow.text.replace(/ \(\d+\)$/, ""))} ${slow.ms} ms` : "",
  ].filter(Boolean);
  lines.push(`${head.join(", ")}. ${facts.join(" · ")}.`, "");
  // a test run: how it ended, from Playwright's results
  if (j.outcome) lines.push(`**Outcome:** ${j.outcome.status}${j.outcome.ranAt ? ` on ${j.outcome.ranAt.slice(0, 16).replace("T", " ")}` : ""}${j.outcome.durationMs !== undefined ? ` in ${clock(j.outcome.durationMs)}` : ""}${j.outcome.error ? `: ${escapeMd(j.outcome.error)}` : ""}`, "");

  // ---- step table
  lines.push("| # | When | Step | Screen | Action | API | Status | ms | Shot |", "|---|---|---|---|---|---|---|---|---|");
  const tabs = new Set(actions.map((s) => s.tab).filter(Boolean)).size;
  const screenIn = new Map<number, string>();
  let shownN = 0;
  for (const s of actions) {
    shownN++;
    if (s.page) screenIn.set(s.tab ?? 1, s.page);
    const screen = screenIn.get(s.tab ?? 1);
    const cs = byCause.get(s.n) ?? [];
    const api = cs.map((c) => `${escapeMd(c.text.replace(/ \(\d+\)$/, ""))}${c.endpoint ? ` → ${link(c.endpoint)}` : " _(not in the KB)_"}`).join("<br>");
    const status = cs.map((c) => (c.failed ? `failed: ${escapeMd(c.failed)}` : c.status !== undefined ? (c.status >= 400 ? `${c.status} (error)` : String(c.status)) : "")).join("<br>");
    const ms = cs.map((c) => (c.ms !== undefined ? String(c.ms) : "")).join("<br>");
    const shot = s.shot ? `![step ${shownN}](${path.posix.relative(from, s.shot)})` : "";
    const step = `${s.mark ? `**${escapeMd(s.mark)}**<br>` : ""}${tabs > 1 && s.tab && s.kind !== "see" ? `_tab ${s.tab}:_ ` : ""}${escapeMd(s.text)}${s.value === undefined ? "" : s.value === "ticked" || s.value === "unticked" ? `: ${s.value}` : `: “${escapeMd(s.value.replace(/\s+/g, " ").slice(0, 200))}”`}${s.key && s.kind === "submit" ? ` with ${s.key}` : ""}${s.unmatched && s.kind !== "open" && s.kind !== "see" ? " _(not in the KB)_" : ""}${(s.shows ?? []).map((m) => `<br>shows “${escapeMd(m)}”`).join("")}${(s.ui ?? []).map((u) => `<br>→ ${escapeMd(describeUi(u))}`).join("")}`;
    const scr = s.kind === "open" || s.kind === "see" ? (s.page ? link(s.page) : s.unmatched ? `${escapeMd(s.screen ?? "")} _(no page in the KB)_` : "") : screen ? link(screen) : "";
    lines.push(`| ${shownN} | ${clock(s.t)} | ${step} | ${scr} | ${s.interaction ? link(s.interaction) : ""} | ${api} | ${status} | ${ms} | ${shot} |`);
  }

  // ---- what the calls carried: names and types only
  const carried = actions.flatMap((s, i) => (byCause.get(s.n) ?? []).filter((c) => c.sends || c.returns || c.query).map((c) => ({ c, n: i + 1 })));
  if (carried.length) {
    const some = (xs: string[] | undefined) => (xs?.length ? `${xs.slice(0, 12).map((x) => escapeMd(x)).join("<br>")}${xs.length > 12 ? `<br>… ${xs.length - 12} more` : ""}` : "");
    lines.push("", "### Data exchanged", "", "Field names and types. The data itself stays on the machine that recorded it.", "", "| Step | Call | Query | Sends | Returns |", "|---|---|---|---|---|");
    for (const { c, n } of carried) lines.push(`| ${n} | ${escapeMd(c.text)} | ${some(c.query)} | ${some(c.sends)} | ${some(c.returns)} |`);
  }

  // ---- sequence diagram
  const parts = new Map<string, string>();
  const part = (pageId: string | undefined) => {
    const k = pageId ?? "?";
    if (!parts.has(k)) parts.set(k, `P${parts.size + 1}`);
    return parts.get(k)!;
  };
  const seq: string[] = [];
  let cur: string | undefined;
  for (const s of actions) {
    if (s.mark) seq.push(`  Note over U: ${mm(s.mark)}`);
    if (s.kind === "open" || s.kind === "see") {
      const p = part(s.page ?? `?${screenName(s.text)}`);
      seq.push(cur ? `  ${cur}->>${p}: ${mm(s.text.replace(/^arrive at /, "go to "))}` : `  U->>${p}: ${mm(s.text)}`);
      cur = p;
    } else {
      const p = cur ?? part(undefined);
      cur = p;
      seq.push(`  U->>${p}: ${mm(s.text)}`);
    }
    for (const c of byCause.get(s.n) ?? []) {
      seq.push(`  ${cur}->>API: ${mm(c.text.replace(/ \(\d+\)$/, ""))}`);
      seq.push(`  API-->>${cur}: ${[c.failed ? "failed" : c.status, c.ms !== undefined ? `${c.ms} ms` : ""].filter((x) => x !== undefined && x !== "").join(", ") || "done"}`);
    }
    for (const m of s.shows ?? []) seq.push(`  ${cur ?? part(undefined)}-->>U: “${mm(m)}”`);
  }
  if (seq.length) {
    const declared = [...parts].map(([k, alias]) => `  participant ${alias} as ${mm(k.startsWith("?") ? screenName(k.slice(1)) : title(k))}`);
    lines.push("", "### Sequence", "", "```mermaid", "sequenceDiagram", "  actor U as User", ...declared, "  participant API", ...seq, "```");
  }

  // ---- screen flow
  // going back to a tab is a dotted arrow
  const visits: { key: string; label: string; via?: string; back?: boolean }[] = [];
  let lastAct: string | undefined;
  for (const s of actions) {
    if (s.kind === "open" || s.kind === "see") {
      const key = s.page ?? `?${screenName(s.text)}`;
      const back = /^(switch|close tab)/.test(s.text);
      if (back) lastAct = s.text.replace(/:.*/, "");
      if (visits[visits.length - 1]?.key !== key) visits.push({ key, label: s.page ? title(s.page) : (s.screen ?? screenName(s.text)), via: lastAct, ...(back ? { back } : {}) });
      lastAct = undefined;
    } else if (/^(click|dblclick|submit|select|press)$/.test(s.kind)) lastAct = s.text.replace(/^(click|double-click|submit|select) /, "");
    // only the action right before an arrival led there (typing, a mark or a typed address did not)
    else if (s.kind !== "call") lastAct = undefined;
  }
  if (visits.length > 1) {
    const nodeOf = new Map<string, string>();
    const fl: string[] = [];
    for (const v of visits) if (!nodeOf.has(v.key)) nodeOf.set(v.key, `S${nodeOf.size + 1}`), fl.push(`  ${nodeOf.get(v.key)}["${mm(v.label)}"]`);
    for (let i = 1; i < visits.length; i++) {
      const a = nodeOf.get(visits[i - 1]!.key)!;
      const b = nodeOf.get(visits[i]!.key)!;
      fl.push(visits[i]!.via ? `  ${a} ${visits[i]!.back ? "-.->" : "-->"}|"${mm(visits[i]!.via!)}"| ${b}` : `  ${a} --> ${b}`);
    }
    lines.push("", "### Screen flow", "", "```mermaid", "flowchart LR", ...fl, "```");
  }

  // ---- background calls, pages not reached, raw files
  if (ses?.background.length) {
    lines.push("", `<details><summary>Background calls (${ses.background.reduce((n, b) => n + b.count, 0)}): not caused by a step (polling, prefetch)</summary>`, "", "| Call | Times | Status | p95 ms |", "|---|---|---|---|");
    for (const b of ses.background) {
      const ep = matchRoute(b.path, kb.endpoints, b.method);
      lines.push(`| ${escapeMd(`${b.method} ${b.path}`)}${ep ? ` → ${link(ep.id)}` : ""} | ${b.count} | ${b.status ?? ""} | ${b.p95Ms ?? ""} |`);
    }
    lines.push("", "</details>");
  }
  if (ses?.unreached?.length) {
    lines.push("", "**Not reached:**", "");
    for (const u of ses.unreached) lines.push(`- \`${u.path}\`: ${escapeMd(u.why)}`);
  }
  if (ses && (ses.raw.trace || ses.raw.har || ses.raw.video)) {
    const what = [ses.raw.trace ? "trace" : "", ses.raw.har ? "HAR" : "", ses.raw.video ? "video" : ""].filter(Boolean).join(", ");
    lines.push("", `_Raw ${what} kept on the machine that recorded it (not in the KB): \`kbx record --open ${path.basename(ses.dir)}\` replays it in the Playwright trace viewer._`);
  }
  return lines.join("\n");
}

/**
 * Each test's outcome in Playwright's JSON results, by the absolute path of its trace (lower case: Windows paths).
 * No results file (an older run, another runner): no outcomes, the traces are still read.
 */
export async function runOutcomes(file: string): Promise<Map<string, NonNullable<RawJourney["outcome"]>>> {
  const out = new Map<string, NonNullable<RawJourney["outcome"]>>();
  const j = await readFile(file, "utf8").then((t) => JSON.parse(t) as { suites?: unknown[] }, () => undefined);
  type Result = { status?: string; duration?: number; startTime?: string; error?: { message?: string }; errors?: { message?: string }[]; attachments?: { name?: string; path?: string }[] };
  type Suite = { suites?: Suite[]; specs?: { tests?: { results?: Result[] }[] }[] };
  const visit = (s: Suite) => {
    for (const spec of s.specs ?? [])
      for (const t of spec.tests ?? [])
        for (const r of t.results ?? []) {
          const trace = r.attachments?.find((a) => a.name === "trace" && a.path)?.path;
          if (!trace || !r.status) continue;
          // the error's first line, without the terminal's colours
          const msg = (r.error?.message ?? r.errors?.[0]?.message)?.replace(/\x1b\[[0-9;]*m/g, "").split("\n").find((l) => l.trim())?.trim();
          out.set(path.resolve(trace).toLowerCase(), { status: r.status, ...(msg ? { error: msg.slice(0, 300) } : {}), ...(r.duration !== undefined ? { durationMs: r.duration } : {}), ...(r.startTime ? { ranAt: r.startTime } : {}) });
        }
    for (const c of s.suites ?? []) visit(c);
  };
  for (const s of (j?.suites ?? []) as Suite[]) visit(s);
  return out;
}
