import path from "node:path";
import {
  WORK_ITEM_TYPES,
  getAutoBlock,
  nodePath,
  reconcile,
  slugify,
  type EdgeType,
  type Edges,
  type KbNode,
  type KbStore,
  type NodeDraft,
  type NodeType,
  type ReconcileReport,
} from "@kbx/spec";
import { describeChange, type NodeChange } from "./diff.js";

/** A change to one of these becomes a story: it is something a user or the business can see. */
export const STORY_TYPES: ReadonlySet<NodeType> = new Set([
  "Feature",
  "UserFlow",
  "Requirement",
  "NFR",
  "BusinessRule",
  "SecurityControl",
  "Role",
  "QualityGate",
]);

/** A change to one of these becomes a task: it is something a developer builds. */
export const TASK_TYPES: ReadonlySet<NodeType> = new Set([
  "Page",
  "Component",
  "Form",
  "Endpoint",
  "Entity",
  "Event",
  "Integration",
  "Service",
  "Config",
  "Pipeline",
  "Environment",
]);

/** Edges from an implementation node to the business node it serves. */
const SERVES: ReadonlySet<EdgeType> = new Set(["implements", "satisfies", "guarded_by", "part_of"]);

export interface PlanInput {
  /** The KB as it is now (head), work items included. */
  nodes: KbNode[];
  /** Spec changes to plan (see specChanges()). */
  changes: NodeChange[];
  /** Stable key for this change set; ids are derived from it (e.g. the CR id without prefix). */
  key: string;
  /** Epic title. */
  title: string;
  /** The CR node, when planning a change request. */
  cr?: KbNode;
}

export interface Plan {
  /** Producer id for reconciliation: one ledger per change set, so plans never step on each other. */
  producer: string;
  epic: NodeDraft;
  stories: NodeDraft[];
  tasks: NodeDraft[];
  /** Changes that need no work (glossary, people, documentation). */
  docOnly: NodeChange[];
  warnings: string[];
}

interface StoryAcc {
  key: string;
  anchor: KbNode | undefined;
  anchorChange: NodeChange | undefined;
  title: string;
  /** Changed nodes covered by this story. */
  changes: NodeChange[];
}

export function plannerProducer(key: string) {
  return `planner.${slugify(key)}`;
}

/**
 * Turn spec changes into an epic, stories and tasks. Deterministic (spec §5.4): the same changes
 * always give the same ids and content, so re-planning is a no-op and human edits survive.
 *
 *   business change (Feature, Requirement, Rule…)  → one Story, with acceptance criteria from the KB
 *   implementation change (Page, Endpoint, Entity…) → one Task under the story it serves
 *   implementations of a changed business node      → "adapt" Tasks (found through the graph)
 *   every story                                     → a test Task covering its acceptance criteria
 */
