import { z } from "zod";

/** KB Format Specification version implemented by this package. See docs/spec/kb-format.md */
export const SPEC_VERSION = "0.1.7";

export type DocSet = "business" | "functional" | "ux-api" | "architecture" | "quality" | "ops" | "delivery" | "provenance";

interface TypeDef {
  prefix: string;
  folder: string;
  set: DocSet;
  /**
   * A part of another page (spec §1.3): kept in the graph, stored under kb/_parts/, shown inside the page it
   * belongs to (its part_of target) instead of as a page of its own.
   */
  part?: true;
}

/** Spec §3.1. Order matters: it is the display order everywhere. */
export const NODE_TYPES = {
  // Business
  Product: { prefix: "PRD", folder: "business/products", set: "business" },
  Stakeholder: { prefix: "STK", folder: "business/stakeholders", set: "business" },
  Capability: { prefix: "CAP", folder: "business/capabilities", set: "business" },
  Area: { prefix: "AREA", folder: "business/areas", set: "business" },
  Module: { prefix: "MOD", folder: "business/modules", set: "business" },
  Term: { prefix: "TERM", folder: "business/glossary", set: "business" },
  Requirement: { prefix: "REQ", folder: "requirements", set: "business" },
  Objective: { prefix: "OBJ", folder: "business/objectives", set: "business" },
  Kpi: { prefix: "KPI", folder: "business/kpis", set: "business" },
  Risk: { prefix: "RISK", folder: "business/risks", set: "business" },
  // Functional
  Feature: { prefix: "FEAT", folder: "functional/features", set: "functional" },
  UserFlow: { prefix: "FLOW", folder: "functional/flows", set: "functional" },
  BusinessRule: { prefix: "RULE", folder: "functional/rules", set: "functional" },
  Role: { prefix: "ROLE", folder: "functional/roles", set: "functional" },
  Persona: { prefix: "PER", folder: "functional/personas", set: "functional" },
  AcceptanceCriteria: { prefix: "AC", folder: "functional/acceptance", set: "functional" },
  // UX & API
  Page: { prefix: "PAGE", folder: "ux/pages", set: "ux-api" },
  Component: { prefix: "CMP", folder: "ux/components", set: "ux-api" },
  Form: { prefix: "FORM", folder: "_parts/forms", set: "ux-api", part: true },
  Interaction: { prefix: "ACT", folder: "_parts/interactions", set: "ux-api", part: true },
  Endpoint: { prefix: "API", folder: "api", set: "ux-api" },
  Entity: { prefix: "ENT", folder: "data/entities", set: "ux-api" },
  Event: { prefix: "EVT", folder: "data/events", set: "ux-api" },
  Integration: { prefix: "INT", folder: "integrations", set: "ux-api" },
  // Architecture
  Service: { prefix: "SVC", folder: "architecture/services", set: "architecture" },
  ADR: { prefix: "ADR", folder: "architecture/adr", set: "architecture" },
  Diagram: { prefix: "DGM", folder: "architecture/diagrams", set: "architecture" },
  // Quality
  TestCase: { prefix: "TC", folder: "quality/tests", set: "quality" },
  QualityGate: { prefix: "QG", folder: "quality/gates", set: "quality" },
  NFR: { prefix: "NFR", folder: "quality/nfr", set: "quality" },
  SecurityControl: { prefix: "SEC", folder: "quality/security", set: "quality" },
  // Ops
  Environment: { prefix: "ENV", folder: "ops/environments", set: "ops" },
  Pipeline: { prefix: "PIPE", folder: "ops/pipelines", set: "ops" },
  Config: { prefix: "CFG", folder: "ops/config", set: "ops" },
  // Delivery
  Epic: { prefix: "EPIC", folder: "delivery/epics", set: "delivery" },
  Story: { prefix: "STORY", folder: "delivery/stories", set: "delivery" },
  Task: { prefix: "TASK", folder: "delivery/tasks", set: "delivery" },
  Bug: { prefix: "BUG", folder: "delivery/bugs", set: "delivery" },
  CR: { prefix: "CR", folder: "delivery/crs", set: "delivery" },
  Release: { prefix: "REL", folder: "delivery/releases", set: "delivery" },
  Sprint: { prefix: "SPR", folder: "delivery/sprints", set: "delivery" },
  // Provenance
  Source: { prefix: "SRC", folder: "sources", set: "provenance" },
} as const satisfies Record<string, TypeDef>;

export type NodeType = keyof typeof NODE_TYPES;
export const NODE_TYPE_NAMES = Object.keys(NODE_TYPES) as NodeType[];
export const NodeTypeSchema = z.enum(NODE_TYPE_NAMES as [NodeType, ...NodeType[]]);

/** Delivery types carry a work-item state (spec §4.2). */
export const WORK_ITEM_TYPES: ReadonlySet<NodeType> = new Set(["Epic", "Story", "Task", "Bug", "CR"]);
export const WORK_ITEM_STATES = ["backlog", "todo", "in-progress", "in-review", "done", "blocked", "cancelled"] as const;
export type WorkItemState = (typeof WORK_ITEM_STATES)[number];

