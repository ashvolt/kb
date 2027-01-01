import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  FLOW_STATUSES,
  WORK_ITEM_TYPES,
  driftOf,
  guardOutgoing,
  pinLabel,
  readPin,
  appendAutoBlock,
  autoBlock,
  getAutoBlock,
  stableHash,
  makeId,
  setAutoBlock,
  type KbNode,
  type KbStore,
  type ReconcileReport,
  type WorkItemState,
} from "@kbx/spec";
import { TASK_TYPES, applyPlan, buildContextPack, describeChange, diffKb, planChanges, specChanges, type ContextPack, type NodeChange, type Plan } from "@kbx/planner";
import { Graph, findings as findingsOf, readinessAll, readinessFalls, FINDINGS_DIR, FINDINGS_DECISIONS, type FindingDecisions, type ReadyFall } from "@kbx/docs";
import type { Git } from "./git.js";
import type { GitHost, PullRequest } from "./hosts.js";
import { loadKbAt } from "./snapshot.js";
import { checkTheseMarkdown, criterionId, parseCriteria, planWriteBack, section, withChangesMade, type ChangeEntry, type WriteBackPlan } from "./writeback.js";

export interface FlowOptions {
  git: Git;
  store: KbStore;
  /** KB folder relative to the git root ("" when the KB is the root). */
  kbRel: string;
  /** Repository root (code), for context packs. */
  repo: string;
  workDir: string;
  /** The git host. Lazy, so commands that do not talk to the host need no token. */
  host?: () => Promise<GitHost>;
  /** Push branches and open/update pull requests (default true when a remote exists). */
  push?: boolean;
  remote?: string;
  today?: string;
  /** Who is running the command (git user.name), for approvals. */
  user?: string;
  log?: (m: string) => void;
}

const today = (f: FlowOptions) => f.today ?? new Date().toISOString().slice(0, 10);
const kbPaths = (f: FlowOptions) => [f.kbRel || "."];
const PLACEHOLDER_SUMMARY = "<!-- Why is this change needed, and who asked for it? Write it here for reviewers. -->";

async function load(f: FlowOptions) {
  const { nodes } = await f.store.loadAll();
  return { nodes, byId: new Map(nodes.map((n) => [n.fm.id, n])) };
}

async function need(f: FlowOptions, id: string, types?: string[]): Promise<KbNode> {
  const { byId } = await load(f);
  const n = byId.get(id);
  if (!n) throw new Error(`no node ${id}`);
  if (types && !types.includes(n.fm.type)) throw new Error(`${id} is a ${n.fm.type}; expected ${types.join(" or ")}`);
  return n;
}

const attr = (n: KbNode, k: string) => (typeof n.fm.attrs[k] === "string" ? (n.fm.attrs[k] as string) : undefined);