export function planChanges(input: PlanInput): Plan {
  const key = slugify(input.key);
  const byId = new Map(input.nodes.map((n) => [n.fm.id, n]));
  const incoming = reverseEdges(input.nodes);
  const changes = input.changes.filter((c) => !WORK_ITEM_TYPES.has(c.type));
  const changed = new Map(changes.map((c) => [c.id, c]));
  const warnings: string[] = [];
  const docOnly: NodeChange[] = [];
  const stories = new Map<string, StoryAcc>();

  // 1. one story per changed business node
  for (const c of changes) {
    if (!STORY_TYPES.has(c.type)) continue;
    stories.set(c.id, { key: `${key}-${slugify(c.id)}`, anchor: byId.get(c.id), anchorChange: c, title: storyTitle(c), changes: [c] });
  }

  // 2. attach each changed implementation node / acceptance criterion to a story
  const orphans = new Map<string, NodeChange[]>(); // module id -> changes
  for (const c of changes) {
    if (STORY_TYPES.has(c.type)) continue;
    if (!TASK_TYPES.has(c.type) && c.type !== "AcceptanceCriteria" && c.type !== "TestCase") {
      docOnly.push(c);
      continue;
    }
    const owner = findStory(c.id, byId, incoming, stories);
    if (owner) stories.get(owner)!.changes.push(c);
    else if (c.type === "AcceptanceCriteria" || c.type === "TestCase") docOnly.push(c);
    else {
      const mod = byId.get(c.id)?.fm.edges.part_of?.find((x) => x.startsWith("MOD-")) ?? "";
      orphans.set(mod, [...(orphans.get(mod) ?? []), c]);
    }
  }
  for (const [mod, cs] of [...orphans].sort(([a], [b]) => a.localeCompare(b))) {
    const m = byId.get(mod);
    const id = mod || "technical";
    stories.set(`~${id}`, {
      key: `${key}-${slugify(id)}`,
      anchor: undefined,
      anchorChange: undefined,
      title: m ? `Technical changes: ${m.fm.title}` : "Technical changes",
      changes: cs,
    });
  }

  const epicId = `EPIC-${key}`;
  const storyDrafts: NodeDraft[] = [];
  const taskDrafts: NodeDraft[] = [];
  const allChanged = new Set<string>();

  for (const s of [...stories.values()].sort((a, b) => a.key.localeCompare(b.key))) {
    const storyId = `STORY-${s.key}`;
    const fromDir = path.posix.dirname(nodePath("Story", storyId));
    const link = (id: string) => mdLink(byId.get(id), id, fromDir);
    const tasks: NodeDraft[] = [];
    const removing = s.anchorChange?.kind === "removed" || s.anchorChange?.status.after === "deprecated";

    const covered = new Set(s.changes.map((c) => c.id));
    s.changes.forEach((c) => allChanged.add(c.id));

    // tasks for changed implementation nodes
    for (const c of s.changes.filter((x) => TASK_TYPES.has(x.type))) {
      tasks.push(taskDraft(s, storyId, c.id, `${verb(c)} ${c.type} “${c.title}”`, [c.id], taskBody(c, byId.get(c.id), byId), "change"));
    }
    // existing implementations of the business node that the spec change did not touch
    if (s.anchor) {
      for (const impl of implementersOf(s.anchor.fm.id, byId, incoming)) {
        if (covered.has(impl.fm.id)) continue;
        covered.add(impl.fm.id);
        const what = removing ? "Remove or adapt" : "Adapt";
        tasks.push(
          taskDraft(s, storyId, impl.fm.id, `${what} ${impl.fm.type} “${impl.fm.title}”`, [impl.fm.id], implBody(impl, s, removing), "adapt"),
        );
      }
      if (!tasks.length && !removing) {
        tasks.push(
          taskDraft(
            s,
            storyId,
            "implement",
            `Implement “${s.anchor.fm.title}”`,
            [s.anchor.fm.id],
            `Nothing in the KB implements ${link(s.anchor.fm.id)} yet. Decide where it lives (pages, endpoints, data) and add those nodes to the KB as you build them.`,
            "implement",
          ),
        );
      }
    }
    // tests
    const acs = acceptanceFor(s, byId, incoming);
    const tests = testsFor(s, byId, incoming);
    tasks.push(
      taskDraft(
        s,
        storyId,
        "tests",
        `Test “${s.anchor?.fm.title ?? s.title}”`,
        [...acs.map((a) => a.fm.id), ...tests.map((t) => t.fm.id)],
        testBody(acs, tests, link),
        "test",
      ),
    );
    if (!acs.length && s.anchor && !removing) warnings.push(`${storyId}: no acceptance criteria in the KB for ${s.anchor.fm.id}`);

    const storyEdges: Edges = {
      part_of: [epicId],
      derived_from: [...(input.cr ? [input.cr.fm.id] : []), ...(s.anchor ? [s.anchor.fm.id] : [])],
      changes: [...s.changes.map((c) => c.id).filter((id) => byId.has(id))],
    };
    if (s.anchor?.fm.type === "Requirement") storyEdges.satisfies = [s.anchor.fm.id];
    for (const [i, t] of tasks.entries()) {
      // tests come after the build tasks
      if (t.attrs?.kind === "test") t.edges = { ...t.edges, depends_on: tasks.slice(0, i).map((x) => x.id) };
    }
    storyDrafts.push({
      id: storyId,
      type: "Story",
      title: s.title,
      attrs: { kind: removing ? "removal" : s.anchor ? "change" : "technical" },
      edges: storyEdges,
      tags: ["planned"],
      blocks: {
        summary: { heading: "Summary", content: storySummary(s, byId, link) },
        acceptance: { heading: "Acceptance criteria", content: acceptanceBlock(s, acs, link) },
        "spec-changes": { heading: "Spec changes", content: changesTable(s.changes, link) },
      },
    });
    taskDrafts.push(...tasks);
  }

  const epicDir = path.posix.dirname(nodePath("Epic", epicId));
  const elink = (id: string) => mdLink(byId.get(id), id, epicDir);
  const epic: NodeDraft = {
    id: epicId,
    type: "Epic",
    title: input.title,
    edges: {
      derived_from: input.cr ? [input.cr.fm.id] : [],
      changes: [...new Set([...allChanged, ...docOnly.map((c) => c.id)])].filter((id) => byId.has(id)),
      part_of: capabilitiesOf([...allChanged], byId),
    },
    tags: ["planned"],
    blocks: {
      summary: {
        heading: "Summary",
        content: [
          input.cr ? `Delivers ${elink(input.cr.fm.id)}.` : `Delivers the spec changes on \`${input.key}\`.`,
          `${storyDrafts.length} stor${storyDrafts.length === 1 ? "y" : "ies"}, ${taskDrafts.length} task${taskDrafts.length === 1 ? "" : "s"}, from ${changes.length} spec change${changes.length === 1 ? "" : "s"}.`,
        ].join(" "),
      },
      ...(docOnly.length
        ? { "doc-changes": { heading: "Documentation-only changes", content: docOnly.map((c) => `- ${elink(c.id)}: ${describeChange(c).join("; ")}`).join("\n") } }
        : {}),
    },
  };
  return { producer: plannerProducer(input.key), epic, stories: storyDrafts, tasks: taskDrafts, docOnly, warnings };
}