/** Spec §3.2. Stored once, on the source node. */
export const EDGE_TYPES = [
  "part_of",
  "realizes",
  "satisfies",
  "implements",
  "renders",
  "navigates_to",
  "calls",
  "reads",
  "writes",
  "emits",
  "consumes",
  "guarded_by",
  "verifies",
  "deployed_to",
  "decided_by",
  "owned_by",
  "derived_from",
  "changes",
  "scheduled_in",
  "blocks",
  "traces_to",
  "sourced_from",
  "depends_on",
  "performs",
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];
export const EdgeTypeSchema = z.enum(EDGE_TYPES);

/** Human labels for both directions, used by renderers. */
export const EDGE_LABELS: Record<EdgeType, { out: string; in: string }> = {
  part_of: { out: "Part of", in: "Contains" },
  realizes: { out: "Realizes", in: "Realized by" },
  satisfies: { out: "Satisfies", in: "Satisfied by" },
  implements: { out: "Implements", in: "Implemented by" },
  renders: { out: "Renders", in: "Rendered by" },
  navigates_to: { out: "Navigates to", in: "Reached from" },
  calls: { out: "Calls", in: "Called by" },
  reads: { out: "Reads", in: "Read by" },
  writes: { out: "Writes", in: "Written by" },
  emits: { out: "Emits", in: "Emitted by" },
  consumes: { out: "Consumes", in: "Consumed by" },
  guarded_by: { out: "Guarded by", in: "Guards" },
  verifies: { out: "Verifies", in: "Verified by" },
  deployed_to: { out: "Deployed to", in: "Hosts" },
  decided_by: { out: "Decided by", in: "Decides" },
  owned_by: { out: "Owned by", in: "Owns" },
  derived_from: { out: "Derived from", in: "Led to" },
  changes: { out: "Changes", in: "Changed by" },
  scheduled_in: { out: "Scheduled in", in: "Includes" },
  blocks: { out: "Blocks", in: "Blocked by" },
  traces_to: { out: "Traces to", in: "Traced from" },
  sourced_from: { out: "Sourced from", in: "Source of" },
  depends_on: { out: "Depends on", in: "Required by" },
  performs: { out: "Performs", in: "Performed in" },
};

/** Spec §4.1 truth status. */
export const NODE_STATUS = ["proposed", "approved", "draft", "needs-review", "verified", "changed", "stale", "deprecated"] as const;
export type NodeStatus = (typeof NODE_STATUS)[number];
/** Statuses owned by the spec-first flow; reconciliation never changes them. */
export const FLOW_STATUSES: ReadonlySet<NodeStatus> = new Set(["proposed", "approved", "deprecated"]);

export const EvidenceSchema = z.object({
  code: z.array(z.string()).default([]),
  runtime: z.array(z.string()).default([]),
  sources: z.array(z.string()).default([]),
});
export type Evidence = z.infer<typeof EvidenceSchema>;
export type EvidenceKind = keyof Evidence;
export const EVIDENCE_KINDS: EvidenceKind[] = ["code", "runtime", "sources"];

export const ID_RE = /^[A-Z]+-[a-z0-9][a-z0-9-]*$/;

export const FrontmatterSchema = z
  .object({
    id: z.string().regex(ID_RE, "id must look like PREFIX-kebab-case"),
    type: NodeTypeSchema,
    title: z.string().min(1),
    status: z.enum(NODE_STATUS).default("draft"),
    confidence: z.number().min(0).max(1).default(0.5),
    /** "human" or the producer id that created the node (e.g. "discovery.static"). */
    origin: z.string().default("human"),
    owner: z.string().optional(),
    tags: z.array(z.string()).default([]),
    attrs: z.record(z.string(), z.unknown()).default({}),
    edges: z.partialRecord(EdgeTypeSchema, z.array(z.string())).default({}),
    evidence: EvidenceSchema.default({ code: [], runtime: [], sources: [] }),
    external: z.record(z.string(), z.string()).optional(),
    updated: z.string().optional(),
  })
  .loose(); // spec §2.1: unknown fields must be preserved

export type Frontmatter = z.infer<typeof FrontmatterSchema>;
export type Edges = Partial<Record<EdgeType, string[]>>;

export interface KbNode {
  fm: Frontmatter;
  body: string;
  /** Path relative to the KB root, forward slashes. */
  path: string;
}

export function slugify(s: string): string {
  return (
    s
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .replace(/[:{}]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "root"
  );
}

export function makeId(type: NodeType, name: string): string {
  return `${NODE_TYPES[type].prefix}-${slugify(name)}`;
}

/**
 * An id of this type not in `taken`: the name's id, then `-2`, `-3`, … The number survives the
 * 80-character cut on long names (appended after it), so two long names that share their first 80
 * characters still get distinct ids instead of the same one again and again.
 */
export function uniqueId(type: NodeType, name: string, taken: { has(id: string): boolean }): string {
  const base = makeId(type, name);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const suffix = `-${i}`;
    let id = makeId(type, `${name}${suffix}`);
    if (!id.endsWith(suffix)) id = `${base.slice(0, base.length - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

/** Stored inside kb/_parts and shown within its parent page (Interaction, Form). */
export function isPartType(type: string): boolean {
  return !!(NODE_TYPES as Record<string, TypeDef>)[type]?.part;
}

export function nodePath(type: NodeType, id: string): string {
  return `${NODE_TYPES[type].folder}/${id}.md`;
}

export function typeForPrefix(id: string): NodeType | undefined {
  const prefix = id.split("-")[0];
  return NODE_TYPE_NAMES.find((t) => NODE_TYPES[t].prefix === prefix);
}
