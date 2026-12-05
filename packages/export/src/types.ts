import type { WORK_ITEM_STATES } from "@kbx/spec";

export type WorkState = (typeof WORK_ITEM_STATES)[number];
export type ItemType = "Epic" | "Story" | "Task" | "Bug";
export const EXPORT_TYPES: readonly ItemType[] = ["Epic", "Story", "Task", "Bug"];

export type TrackerKind = "jira" | "azure" | "linear" | "github";

/** An item in the tracker. */
export interface RemoteRef {
  /** Human key: Jira PROJ-12, Azure 345, Linear ENG-7, GitHub 12. */
  key: string;
  /** Native id when it differs from the key (Linear uuid, GitHub numeric id, Azure API url). */
  id?: string;
  url: string;
}

/** What the engine asks a tracker to create or update. Body is Markdown; adapters convert it. */
export interface TrackerItem {
  kbxId: string;
  type: ItemType;
  title: string;
  body: string;
  parent?: { ref: RemoteRef; type: ItemType };
  dependsOn: RemoteRef[];
}

export interface RemoteStatus {
  /** Tracker-native state (status name, "closed/completed", …). */
  native: string;
  assignee?: string;
}

/**
 * One issue tracker. State is translated through toNative/fromNative so the engine can compare
 * in the tracker's own terms (several kbx states may map to one tracker state, e.g. backlog/todo → "New").
 */
export interface Tracker {
  kind: TrackerKind;
  /** e.g. "jira acme.atlassian.net/SHOP" */
  label: string;
  /** Resolve team ids, workflow states, … once per sync. */
  prepare?(): Promise<void>;
  create(item: TrackerItem): Promise<RemoteRef & { native: string }>;
  update(ref: RemoteRef, item: TrackerItem): Promise<void>;
  /** Move to a native state; returns the state the item ended in. */
  setState(ref: RemoteRef, item: TrackerItem, native: string): Promise<string>;
  read(refs: RemoteRef[]): Promise<Map<string, RemoteStatus>>;
  /** Record that `item` is blocked by `blocker`, where the tracker has native dependency links. */
  link?(item: RemoteRef, blocker: RemoteRef): Promise<void>;
  toNative(type: ItemType, state: WorkState): string | undefined;
  fromNative(type: ItemType, native: string): WorkState | undefined;
}

export type TrackerFetch = typeof fetch;