/**
 * Write a plan into the KB through reconciliation. New work items start in `attrs.state: backlog`;
 * the state is written outside the producer's ledger, so moving cards on the board is never undone by re-planning.
 */
export async function applyPlan(store: KbStore, plan: Plan, opts: { today?: string } = {}): Promise<ReconcileReport> {
  const report = await reconcile(store, plan.producer, [plan.epic, ...plan.stories, ...plan.tasks], opts);
  const created = new Set(report.created);
  if (created.size) {
    const { nodes } = await store.loadAll();
    for (const n of nodes) {
      if (!created.has(n.fm.id) || n.fm.attrs.state) continue;
      await store.write({ ...n, fm: { ...n.fm, attrs: { ...n.fm.attrs, state: "backlog" } } });
    }
  }
  return report;
}

// ---------------------------------------------------------------------------- graph helpers

type Incoming = Map<string, { rel: EdgeType; src: string }[]>;

function reverseEdges(nodes: KbNode[]): Incoming {
  const m: Incoming = new Map();
  for (const n of nodes)
    for (const [rel, ids] of Object.entries(n.fm.edges) as [EdgeType, string[]][])
      for (const id of ids) m.set(id, [...(m.get(id) ?? []), { rel, src: n.fm.id }]);
  for (const v of m.values()) v.sort((a, b) => a.src.localeCompare(b.src) || a.rel.localeCompare(b.rel));
  return m;
}

/** The story a changed node belongs to: a story anchor it serves (1 hop), or one reachable through a Feature (2 hops). */
function findStory(id: string, byId: Map<string, KbNode>, incoming: Incoming, stories: Map<string, StoryAcc>): string | undefined {
  const n = byId.get(id);
  const out = n ? (Object.entries(n.fm.edges) as [EdgeType, string[]][]).flatMap(([rel, ids]) => ids.map((x) => ({ rel, id: x }))) : [];
  const ins = (incoming.get(id) ?? []).map((e) => ({ rel: e.rel, id: e.src }));
  const near = [...out, ...ins].map((e) => e.id).sort();
  const hit = near.find((x) => stories.has(x));
  if (hit) return hit;
  for (const x of near) {
    const mid = byId.get(x);
    if (!mid || !STORY_TYPES.has(mid.fm.type)) continue;
    const via = [...Object.values(mid.fm.edges).flat(), ...(incoming.get(x) ?? []).map((e) => e.src)].sort();
    const h = via.find((y) => stories.has(y));
    if (h) return h;
  }
  return undefined;
}

