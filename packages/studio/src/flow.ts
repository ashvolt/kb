/**
 * Change requests in the studio. The studio does not depend on git or the flow package: whoever starts it
 * (the kbx CLI) passes an implementation of this interface. Without one, the Changes view is hidden.
 * Every shape here is plain JSON.
 */

export interface CrListItem {
  id: string;
  title: string;
  /** Truth status: proposed → approved → verified. */
  status: string;
  /** Work state: backlog … done. */
  state: string;
  branch?: string;
  pr?: string;
  changes: number;
  /** Stories by state, once planned. */
  work: Record<string, number>;
}

export interface CrNodeChange {
  id: string;
  type: string;
  title: string;
  kind: "added" | "removed" | "modified";
  status: { before?: string; after?: string };
  /** One line per change, in plain language. */
  summary: string[];
  fields: { path: string; before?: unknown; after?: unknown; added?: string[]; removed?: string[] }[];
  sections: { heading: string; before?: string; after?: string; generated: boolean }[];
}

export interface CrWorkItem {
  id: string;
  type: string;
  title: string;
  /** Present once planned. */
  state?: string;
  kind?: string;
  parent?: string;
  /** false: a preview of what approval would plan. */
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
  /** null: not submitted; false: the spec changed after submission (submit again before approving). */
  reviewedVersion: boolean | null;
  changes: CrNodeChange[];
  work: CrWorkItem[];
  warnings: string[];
  /** What makes sense next, given status and branch. */
  actions: CrAction[];
}

export interface FlowStatus {
  branch: string;
  /** e.g. "github acme/shop" or "plain git" */
  host: string;
  /** The host records reviews (approvals come from pull requests). */
  reviews: boolean;
  user?: string;
}

export interface FlowResult {
  message: string;
  url?: string;
  details?: string[];
}

export interface StudioFlow {
  status(): Promise<FlowStatus>;
  list(): Promise<CrListItem[]>;
  detail(id: string): Promise<CrDetail>;
  open(o: { title: string; summary?: string }): Promise<FlowResult & { id: string }>;
  /** git switch to the CR's branch, so its pages can be edited. */
  switchTo(id: string): Promise<FlowResult>;
  submit(id: string): Promise<FlowResult>;
  approve(id: string, by?: string[]): Promise<FlowResult>;
  plan(id: string): Promise<FlowResult>;
  accept(id: string): Promise<FlowResult>;
  /** Merged pull requests → done, rolled up to the CR. */
  sync(): Promise<FlowResult>;
}
