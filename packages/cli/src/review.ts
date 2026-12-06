import { WORK_ITEM_TYPES, type KbNode, type KbStore, type NodeStatus } from "@kbx/spec";

/**
 * The review queue in the terminal: the same queues and actions as the studio's Review view.
 * Work items and change requests are not reviewed here (they have `kbx cr` / `kbx work`), and
 * pages that belong to an open change request are approved with that request.
 */

export interface ReviewQueueDef {
  status: NodeStatus;
  title: string;
  help: string;
  /** Actions that apply to this queue, e.g. "approve", "reject". */
  actions: ReviewAction[];
}

export const REVIEW_QUEUES: ReviewQueueDef[] = [
  { status: "proposed", title: "Proposed", help: "new or changed behaviour waiting for approval", actions: ["approve", "reject"] },
  { status: "changed", title: "Changed in code", help: "verified pages whose code moved: check the generated sections still describe it", actions: ["verify", "flag"] },
  { status: "needs-review", title: "Needs review", help: "flagged by checks, critique or a colleague", actions: ["verify"] },
  { status: "stale", title: "Not found any more", help: "discovery no longer finds these in the code", actions: ["deprecate", "verify"] },
  { status: "draft", title: "Unconfirmed drafts", help: "written by discovery, never confirmed by a person", actions: ["verify", "flag"] },
];

export type ReviewAction = "approve" | "reject" | "verify" | "flag" | "deprecate";

export const REVIEW_ACTIONS: Record<ReviewAction, { to: NodeStatus; from: NodeStatus[]; help: string }> = {
  approve: { to: "approved", from: ["proposed"], help: "accept proposed pages" },
  reject: { to: "deprecated", from: ["proposed"], help: "turn proposed pages down (kept as deprecated, not proposed again)" },
  verify: { to: "verified", from: ["changed", "needs-review", "stale", "draft"], help: "confirm pages are correct" },
  flag: { to: "needs-review", from: ["changed", "draft", "verified"], help: "mark pages as needing work" },
  deprecate: { to: "deprecated", from: ["stale"], help: "retire pages discovery no longer finds" },
};

export interface ReviewQueue extends ReviewQueueDef {
  nodes: KbNode[];
}

const reviewable = (n: KbNode) => !WORK_ITEM_TYPES.has(n.fm.type);

export function reviewQueues(nodes: KbNode[], o: { drafts?: boolean } = {}): ReviewQueue[] {
  return REVIEW_QUEUES.filter((q) => o.drafts || q.status !== "draft").map((q) => ({
    ...q,
    nodes: nodes.filter((n) => reviewable(n) && n.fm.status === q.status).sort((a, b) => a.fm.type.localeCompare(b.fm.type) || a.fm.id.localeCompare(b.fm.id)),
  }));
}

/** Node id → the not-yet-approved change request it belongs to. */
export function openCrScope(nodes: KbNode[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const cr of nodes) if (cr.fm.type === "CR" && cr.fm.status === "proposed") for (const id of cr.fm.edges.changes ?? []) out.set(id, cr.fm.id);
  return out;
}

/** One line for the end of a command, or undefined when nothing waits (drafts are not counted). */
export function reviewHint(nodes: KbNode[]): string | undefined {
  const parts = reviewQueues(nodes)
    .filter((q) => q.nodes.length)
    .map((q) => `${q.nodes.length} ${q.title.toLowerCase()}`);
  return parts.length ? `Review queue: ${parts.join(" · ")} → kbx review (or kbx studio)` : undefined;
}

export interface ReviewResult {
  done: { id: string; from: NodeStatus; to: NodeStatus }[];
  skipped: { id: string; reason: string }[];
}

/**
 * Apply a review action. `patterns` are node ids or globs (`FEAT-*`); a glob only picks nodes the
 * action applies to, while an explicit id that does not fit is reported as skipped.
 */
export async function applyReview(store: KbStore, action: ReviewAction, patterns: string[], o: { today?: string; type?: string } = {}): Promise<ReviewResult> {
  const a = REVIEW_ACTIONS[action];
  if (!a) throw new Error(`unknown review action "${action}" (${Object.keys(REVIEW_ACTIONS).join(", ")})`);
  const { nodes } = await store.loadAll();
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const inCr = openCrScope(nodes);
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const r: ReviewResult = { done: [], skipped: [] };
  const picked = new Map<string, boolean>(); // id -> named explicitly

  for (const p of patterns) {
    if (!p.includes("*")) {
      picked.set(p, true);
      continue;
    }
    const re = new RegExp(`^${p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i");
    for (const n of nodes) if (re.test(n.fm.id) && !picked.has(n.fm.id)) picked.set(n.fm.id, false);
  }

  for (const [id, explicit] of picked) {
    const n = byId.get(id);
    // globs report only what they would have changed but could not
    const skip = (reason: string, eligible = false) => (explicit || eligible) && r.skipped.push({ id, reason });
    if (!n) {
      skip("no such node");
      continue;
    }
    if (o.type && n.fm.type !== o.type) continue;
    if (!reviewable(n)) {
      skip(`${n.fm.type} is a work item: use kbx ${n.fm.type === "CR" ? "cr" : "work"}`);
      continue;
    }
    if (!a.from.includes(n.fm.status)) {
      skip(`is ${n.fm.status}; "${action}" applies to ${a.from.join(" / ")} pages`);
      continue;
    }
    const cr = inCr.get(id);
    if (cr && (action === "approve" || action === "reject")) {
      skip(`part of ${cr}: decide it with the change request (kbx cr approve ${cr})`, true);
      continue;
    }
    await store.write({ ...n, fm: { ...n.fm, status: a.to, updated: today } });
    r.done.push({ id, from: n.fm.status, to: a.to });
  }
  return r;
}