/** Implementation nodes that serve a business node, directly or through a Feature that serves it. */
function implementersOf(anchorId: string, byId: Map<string, KbNode>, incoming: Incoming): KbNode[] {
  const out = new Map<string, KbNode>();
  const visit = (id: string, depth: number) => {
    for (const e of incoming.get(id) ?? []) {
      if (!SERVES.has(e.rel)) continue;
      const n = byId.get(e.src);
      if (!n) continue;
      if (TASK_TYPES.has(n.fm.type)) out.set(n.fm.id, n);
      else if (depth < 1 && (n.fm.type === "Feature" || n.fm.type === "UserFlow")) visit(n.fm.id, depth + 1);
    }
  };
  visit(anchorId, 0);
  return [...out.values()].sort((a, b) => a.fm.id.localeCompare(b.fm.id));
}

function acceptanceFor(s: StoryAcc, byId: Map<string, KbNode>, incoming: Incoming): KbNode[] {
  const ids = new Set<string>(s.changes.filter((c) => c.type === "AcceptanceCriteria").map((c) => c.id));
  if (s.anchor) {
    for (const e of incoming.get(s.anchor.fm.id) ?? []) if (byId.get(e.src)?.fm.type === "AcceptanceCriteria") ids.add(e.src);
    for (const id of Object.values(s.anchor.fm.edges).flat()) if (byId.get(id)?.fm.type === "AcceptanceCriteria") ids.add(id);
  }
  return [...ids].map((id) => byId.get(id)).filter((n): n is KbNode => !!n).sort((a, b) => a.fm.id.localeCompare(b.fm.id));
}

function testsFor(s: StoryAcc, byId: Map<string, KbNode>, incoming: Incoming): KbNode[] {
  const targets = [s.anchor?.fm.id, ...s.changes.map((c) => c.id)].filter((x): x is string => !!x);
  const ids = new Set<string>();
  for (const t of targets) for (const e of incoming.get(t) ?? []) if (e.rel === "verifies" && byId.get(e.src)?.fm.type === "TestCase") ids.add(e.src);
  for (const c of s.changes) if (c.type === "TestCase") ids.add(c.id);
  return [...ids].map((id) => byId.get(id)).filter((n): n is KbNode => !!n).sort((a, b) => a.fm.id.localeCompare(b.fm.id));
}

function capabilitiesOf(ids: string[], byId: Map<string, KbNode>): string[] {
  const caps = new Set<string>();
  for (const id of ids) {
    const n = byId.get(id);
    if (!n) continue;
    for (const rel of ["realizes", "part_of"] as const)
      for (const x of n.fm.edges[rel] ?? []) if (byId.get(x)?.fm.type === "Capability") caps.add(x);
  }
  return [...caps].sort();
}

// ---------------------------------------------------------------------------- text

function verb(c: NodeChange) {
  if (c.kind === "added") return "Add";
  if (c.kind === "removed" || c.status.after === "deprecated") return "Remove";
  return "Update";
}

function storyTitle(c: NodeChange) {
  return `${verb(c)} ${c.type === "Requirement" || c.type === "NFR" || c.type === "BusinessRule" ? "" : `${c.type.toLowerCase()} `}“${c.title}”`.replace("  ", " ");
}

function mdLink(n: KbNode | undefined, id: string, fromDir: string) {
  return n ? `[${n.fm.title.replace(/([[\]])/g, "\\$1")}](${path.posix.relative(fromDir, n.path)})` : `\`${id}\``;
}