async function save(f: FlowOptions, n: KbNode, patch: { status?: KbNode["fm"]["status"]; attrs?: Record<string, unknown>; edges?: KbNode["fm"]["edges"]; external?: Record<string, string>; body?: string }) {
  const fm = { ...n.fm, updated: today(f) };
  if (patch.status) fm.status = patch.status;
  if (patch.attrs) fm.attrs = Object.fromEntries(Object.entries({ ...n.fm.attrs, ...patch.attrs }).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  if (patch.edges) fm.edges = { ...n.fm.edges, ...patch.edges };
  if (patch.external) fm.external = { ...(n.fm.external ?? {}), ...patch.external };
  const next = { fm, body: patch.body ?? n.body, path: n.path };
  await f.store.write(next);
  return next;
}

/**
 * The host to open reviews on, or undefined when reviews are off. Plain git needs no remote
 * (the review is a local file); a real host needs one to push to.
 */
async function reviewHost(f: FlowOptions): Promise<GitHost | undefined> {
  if (!f.host || f.push === false) return undefined;
  const host = await f.host();
  if (host.kind === "git") return host;
  return (await f.git.remoteUrl(f.remote ?? "origin")) !== undefined ? host : undefined;
}

// ============================================================================ change requests

export interface OpenCrResult {
  id: string;
  branch: string;
  path: string;
}

/** Start a change request: a branch `cr/<slug>` and a CR node. Then edit the KB on that branch (spec-first). */
export async function openCr(f: FlowOptions, o: { title: string; requestedBy?: string; summary?: string; base?: string }): Promise<OpenCrResult> {
  const id = makeId("CR", o.title);
  const { byId } = await load(f);
  if (byId.has(id)) throw new Error(`${id} already exists`);
  if (await f.git.isIgnored(f.kbRel)) throw new Error(`git ignores the KB folder (${f.kbRel || "."}); remove it from .gitignore: the spec-first flow versions the KB`);
  const base = o.base ?? (await f.git.currentBranch());
  const branch = `cr/${id.slice(3)}`;
  if (await f.git.branchExists(branch)) throw new Error(`branch ${branch} already exists`);
  await f.git.createBranch(branch, base);
  const body = [
    `# ${o.title}`,
    "",
    "## Summary",
    o.summary?.trim() || PLACEHOLDER_SUMMARY,
    "",
    "## Asked",
    "<!-- What was asked for, in the words of whoever asked (quote the request, the ticket or the meeting). -->",
    "",
    "## Acceptance criteria",
    "<!-- One line each; the ids in brackets are what it checks (a rule, an API, an action, a page):",
    "- AC-1: Given an order that is shipped, when the customer cancels it, then it is refused with a message [RULE-x, API-y]",
    "At submit each line becomes a criterion reviewers approve; at accept each needs a test that names it ([AC-1]). -->",
    "",
    "## To be",
    "<!-- How it works after the change, in plain words: who does what, what the system checks, what changes. -->",
    "",
    "## Spec changes",
    autoBlock("changes", "_No spec changes yet. Edit the KB on this branch (studio or any editor), then run `kbx cr submit`._"),
    "",
    "## Notes",
    "<!-- Free text for everyone. Tools never write here. -->",
    "",
  ].join("\n");
  const rel = await f.store.write({
    fm: {
      id,
      type: "CR",
      title: o.title,
      status: "proposed",
      confidence: 1,
      origin: "human",
      tags: [],
      attrs: { base, branch, requestedBy: o.requestedBy ?? f.user, state: "backlog" },
      edges: {},
      evidence: { code: [], runtime: [], sources: [] },
      updated: today(f),
    },
    body,
  });
  await f.git.commit(`kbx: open ${id}`, kbPaths(f));
  return { id, branch, path: rel };
}

export interface CrChanges {
  baseRev: string;
  base: KbNode[];
  head: KbNode[];
  /** Spec changes (work items, tool output and status-only changes excluded). */
  changes: NodeChange[];
}

/** What a CR changes: its branch's KB against the point where it left its base (pinned at approval). */
export async function crChanges(f: FlowOptions, cr: KbNode): Promise<CrChanges> {
  const baseRev = attr(cr, "baseRev") ?? (await f.git.mergeBase(attr(cr, "base") ?? (await f.git.defaultBranch(f.remote)), "HEAD"));
  const base = (await loadKbAt(f.git, baseRev, f.kbRel)).nodes;
  const { nodes: head } = await f.store.loadAll();
  return { baseRev, base, head, changes: inCrScope(cr, specChanges(diffKb(base, head))) };
}

/**
 * Once a CR is approved its scope is fixed (the nodes it was submitted with): later edits on the
 * same branch (other CRs merged, interview answers, discovery) are not part of it.
 */
export function inCrScope(cr: KbNode, changes: NodeChange[]): NodeChange[] {
  const scope = cr.fm.edges.changes ?? [];
  if (cr.fm.status === "proposed" || !scope.length) return changes;
  const ids = new Set(scope);
  return changes.filter((c) => ids.has(c.id));
}

const AUTO_BLOCKS = /<!-- kbx:auto:([\w.-]+) -->[\s\S]*?<!-- \/kbx:auto:\1 -->/g;

/** Hash of what reviewers saw: the changed nodes' content (status and tool-maintained fields excluded). */
export function specFingerprint(changes: NodeChange[], head: KbNode[]): string {
  const byId = new Map(head.map((n) => [n.fm.id, n]));
  const ids = [...new Set(changes.map((c) => c.id))].sort();
  return stableHash(
    ids.map((id) => {
      const n = byId.get(id);
      if (!n) return [id, "removed"];
      const { status: _s, updated: _u, confidence: _c, evidence: _e, ...fm } = n.fm;
      return [id, fm, n.body.replace(AUTO_BLOCKS, "")];
    }),
  );
}

export interface SubmitResult {
  changes: NodeChange[];
  proposed: string[];
  pr?: PullRequest;
  warnings: string[];
}

/**
 * Put a CR up for review: every changed spec node becomes `proposed`, the CR lists the changes in
 * plain language, and (with a remote) the branch is pushed and a pull request opened or updated.
 */
export async function submitCr(f: FlowOptions, id: string, o: { draft?: boolean } = {}): Promise<SubmitResult> {
  let cr = await need(f, id, ["CR"]);
  if (cr.fm.status !== "proposed") throw new Error(`${id} is ${cr.fm.status}; only a proposed CR can be submitted`);
  const branch = attr(cr, "branch");
  const cur = await f.git.currentBranch();
  if (branch && cur !== branch) throw new Error(`${id} lives on branch ${branch}; you are on ${cur} (git switch ${branch})`);
  const warnings: string[] = [];
  warnings.push(...(await writeCriteria(f, cr)));
  const { changes, head } = await crChanges(f, cr);
  if (!changes.length) throw new Error(`no spec changes on ${cur} yet: edit the KB, then submit`);
  const proposed: string[] = [];
  const byId = new Map(head.map((n) => [n.fm.id, n]));
  for (const c of changes) {
    const n = byId.get(c.id);
    if (!n) {
      warnings.push(`${c.id} was deleted; prefer status "deprecated" so reviewers see what is removed and the planner plans its removal`);
      continue;
    }
    if (!FLOW_STATUSES.has(n.fm.status)) {
      await save(f, n, { status: "proposed" });
      proposed.push(c.id);
    }
  }
  cr = await need(f, id);
  const ids = changes.map((c) => c.id).filter((x) => byId.has(x));
  const fingerprint = specFingerprint(changes, (await f.store.loadAll()).nodes);
  cr = await save(f, cr, { edges: { changes: ids }, attrs: { submitted: fingerprint }, body: setAutoBlock(cr.body, "changes", changesMarkdown(changes, byId, path.posix.dirname(cr.path))) });
  await f.git.commit(`kbx: submit ${id} for review (${changes.length} spec change${changes.length === 1 ? "" : "s"})`, kbPaths(f));

  let pr: PullRequest | undefined;
  const host = await reviewHost(f);
  if (host) {
    if (host.kind !== "git") await f.git.push(cur, f.remote);
    const body = crPrBody(cr, changes, head, f.kbRel);
    const title = `CR: ${cr.fm.title}`;
    const existing = await host.find(cur);
    if (existing && existing.state === "open") {
      await host.update(existing.id, { title, body });
      pr = await host.get(existing.id);
    } else pr = await host.open({ source: cur, target: attr(cr, "base") ?? (await f.git.defaultBranch(f.remote)), title, body, draft: o.draft });
    cr = await save(f, await need(f, id), { attrs: { pr: pr.url }, external: { [host.kind]: pr.id } });
    if (await f.git.commit(`kbx: link ${id} to its pull request`, kbPaths(f))) if (host.kind !== "git") await f.git.push(cur, f.remote);
  }
  return { changes, proposed, pr, warnings };
}

export interface ApproveResult {
  approvedBy: string[];
  approved: string[];
  plan: Plan;
  report: ReconcileReport;
}

/**
 * Approve a CR: the reviewers' approvals on the pull request (or `by`, for plain git) are recorded,
 * its proposed nodes become `approved`, the diff base is pinned, and the planner writes the
 * epic, stories and tasks. Merge the pull request afterwards to publish the approved spec.
 */
export async function approveCr(f: FlowOptions, id: string, o: { by?: string[]; force?: boolean } = {}): Promise<ApproveResult> {
  let cr = await need(f, id, ["CR"]);
  if (cr.fm.status !== "proposed") throw new Error(`${id} is ${cr.fm.status}; only a proposed CR can be approved (use "kbx cr plan" to re-plan)`);
  if (!(cr.fm.edges.changes ?? []).length) throw new Error(`${id} has not been submitted (kbx cr submit ${id})`);
  let approvedBy = [...(o.by ?? [])];
  if (f.host) {
    const host = await f.host();
    const prId = cr.fm.external?.[host.kind];
    if (host.reviews) {
      if (!prId) throw new Error(`${id} has no pull request on ${host.label}; run kbx cr submit first`);
      const pr = await host.get(prId);
      if (pr.state === "closed") throw new Error(`pull request ${pr.url} was closed`);
      if (!pr.approvals.length && !o.force) throw new Error(`pull request ${pr.url} has no approvals yet`);
      approvedBy = [...new Set([...approvedBy, ...pr.approvals])];
    }
  }
  if (!approvedBy.length && f.user) approvedBy = [f.user];
  if (!approvedBy.length) throw new Error("who approves? pass --by <name>");
  approvedBy.sort();

  const { changes, baseRev, head } = await crChanges(f, cr);
  if (attr(cr, "submitted") !== specFingerprint(changes, head) && !o.force) throw new Error(`the spec changed since ${id} was submitted; run kbx cr submit ${id} again so reviewers see the final version`);
  const byId = new Map(head.map((n) => [n.fm.id, n]));
  const approved: string[] = [];
  for (const nid of cr.fm.edges.changes ?? []) {
    const n = byId.get(nid);
    if (n?.fm.status === "proposed") {
      await save(f, n, { status: "approved" });
      approved.push(nid);
    }
  }
  cr = await save(f, await need(f, id), {
    status: "approved",
    attrs: { state: "todo", approvedBy, approvedAt: today(f), baseRev },
  });
  const { plan, report } = await planCr(f, cr, changes);
  await f.git.commit(`kbx: approve ${id}, plan ${plan.stories.length} stories / ${plan.tasks.length} tasks`, kbPaths(f));
  const host = await reviewHost(f);
  if (host && host.kind !== "git") await f.git.push(await f.git.currentBranch(), f.remote);
  return { approvedBy, approved, plan, report };
}

/** (Re-)plan an approved CR from its pinned diff. Human edits to the work items survive. */
export async function planCr(f: FlowOptions, crOrId: KbNode | string, changes?: NodeChange[]) {
  const cr = typeof crOrId === "string" ? await need(f, crOrId, ["CR"]) : crOrId;
  const ch = changes ?? (await crChanges(f, cr)).changes;
  const { nodes } = await f.store.loadAll();
  const plan = planChanges({ nodes, changes: ch, key: cr.fm.id.replace(/^CR-/, ""), title: cr.fm.title, cr });
  const report = await applyPlan(f.store, plan, { today: today(f) });
  return { plan, report };
}

export interface CrSummary {
  id: string;
  title: string;
  status: string;
  state: string;
  branch?: string;
  pr?: string;
  changes: number;
  work: Partial<Record<WorkItemState, number>>;
}

export async function listCrs(f: FlowOptions): Promise<CrSummary[]> {
  const { nodes } = await load(f);
  const stories = nodes.filter((n) => n.fm.type === "Story");
  return nodes
    .filter((n) => n.fm.type === "CR")
    .map((cr) => {
      const work: Partial<Record<WorkItemState, number>> = {};
      for (const s of stories.filter((s) => s.fm.edges.derived_from?.includes(cr.fm.id))) {
        const st = (attr(s, "state") ?? "backlog") as WorkItemState;
        work[st] = (work[st] ?? 0) + 1;
      }
      return {
        id: cr.fm.id,
        title: cr.fm.title,
        status: cr.fm.status,
        state: attr(cr, "state") ?? "backlog",
        branch: attr(cr, "branch"),
        pr: attr(cr, "pr"),
        changes: (cr.fm.edges.changes ?? []).length,
        work,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export interface AcceptResult {
  verified: string[];
  blocked: { id: string; reason: string; forceable?: boolean }[];
  /** Nodes accepted on the human's review alone (nothing machine-checkable). */
  humanOnly: string[];
  /** What accepting writes back, asks and refuses. */
  writeBack?: WriteBackPlan;
  /** Accepted with --force: the reason given. */
  forced?: string;
  /** Readiness that fell on features next to the change (not blocking). */
  readyWarnings?: string[];
}

/**
 * Readiness (kbx ready, items 1 to 12) of every feature in the KB as approved against the KB now. Item 13 (current
 * with the code) is left out: drift is checked on its own and cannot be forced.
 */
export async function readinessChange(f: FlowOptions, baseRev: string | undefined, now: KbNode[], changed: string[]): Promise<ReadyFall[]> {
  if (!baseRev) return [];
  let before: KbNode[];
  try {
    before = (await loadKbAt(f.git, baseRev, f.kbRel)).nodes;
  } catch {
    return [];
  }
  let ds: FindingDecisions = {};
  try {
    ds = JSON.parse(await readFile(path.join(f.store.root, FINDINGS_DIR, FINDINGS_DECISIONS), "utf8")) as FindingDecisions;
  } catch {
    /* none */
  }
  const of = (nodes: KbNode[]) => {
    const g = new Graph(nodes);
    return readinessAll(g, { findings: findingsOf(g, ds) });
  };
  return readinessFalls(of(before), of(now), changed).filter((x) => !x.item.startsWith("13 "));
}

const fallText = (x: ReadyFall) => `ready item ${x.item} fell from ${x.before} to ${x.after}`;

/**
 * The CR's acceptance criteria as nodes: each `- AC-n: …` line of its "Acceptance criteria" section becomes
 * (or updates) an AcceptanceCriteria node that `verifies` the ids in brackets; a line taken out deprecates its
 * node. Returns warnings (a criterion naming nothing it checks, or an id the KB does not have).
 */
async function writeCriteria(f: FlowOptions, cr: KbNode): Promise<string[]> {
  const warnings: string[] = [];
  const list = parseCriteria(cr.body);
  if (!list.length && !/^##\s+Acceptance criteria/im.test(cr.body)) return warnings;
  const { nodes, byId } = await load(f);
  const keep = new Set<string>();
  const seen = new Set<string>();
  for (const c of list) {
    if (seen.has(c.key)) {
      warnings.push(`${c.key} is written twice in the acceptance criteria: only the first counts`);
      continue;
    }
    seen.add(c.key);
    const id = criterionId(cr.fm.id, c.key);
    keep.add(id);
    const targets = c.targets.filter((t) => byId.has(t)).sort();
    for (const t of c.targets) if (!byId.has(t)) warnings.push(`${c.key}: the KB has no page ${t}`);
    if (!c.targets.length) warnings.push(`${c.key} names nothing it checks: add the ids in brackets at the end, e.g. [RULE-x, API-y]`);
    const attrs: Record<string, unknown> = { cr: cr.fm.id, key: c.key, ...(c.given ? { given: c.given } : {}), ...(c.when ? { when: c.when } : {}), then: c.then };
    const title = `${c.key}: ${c.text}`.slice(0, 160);
    const body = [`# ${title}`, "", c.given ? `- **Given** ${c.given}\n- **When** ${c.when}\n- **Then** ${c.then}` : c.text, "", `From the change request \`${cr.fm.id}\`.`, ""].join("\n");
    const cur = byId.get(id);
    const edges = { ...(cur?.fm.edges ?? {}), verifies: targets };
    if (!targets.length) delete (edges as Record<string, unknown>).verifies;
    if (cur) {
      const next = { ...cur.fm.attrs, ...attrs };
      if (cur.fm.title === title && cur.body === body && JSON.stringify(cur.fm.attrs) === JSON.stringify(next) && JSON.stringify(cur.fm.edges) === JSON.stringify(edges) && cur.fm.status !== "deprecated") continue;
      await f.store.write({ fm: { ...cur.fm, title, attrs: next, edges, status: cur.fm.status === "deprecated" ? "proposed" : cur.fm.status, updated: today(f) }, body, path: cur.path });
    } else
      await f.store.write({
        fm: { id, type: "AcceptanceCriteria", title, status: "proposed", confidence: 1, origin: "human", tags: [], attrs, edges, evidence: { code: [], runtime: [], sources: [] }, updated: today(f) },
        body,
      });
  }
  for (const n of nodes)
    if (n.fm.type === "AcceptanceCriteria" && n.fm.attrs.cr === cr.fm.id && !keep.has(n.fm.id) && n.fm.status !== "deprecated") await save(f, n, { status: "deprecated" });
  return warnings;
}

/** Files of the repository the change touched since its base (paths relative to the repository). */
async function touchedFiles(f: FlowOptions, baseRev: string): Promise<string[]> {
  const out = await f.git.tryRun(["diff", "--name-only", baseRev, "HEAD"]);
  if (!out) return [];
  const root = await f.git.root();
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((p) => path.relative(f.repo, path.join(root, p)).replace(/\\/g, "/"))
    .filter((p) => !p.startsWith(".."));
}

/** The automatic tier of the write-back: tests on the criteria, what was asked and changed on the pages, work items done. */
async function applyWriteBack(f: FlowOptions, cr: KbNode, wb: WriteBackPlan) {
  let { byId } = await load(f);
  for (const [id, tests] of wb.tests) {
    const n = byId.get(id);
    if (!n || !tests.length) continue;
    const code = [...new Set([...n.fm.evidence.code, ...tests])].sort();
    if (code.length !== n.fm.evidence.code.length) await f.store.write({ fm: { ...n.fm, evidence: { ...n.fm.evidence, code }, updated: today(f) }, body: n.body, path: n.path });
  }
  ({ byId } = await load(f));
  const asked = section(cr.body, "Asked") || undefined;
  const entry: ChangeEntry = { cr: cr.fm.id, title: cr.fm.title, at: today(f), ...(wb.commit ? { commit: wb.commit } : {}), ...(asked ? { asked } : {}) };
  for (const id of wb.anchors) {
    const n = byId.get(id);
    if (!n) continue;
    const before = Array.isArray(n.fm.attrs.changedBy) ? (n.fm.attrs.changedBy as ChangeEntry[]).filter((e) => e && e.cr !== cr.fm.id) : [];
    const list = [...before, entry];
    await save(f, n, { attrs: { changedBy: list }, body: withChangesMade(n.body, list) });
  }
  ({ byId } = await load(f));
  for (const id of wb.work) {
    const n = byId.get(id);
    if (n) await save(f, n, { attrs: { state: "done" } });
  }
}

/**
 * Close the loop: after the work is merged and `kbx verify` ran, a human accepts the CR and its
 * approved nodes become `verified`. Implementation nodes (pages, endpoints, data…) and anything with
 * code or runtime evidence must have a passing verification; business nodes (requirements, rules,
 * acceptance criteria) have nothing a machine can check, so the accepting human is their review.
 */
export async function acceptCr(f: FlowOptions, id: string, o: { force?: boolean; reason?: string } = {}): Promise<AcceptResult> {
  let cr = await need(f, id, ["CR"]);
  if (cr.fm.status !== "approved") throw new Error(`${id} is ${cr.fm.status}; only an approved CR can be accepted`);
  if (o.force && !o.reason?.trim()) throw new Error('--force needs --reason "...": why it is accepted all the same (kept on the CR)');
  if (attr(cr, "state") !== "done" && !o.force)
    throw new Error(`${id} work is ${attr(cr, "state")}, not done (kbx sync after merging; for work merged without a pull request: kbx work done <id> --commit <sha>; or --force --reason "...")`);
  const { changes, head, baseRev } = await crChanges(f, cr);
  const wb = await planWriteBack({ cr, changes, head, repo: f.repo, kbRoot: f.store.root, touchedFiles: await touchedFiles(f, baseRev) });
  let { byId } = await load(f);
  const blocked: { id: string; reason: string }[] = [];
  const ready: KbNode[] = [];
  const humanOnly: string[] = [];
  for (const nid of cr.fm.edges.changes ?? []) {
    const n = byId.get(nid);
    if (!n || n.fm.status !== "approved") continue;
    const v = getAutoBlock(n.body, "verification");
    const checkable = TASK_TYPES.has(n.fm.type) || n.fm.evidence.code.length > 0 || n.fm.evidence.runtime.length > 0;
    if (!v && !checkable) {
      humanOnly.push(nid);
      ready.push(n);
    } else if (!v) blocked.push({ id: nid, reason: "not verified yet (run kbx discover && kbx verify)" });
    else if (/\(failed\)|❌/.test(v)) blocked.push({ id: nid, reason: "verification reports failures" });
    else ready.push(n);
  }
  // a change that leaves a feature it touches less ready to build from stops; one next to it only warns
  const falls = await readinessChange(f, baseRev, (await load(f)).nodes, cr.fm.edges.changes ?? []);
  const readyWarnings = falls.filter((x) => !x.own).map((x) => `${x.feature}: ${fallText(x)}`);
  const all = [
    ...blocked.map((b) => ({ ...b, forceable: true })),
    ...wb.blocks.map((b) => ({ id: b.id, reason: b.what, forceable: b.forceable })),
    ...falls.filter((x) => x.own).map((x) => ({ id: x.feature, reason: `${fallText(x)} (kbx ready --feature ${x.feature})`, forceable: true })),
  ];
  if (all.some((b) => !b.forceable) || (all.length && !o.force)) return { verified: [], blocked: all, humanOnly: [], writeBack: wb, ...(readyWarnings.length ? { readyWarnings } : {}) };
  await applyWriteBack(f, cr, wb);
  ({ byId } = await load(f));
  const verified: string[] = [];
  for (const nid of [...ready.map((n) => n.fm.id), ...blocked.map((b) => b.id)]) {
    const n = byId.get(nid);
    if (!n) continue;
    await save(f, n, { status: "verified" });
    verified.push(nid);
  }
  cr = await need(f, id);
  const check = checkTheseMarkdown(wb);
  const body = /kbx:auto:check-these/.test(cr.body) ? setAutoBlock(cr.body, "check-these", check) : appendAutoBlock(cr.body, "check-these", "Check these after the change", check);
  cr = await save(f, cr, {
    status: "verified",
    attrs: { state: "done", acceptedAt: today(f), acceptedBy: f.user, ...(wb.commit ? { commit: wb.commit } : {}), ...(o.force ? { forcedReason: o.reason!.trim(), forcedBy: f.user ?? "unknown", forcedOver: all.map((b) => `${b.id}: ${b.reason}`) } : {}) },
    body,
  });
  await f.git.commit(`kbx: accept ${id} (${verified.length} node${verified.length === 1 ? "" : "s"} verified${o.force ? `; forced: ${o.reason!.trim().slice(0, 80)}` : ""})`, kbPaths(f));
  // a criterion linked to its tests was not taken on review alone
  const tested = new Set([...wb.tests].filter(([, t]) => t.length).map(([k]) => k));
  return { verified: verified.sort(), blocked: [], humanOnly: humanOnly.filter((x) => !tested.has(x)).sort(), writeBack: wb, ...(o.force ? { forced: o.reason!.trim() } : {}), ...(readyWarnings.length ? { readyWarnings } : {}) };
}

// ============================================================================ work items

const BUILDABLE = ["Story", "Task", "Bug"];

function parentStory(n: KbNode, byId: Map<string, KbNode>): KbNode | undefined {
  return n.fm.type === "Task" ? (n.fm.edges.part_of ?? []).map((x) => byId.get(x)).find((p) => p?.fm.type === "Story") : undefined;
}

function ancestors(n: KbNode, byId: Map<string, KbNode>): KbNode[] {
  const out: KbNode[] = [];
  const seen = new Set([n.fm.id]);
  const q = [n];
  while (q.length) {
    const cur = q.shift()!;
    for (const x of [...(cur.fm.edges.part_of ?? []), ...(cur.fm.edges.derived_from ?? [])]) {
      const p = byId.get(x);
      if (!p || seen.has(x) || !WORK_ITEM_TYPES.has(p.fm.type)) continue;
      seen.add(x);
      out.push(p);
      q.push(p);
    }
  }
  return out;
}

/**
 * The context pack for a work item, with "what changed" against the KB before the change:
 * `o.base` when given, else the revision its CR was approved against (`baseRev`).
 * Without either (no CR, not approved yet) the pack has no "what changed" lines.
 */
export async function contextPack(f: FlowOptions, id: string, o: { base?: string } = {}): Promise<ContextPack & { baseRev?: string }> {
  const { nodes, byId } = await load(f);
  const item = byId.get(id);
  if (!item) throw new Error(`no node ${id}`);
  const cr = ancestors(item, byId).find((n) => n.fm.type === "CR");
  const baseRev = o.base ?? (cr && attr(cr, "baseRev"));
  let base: KbNode[] | undefined;
  if (baseRev) {
    try {
      base = (await loadKbAt(f.git, baseRev, f.kbRel)).nodes;
    } catch (e) {
      // an explicit base must exist; a recorded one may have been garbage-collected after a squash merge
      if (o.base) throw e;
    }
  }
  const pin = await readPin(f.store.root);
  const label = pinLabel(pin);
  const drift = label ? await driftOf(pin, nodes, f.repo) : undefined;
  const pack = await buildContextPack({ nodes, id, repo: f.repo, base, ...(label ? { asOf: { label, changed: [...(drift?.changed ?? []), ...(drift?.missing ?? [])], nodes: drift?.nodes ?? [] } } : {}) });
  // a pack goes to a builder (often a cloud agent): checked and logged like any hand-over
  pack.markdown = guardOutgoing(pack.markdown, { to: "builder", task: `work pack ${id}`, nodeIds: pack.spec });
  return { ...pack, baseRev: base ? baseRev : undefined };
}

export interface StartResult {
  branch: string;
  pack: string;
  /** Spec nodes the work must satisfy. */
  spec: string[];
}

/** Start building a work item: a `work/<story>` branch, state in-progress, and a context pack. */
export async function startWork(f: FlowOptions, id: string, o: { branch?: boolean } = {}): Promise<StartResult> {
  const { byId } = await load(f);
  const item = byId.get(id);
  if (!item || !BUILDABLE.includes(item.fm.type)) throw new Error(`${id} is not a Story, Task or Bug`);
  const story = parentStory(item, byId) ?? item;
  const notReady = (item.fm.edges.changes ?? [])
    .map((x) => byId.get(x))
    .filter((n): n is KbNode => !!n && !WORK_ITEM_TYPES.has(n.fm.type) && (n.fm.status === "proposed" || n.fm.status === "needs-review"));
  if (notReady.length) throw new Error(`spec not approved yet: ${notReady.map((n) => `${n.fm.id} (${n.fm.status})`).join(", ")}`);

  let branch = await f.git.currentBranch();
  if (o.branch !== false) {
    branch = `work/${story.fm.id.toLowerCase()}`;
    if (await f.git.branchExists(branch)) {
      if ((await f.git.currentBranch()) !== branch) await f.git.switch(branch);
    } else await f.git.createBranch(branch);
  }
  for (const n of [item, ...ancestors(item, byId)]) {
    const st = attr(n, "state");
    if (n === item ? st !== "in-progress" : st === "backlog" || st === "todo" || !st) await save(f, n, { attrs: { state: "in-progress", ...(n === item && f.user && !attr(n, "assignee") ? { assignee: f.user } : {}) } });
  }

  const pack = await contextPack(f, id);
  const file = path.join(f.workDir, "packs", `${id}.md`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, pack.markdown, "utf8");
  await f.git.commit(`kbx: start ${id}`, kbPaths(f));
  return { branch, pack: file, spec: pack.spec };
}

/** Hand a work item over for review: state in-review, branch pushed, pull request opened or updated. */
export async function submitWork(f: FlowOptions, id: string, o: { draft?: boolean; target?: string } = {}) {
  const { byId } = await load(f);
  const item = byId.get(id);
  if (!item || !BUILDABLE.includes(item.fm.type)) throw new Error(`${id} is not a Story, Task or Bug`);
  const branch = await f.git.currentBranch();
  const target = o.target ?? (await f.git.defaultBranch(f.remote));
  if (branch === target) throw new Error(`you are on ${target}; start the work first (kbx work start ${id})`);
  await save(f, item, { attrs: { state: "in-review" } });
  await f.git.commit(`kbx: ${id} ready for review`, kbPaths(f));
  let pr: PullRequest | undefined;
  const host = await reviewHost(f);
  if (host) {
    if (host.kind !== "git") await f.git.push(branch, f.remote);
    const fresh = await load(f);
    const body = workPrBody(fresh.byId.get(id)!, fresh.byId, f.kbRel);
    const title = `${id}: ${item.fm.title}`;
    const existing = await host.find(branch);
    if (existing && existing.state === "open") {
      await host.update(existing.id, { title, body });
      pr = await host.get(existing.id);
    } else pr = await host.open({ source: branch, target, title, body, draft: o.draft });
    await save(f, fresh.byId.get(id)!, { attrs: { pr: pr.url }, external: { [host.kind]: pr.id } });
    if (await f.git.commit(`kbx: link ${id} to its pull request`, kbPaths(f))) if (host.kind !== "git") await f.git.push(branch, f.remote);
  }
  return { branch, pr };
}

export interface SyncChange {
  id: string;
  from: string;
  to: string;
  why: string;
}

/**
 * Pull work-item state from the host: merged pull requests mark their items done, and done-ness
 * rolls up (tasks → story → epic → CR). Commits the KB when anything changed.
 */
export async function syncWork(f: FlowOptions): Promise<SyncChange[]> {
  const out: SyncChange[] = [];
  const host = f.host ? await f.host() : undefined;
  let { nodes, byId } = await load(f);
  const set = async (n: KbNode, to: WorkItemState, why: string) => {
    const from = attr(n, "state") ?? "backlog";
    if (from === to || from === "cancelled") return;
    const next = await save(f, n, { attrs: { state: to } });
    byId.set(n.fm.id, next);
    out.push({ id: n.fm.id, from, to, why });
  };
  if (host) {
    for (const n of nodes) {
      if (!WORK_ITEM_TYPES.has(n.fm.type) || n.fm.type === "CR") continue;
      const prId = n.fm.external?.[host.kind];
      const st = attr(n, "state");
      if (!prId || st === "done" || st === "cancelled") continue;
      let pr: PullRequest;
      try {
        pr = await host.get(prId);
      } catch (e) {
        f.log?.(`${n.fm.id}: ${e instanceof Error ? e.message : e}`);
        continue;
      }
      if (pr.state === "merged") {
        await set(byId.get(n.fm.id)!, "done", host.kind === "git" ? `${pr.id} merged` : `pull request merged (${pr.url})`);
        // tasks of a merged story are done too
        if (n.fm.type === "Story")
          for (const t of nodes.filter((x) => x.fm.type === "Task" && x.fm.edges.part_of?.includes(n.fm.id)))
            await set(byId.get(t.fm.id)!, "done", `story ${n.fm.id} merged`);
      }
    }
  }
  // plain git, no pull request: a work branch merged into the default branch is done
  const target = await f.git.defaultBranch(f.remote).catch(() => undefined);
  if (target && (await f.git.branchExists(target)))
    for (const n of [...byId.values()]) {
      if ((n.fm.type !== "Story" && n.fm.type !== "Task" && n.fm.type !== "Bug") || (host && n.fm.external?.[host.kind])) continue;
      const st = attr(n, "state");
      if (st === "done" || st === "cancelled" || st === "backlog" || !st) continue;
      const branch = `work/${n.fm.id.toLowerCase()}`;
      if (branch === (await f.git.currentBranch()) || !(await f.git.branchExists(branch))) continue;
      if (await f.git.isAncestor(branch, target)) {
        await set(byId.get(n.fm.id)!, "done", `${branch} merged into ${target}`);
        if (n.fm.type === "Story") for (const t of [...byId.values()].filter((x) => x.fm.type === "Task" && x.fm.edges.part_of?.includes(n.fm.id))) await set(byId.get(t.fm.id)!, "done", `story ${n.fm.id} merged`);
      }
    }
  // roll up: a parent is done when all its children are done (cancelled children do not count)
  nodes = [...byId.values()];
  const children = (p: KbNode, type: string, rel: "part_of" | "derived_from") => nodes.filter((x) => x.fm.type === type && x.fm.edges[rel]?.includes(p.fm.id));
  for (const [type, childType, rel] of [
    ["Story", "Task", "part_of"],
    ["Epic", "Story", "part_of"],
    ["CR", "Epic", "derived_from"],
  ] as const) {
    for (const p of nodes.filter((x) => x.fm.type === type)) {
      const cur = byId.get(p.fm.id)!;
      const kids = children(cur, childType, rel)
        .map((k) => byId.get(k.fm.id)!)
        .filter((k) => attr(k, "state") !== "cancelled");
      if (kids.length && kids.every((k) => attr(k, "state") === "done")) await set(cur, "done", `all ${childType === "Story" ? "stories" : `${childType.toLowerCase()}s`} done`);
    }
    nodes = [...byId.values()];
  }
  if (out.length) await f.git.commit(`kbx: sync work item states (${out.length})`, kbPaths(f));
  return out;
}

/**
 * Work done without a pull request (merged by hand, or built in another repository): the item, and the tasks of
 * a story, are done, with the commit the work is in; then the states roll up as with sync.
 */
export async function workDone(f: FlowOptions, id: string, o: { commit?: string } = {}): Promise<SyncChange[]> {
  const n = await need(f, id, ["Story", "Task", "Bug", "Epic"]);
  let commit: string | undefined;
  if (o.commit) {
    const r = spawnSync("git", ["rev-parse", "--verify", `${o.commit}^{commit}`], { cwd: f.repo, encoding: "utf8", windowsHide: true });
    if (r.status !== 0) throw new Error(`no commit ${o.commit} in ${f.repo}`);
    commit = r.stdout.trim();
  }
  const out: SyncChange[] = [];
  const { byId } = await load(f);
  const mark = async (x: KbNode, why: string) => {
    const from = attr(x, "state") ?? "backlog";
    if (from === "done" || from === "cancelled") return;
    await save(f, x, { attrs: { state: "done", ...(commit ? { commit } : {}) } });
    out.push({ id: x.fm.id, from, to: "done", why });
  };
  await mark(n, commit ? `done in commit ${commit.slice(0, 10)}` : "marked done");
  const kids = n.fm.type === "Story" || n.fm.type === "Epic" ? [...byId.values()].filter((x) => x.fm.edges.part_of?.includes(id) && (x.fm.type === "Task" || x.fm.type === "Story")) : [];
  for (const k of kids) await mark(k, `${id} done`);
  if (out.length) await f.git.commit(`kbx: ${id} done${commit ? ` (commit ${commit.slice(0, 10)})` : ""}`, kbPaths(f));
  return [...out, ...(await syncWork(f))];
}

// ============================================================================ text

function link(n: KbNode | undefined, id: string, fromDir: string) {
  return n ? `[${n.fm.title}](${path.posix.relative(fromDir, n.path)})` : `\`${id}\``;
}

const TYPE_ORDER = ["Capability", "Feature", "UserFlow", "Requirement", "BusinessRule", "NFR", "AcceptanceCriteria", "Role", "Page", "Form", "Component", "Endpoint", "Entity"];
const order = (t: string) => (TYPE_ORDER.indexOf(t) + 1 || 99);

/** The CR page's "Spec changes" section: grouped by type, plain language. */
export function changesMarkdown(changes: NodeChange[], byId: Map<string, KbNode>, fromDir: string): string {
  const lines: string[] = [];
  const groups = new Map<string, NodeChange[]>();
  for (const c of [...changes].sort((a, b) => order(a.type) - order(b.type) || a.id.localeCompare(b.id))) groups.set(c.type, [...(groups.get(c.type) ?? []), c]);
  for (const [type, cs] of groups) {
    lines.push(`**${type}**`, "");
    for (const c of cs) lines.push(`- ${c.kind === "removed" ? `~~${c.title}~~` : link(byId.get(c.id), c.id, fromDir)}: ${describeChange(c).join("; ")}`);
    lines.push("");
  }
  return lines.join("\n").trim();
}

function kbFile(n: KbNode | undefined, id: string, kbRel: string) {
  return n ? `\`${[kbRel, n.path].filter(Boolean).join("/")}\`` : `\`${id}\``;
}

/** Pull request body for a CR: what changes, what it touches, how to review. */
export function crPrBody(cr: KbNode, changes: NodeChange[], head: KbNode[], kbRel: string): string {
  const byId = new Map(head.map((n) => [n.fm.id, n]));
  const summary = (cr.body.match(/## Summary\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? "").replace(/<!--[\s\S]*?-->/g, "").trim();
  const changed = new Set(changes.map((c) => c.id));
  const impact = new Map<string, Set<string>>();
  for (const n of head) {
    if (changed.has(n.fm.id) || WORK_ITEM_TYPES.has(n.fm.type)) continue;
    for (const x of Object.values(n.fm.edges).flat()) if (changed.has(x)) impact.set(n.fm.id, (impact.get(n.fm.id) ?? new Set()).add(x));
  }
  const lines = [`## Change request \`${cr.fm.id}\``, "", summary || "_No summary given._", "", "## What changes in the spec", ""];
  for (const c of [...changes].sort((a, b) => order(a.type) - order(b.type) || a.id.localeCompare(b.id)))
    lines.push(`- **${c.type}** ${c.title} (${kbFile(byId.get(c.id), c.id, kbRel)}): ${describeChange(c).join("; ")}`);
  if (impact.size) {
    lines.push("", "## Also affected (not edited, linked to a change)", "");
    for (const [id, via] of [...impact].sort(([a], [b]) => a.localeCompare(b)).slice(0, 40))
      lines.push(`- **${byId.get(id)!.fm.type}** ${byId.get(id)!.fm.title}: via ${[...via].sort().join(", ")}`);
    if (impact.size > 40) lines.push(`- … ${impact.size - 40} more`);
  }
  lines.push(
    "",
    "## How to review",
    "",
    "- Read the changed pages (Files changed, or `kbx studio` on this branch). Comment where the spec is wrong or unclear.",
    `- **Approve this pull request to approve the spec.** Then \`kbx cr approve ${cr.fm.id}\` marks the changes approved and plans the epic, stories and tasks.`,
    "- Merge after approval: the approved spec is what the code is built against.",
    "",
    "_Generated by kbx._",
  );
  return lines.join("\n");
}

function workPrBody(item: KbNode, byId: Map<string, KbNode>, kbRel: string): string {
  const story = parentStory(item, byId) ?? item;
  const spec = [...new Set([...(story.fm.edges.changes ?? []), ...(item.fm.edges.changes ?? [])])].map((x) => byId.get(x)).filter((n): n is KbNode => !!n && !WORK_ITEM_TYPES.has(n.fm.type));
  const acceptance = getAutoBlock(story.body, "acceptance") ?? "";
  const cr = ancestors(item, byId).find((n) => n.fm.type === "CR");
  const lines = [`## ${item.fm.type} \`${item.fm.id}\`: ${item.fm.title}`, ""];
  if (story !== item) lines.push(`Part of story \`${story.fm.id}\`: ${story.fm.title}`, "");
  if (cr) lines.push(`Change request: \`${cr.fm.id}\` ${cr.fm.title}${attr(cr, "pr") ? ` (${attr(cr, "pr")})` : ""}`, "");
  lines.push("## Spec", "");
  for (const n of spec) lines.push(`- **${n.fm.type}** ${n.fm.title} (${kbFile(n, n.fm.id, kbRel)}), ${n.fm.status}`);
  if (acceptance) lines.push("", "## Acceptance criteria", "", acceptance.replace(/\]\([^)]*\)/g, "]").replace(/\[([^\]]+)\]/g, "$1"));
  lines.push(
    "",
    "## Checklist",
    "",
    "- [ ] Every acceptance criterion has a passing test",
    "- [ ] `kbx discover && kbx verify` report no failures for the spec above",
    "- [ ] New pages / endpoints / data appear in the KB",
    "",
    "_Generated by kbx._",
  );
  return lines.join("\n");
}