function firstParagraph(n: KbNode | undefined): string {
  if (!n) return "";
  const s = getAutoBlock(n.body, "summary");
  const text = s && !s.startsWith("_Not summarised") ? s : n.body.replace(/^# .*$/m, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^## .*$/gm, "").trim();
  return (text.split(/\n\s*\n/)[0] ?? "").trim();
}

function storySummary(s: StoryAcc, byId: Map<string, KbNode>, link: (id: string) => string): string {
  if (!s.anchor) {
    return `Implementation changes that no business node in this change set covers: ${s.changes.map((c) => link(c.id)).join(", ")}.`;
  }
  const lines = [`${verb(s.anchorChange!)} ${s.anchor.fm.type} ${link(s.anchor.fm.id)}, as the approved spec describes it.`];
  const para = firstParagraph(s.anchor);
  if (para) lines.push("", ...para.split("\n").map((l) => `> ${l}`));
  const roles = (s.anchor.fm.edges.guarded_by ?? []).filter((x) => byId.get(x)?.fm.type === "Role");
  if (roles.length) lines.push("", `Who: ${roles.map(link).join(", ")}.`);
  return lines.join("\n");
}

function acceptanceBlock(s: StoryAcc, acs: KbNode[], link: (id: string) => string): string {
  const lines: string[] = [];
  for (const ac of acs) {
    const a = ac.fm.attrs as Record<string, unknown>;
    if (a.given || a.when || a.then) lines.push(`- ${link(ac.fm.id)}: **Given** ${a.given ?? "…"} **when** ${a.when ?? "…"} **then** ${a.then ?? "…"}`);
    else lines.push(`- ${link(ac.fm.id)}`);
  }
  if (s.anchor?.fm.type === "Requirement" || s.anchor?.fm.type === "NFR" || s.anchor?.fm.type === "BusinessRule")
    lines.push(`- ${link(s.anchor.fm.id)} holds${s.anchor.fm.attrs.priority ? ` (priority: ${s.anchor.fm.attrs.priority})` : ""}.`);
  if (!acs.length && s.anchor) lines.push("", "Warning: no acceptance criteria in the KB for this change. Add AcceptanceCriteria nodes before building.");
  lines.push(`- \`kbx verify\` passes for every node this story changes.`);
  return lines.join("\n");
}

function changesTable(changes: NodeChange[], link: (id: string) => string): string {
  const rows = changes.map((c) => `| ${link(c.id)} | ${c.type} | ${describeChange(c).join("<br>").replace(/\|/g, "\\|")} |`);
  return ["| Node | Type | Change |", "|---|---|---|", ...rows].join("\n");
}

function taskDraft(
  s: StoryAcc,
  storyId: string,
  suffix: string,
  title: string,
  changes: string[],
  body: string,
  kind: "change" | "adapt" | "implement" | "test",
): NodeDraft {
  return {
    id: `TASK-${s.key}-${slugify(suffix)}`.slice(0, 120).replace(/-+$/, ""),
    type: "Task",
    title,
    attrs: { kind },
    edges: { part_of: [storyId], changes },
    tags: ["planned"],
    blocks: { summary: { heading: "Summary", content: body } },
  };
}

function codeRefs(n: KbNode | undefined): string {
  const refs = n?.fm.evidence.code ?? [];
  return refs.length ? `\n\nCode: ${refs.map((r) => `\`${r}\``).join(", ")}` : "";
}

function taskBody(c: NodeChange, n: KbNode | undefined, byId: Map<string, KbNode>): string {
  const what = describeChange(c);
  const fromDir = path.posix.dirname(nodePath("Task", "TASK-x"));
  return `${verb(c)} ${mdLink(n, c.id, fromDir)} to match the spec: ${what.join("; ")}.${codeRefs(n ?? byId.get(c.id))}`;
}

function implBody(impl: KbNode, s: StoryAcc, removing: boolean): string {
  const fromDir = path.posix.dirname(nodePath("Task", "TASK-x"));
  const anchor = mdLink(s.anchor, s.anchor?.fm.id ?? "", fromDir);
  return removing
    ? `${mdLink(impl, impl.fm.id, fromDir)} serves ${anchor}, which is being removed. Remove it, or adapt it if something else still needs it.${codeRefs(impl)}`
    : `${mdLink(impl, impl.fm.id, fromDir)} serves ${anchor}, which changed. Check it against the new spec and adapt it.${codeRefs(impl)}`;
}

function testBody(acs: KbNode[], tests: KbNode[], _link: (id: string) => string): string {
  const fromDir = path.posix.dirname(nodePath("Task", "TASK-x"));
  const l = (n: KbNode) => mdLink(n, n.fm.id, fromDir);
  const lines: string[] = [];
  lines.push(acs.length ? `Cover every acceptance criterion: ${acs.map(l).join(", ")}.` : "Write tests for the new behaviour (no acceptance criteria in the KB yet).");
  if (tests.length) lines.push(`Update the existing tests: ${tests.map(l).join(", ")}.`);
  lines.push("Add a TestCase node with a `verifies` edge for each new test.");
  return lines.join("\n\n");
}
