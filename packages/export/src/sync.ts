import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { stableHash, WORK_ITEM_STATES, type KbNode, type KbStore } from "@kbx/spec";
import { renderBody, nodeLink, type BodyMode, type RenderContext } from "./render.js";
import { EXPORT_TYPES, type ItemType, type RemoteRef, type RemoteStatus, type Tracker, type TrackerItem, type WorkState } from "./types.js";

/** Committed with the KB so the whole team shares the mapping (spec §4.4). */
export const EXPORT_DIR = "_meta/export";

/** `external.<key>` already used by the flow for pull-request ids (spec §4.3). */
export const RESERVED_NAMES: ReadonlySet<string> = new Set(["github", "gitlab", "azure", "bitbucket", "git"]);

export interface SyncEntry extends RemoteRef {
  /** Hash of what was last pushed (title, body, parent). */
  hash: string;
  /** kbx state and tracker state at the last sync: the base of the three-way state merge. */
  state: WorkState;
  native: string;
  syncedAt: string;
}

export interface SyncFile {
  version: 1;
  tracker: string;
  items: Record<string, SyncEntry>;
}

export type SyncAction = "create" | "update" | "push-state" | "pull-state" | "assignee" | "conflict" | "error";

export interface ExportChange {
  id: string;
  action: SyncAction;
  detail: string;
  key?: string;
  url?: string;
}

export interface SyncOptions {
  store: KbStore;
  tracker: Tracker;
  /** Name of the tracker in the config; also the `external.<name>` key and the sync file name. */
  name: string;
  /** Limit to these items and everything under them (CR ids select their epics). Default: every work item. */
  scope?: string[];
  /** Plan only: read the tracker, write nothing anywhere. */
  dryRun?: boolean;
  /** How much of each page to send. */
  body?: BodyMode;
  kbUrl?: string;
  /** Who wins when both sides changed the state since the last sync. Default: neither (reported as a conflict). */
  prefer?: "kb" | "tracker";
  /** Push content and state; pull state and assignee. Both by default. */
  push?: boolean;
  pull?: boolean;
  now?: () => string;
  log?: (m: string) => void;
}

export interface SyncResult {
  tracker: string;
  changes: ExportChange[];
  unchanged: number;
}

export async function readSyncFile(store: KbStore, name: string): Promise<SyncFile | undefined> {
  try {
    return JSON.parse(await readFile(path.join(store.root, EXPORT_DIR, `${name}.json`), "utf8")) as SyncFile;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}

async function writeSyncFile(store: KbStore, name: string, f: SyncFile) {
  const file = path.join(store.root, EXPORT_DIR, `${name}.json`);
  await mkdir(path.dirname(file), { recursive: true });
  const items = Object.fromEntries(Object.entries(f.items).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(file, `${JSON.stringify({ ...f, items }, null, 2)}\n`, "utf8");
}

const isWorkState = (s: unknown): s is WorkState => (WORK_ITEM_STATES as readonly unknown[]).includes(s);
const stateOf = (n: KbNode): WorkState => (isWorkState(n.fm.attrs.state) ? n.fm.attrs.state : "backlog");

/** Work items in scope, parents before children, dependencies before dependents. */
export function selectItems(nodes: KbNode[], scope?: string[]): KbNode[] {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const work = nodes.filter((n) => (EXPORT_TYPES as readonly string[]).includes(n.fm.type));
  let chosen: Set<string>;
  if (!scope?.length) chosen = new Set(work.map((n) => n.fm.id));
  else {
    chosen = new Set();
    const children = new Map<string, string[]>();
    for (const n of work) for (const p of [...(n.fm.edges.part_of ?? []), ...(n.fm.type === "Epic" ? (n.fm.edges.derived_from ?? []) : [])]) children.set(p, [...(children.get(p) ?? []), n.fm.id]);
    const walk = (id: string) => {
      if (chosen.has(id)) return;
      if (byId.has(id) && (EXPORT_TYPES as readonly string[]).includes(byId.get(id)!.fm.type)) chosen.add(id);
      for (const c of children.get(id) ?? []) walk(c);
    };
    for (const id of scope) {
      if (!byId.has(id)) throw new Error(`unknown id ${id}`);
      walk(id);
    }
  }
  const rank = { Epic: 0, Story: 1, Bug: 2, Task: 3 } as Record<string, number>;
  const list = work.filter((n) => chosen.has(n.fm.id)).sort((a, b) => rank[a.fm.type]! - rank[b.fm.type]! || a.fm.id.localeCompare(b.fm.id));
  // dependencies first (stable topological order within the type ranking)
  const out: KbNode[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const ids = new Set(list.map((n) => n.fm.id));
  const visit = (n: KbNode) => {
    if (done.has(n.fm.id) || visiting.has(n.fm.id)) return;
    visiting.add(n.fm.id);
    for (const d of [...(n.fm.edges.part_of ?? []), ...(n.fm.edges.depends_on ?? [])]) if (ids.has(d)) visit(byId.get(d)!);
    visiting.delete(n.fm.id);
    done.add(n.fm.id);
    out.push(n);
  };
  list.forEach(visit);
  return out;
}

function parentOf(n: KbNode, byId: Map<string, KbNode>): KbNode | undefined {
  return (n.fm.edges.part_of ?? []).map((id) => byId.get(id)).find((p) => p && (EXPORT_TYPES as readonly string[]).includes(p.fm.type));
}

/**
 * Sync KB work items with a tracker.
 *  - Content flows KB → tracker (the KB is the spec): new items are created, changed ones updated.
 *  - State is merged three-way against the last sync: whichever side moved wins; both moving is a conflict.
 *  - Assignee flows tracker → KB (`attrs.assignee`).
 * The mapping lives in kb/_meta/export/<name>.json and `external.<name>` on each node.
 */
export async function syncTracker(o: SyncOptions): Promise<SyncResult> {
  if (RESERVED_NAMES.has(o.name) || !/^[a-z][a-z0-9-]*$/.test(o.name))
    throw new Error(`tracker name "${o.name}" ${RESERVED_NAMES.has(o.name) ? "is the external key of a git host (pull-request ids)" : "must be lower-case kebab-case"}; use e.g. "jira", "boards", "linear", "gh-issues"`);
  const log = o.log ?? (() => {});
  const now = o.now ?? (() => new Date().toISOString());
  const push = o.push ?? true;
  const pull = o.pull ?? true;
  const { nodes } = await o.store.loadAll();
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const byPath = new Map(nodes.map((n) => [n.path, n]));
  const file: SyncFile = (await readSyncFile(o.store, o.name)) ?? { version: 1, tracker: o.tracker.label, items: {} };
  file.tracker = o.tracker.label;
  const items = selectItems(nodes, o.scope);
  const refs = new Map<string, RemoteRef>(Object.entries(file.items).map(([id, e]) => [id, { key: e.key, id: e.id, url: e.url }]));
  const ctx: RenderContext = { byId, byPath, refs, kbUrl: o.kbUrl, mode: o.body ?? "full" };
  const changes: ExportChange[] = [];
  const touched = new Map<string, KbNode>();
  let unchanged = 0;

  await o.tracker.prepare?.();
  const existing = items.filter((n) => file.items[n.fm.id]);
  const remote: Map<string, RemoteStatus> = existing.length ? await o.tracker.read(existing.map((n) => refs.get(n.fm.id)!)) : new Map();

  const toItem = (n: KbNode): TrackerItem => {
    const parent = parentOf(n, byId);
    const parentRef = parent && refs.get(parent.fm.id);
    const deps = (n.fm.edges.depends_on ?? []).filter((d) => byId.has(d));
    const footer = [
      ...(parent ? [`Part of: ${nodeLink(parent.fm.id, ctx)}`] : []),
      ...(deps.length ? [`Depends on: ${deps.map((d) => nodeLink(d, ctx)).join(", ")}`] : []),
      `Synced from the kbx knowledge base: \`${n.fm.id}\`${ctx.kbUrl ? ` ([page](${ctx.kbUrl.replace(/\/$/, "")}/${n.path}))` : ""}. Edit the KB, not this description.`,
    ];
    return {
      kbxId: n.fm.id,
      type: n.fm.type as ItemType,
      title: n.fm.title,
      body: renderBody(n, ctx, footer),
      parent: parent && parentRef ? { ref: parentRef, type: parent.fm.type as ItemType } : undefined,
      dependsOn: deps.map((d) => refs.get(d)).filter((r): r is RemoteRef => !!r),
    };
  };
  const record = (c: ExportChange) => {
    changes.push(c);
    log(`${c.action.padEnd(10)} ${c.id}${c.key ? ` (${c.key})` : ""}: ${c.detail}`);
  };

  for (const n of items) {
    const id = n.fm.id;
    const type = n.fm.type as ItemType;
    let entry = file.items[id];
    const item = toItem(n);
    const hash = stableHash({ title: item.title, body: item.body, parent: item.parent?.ref.key ?? null, type });
    const kbState = stateOf(n);
    try {
      if (!entry) {
        if (!push) continue;
        if (o.dryRun) {
          record({ id, action: "create", detail: `${type} “${n.fm.title}” (${kbState})` });
          refs.set(id, { key: `new:${id}`, url: `#${id}` });
          continue;
        }
        const created = await o.tracker.create(item);
        let native = created.native;
        const want = o.tracker.toNative(type, kbState);
        if (want && want !== native) native = await o.tracker.setState(created, item, want);
        const ref: RemoteRef = { key: created.key, id: created.id, url: created.url };
        refs.set(id, ref);
        entry = file.items[id] = { ...ref, hash, state: kbState, native, syncedAt: now() };
        for (const blocker of item.dependsOn) await o.tracker.link?.(ref, blocker);
        touched.set(id, { ...n, fm: { ...n.fm, external: { ...(n.fm.external ?? {}), [o.name]: created.key } } });
        record({ id, action: "create", key: created.key, url: created.url, detail: `${type} “${n.fm.title}” (${native})` });
        continue;
      }
      const ref = refs.get(id)!;
      let didSomething = false;
      if (push && entry.hash !== hash) {
        if (!o.dryRun) await o.tracker.update(ref, item);
        record({ id, action: "update", key: ref.key, url: ref.url, detail: "title/description from the KB" });
        if (!o.dryRun) entry.hash = hash;
        didSomething = true;
      }
      const r = remote.get(ref.key);
      if (!r) {
        record({ id, action: "error", key: ref.key, detail: "not found in the tracker (deleted or moved?); remove it from the sync file to recreate" });
        continue;
      }
      const kbMoved = kbState !== entry.state;
      const trMoved = r.native !== entry.native;
      const kbNative = o.tracker.toNative(type, kbState);
      let next: KbNode = touched.get(id) ?? n;
      if (kbMoved || trMoved) {
        didSomething = true;
        const pullState = () => {
          const s = o.tracker.fromNative(type, r.native);
          if (!s) return record({ id, action: "conflict", key: ref.key, detail: `tracker state “${r.native}” has no kbx state; map it in statusMap` });
          if (kbNative !== r.native && s !== kbState) {
            next = { ...next, fm: { ...next.fm, attrs: { ...next.fm.attrs, state: s } } };
            touched.set(id, next);
          }
          record({ id, action: "pull-state", key: ref.key, detail: `${kbState} → ${s} (tracker: ${r.native})` });
          if (!o.dryRun) Object.assign(entry!, { state: kbNative === r.native ? kbState : s, native: r.native });
        };
        const pushState = async () => {
          if (!kbNative) return record({ id, action: "conflict", key: ref.key, detail: `kbx state “${kbState}” has no ${o.tracker.kind} state; map it in statusMap` });
          const got = o.dryRun ? kbNative : await o.tracker.setState(ref, item, kbNative);
          record({ id, action: "push-state", key: ref.key, detail: `${r.native} → ${got} (kbx: ${kbState})` });
          if (!o.dryRun) Object.assign(entry!, { state: kbState, native: got });
        };
        if (kbNative === r.native) {
          if (!o.dryRun) Object.assign(entry, { state: kbState, native: r.native }); // both sides agree
          didSomething = false;
        } else if (kbMoved && !trMoved) {
          if (push) await pushState();
        } else if (trMoved && !kbMoved) {
          if (pull) pullState();
        } else if (o.prefer === "kb" && push) await pushState();
        else if (o.prefer === "tracker" && pull) pullState();
        else record({ id, action: "conflict", key: ref.key, detail: `state changed on both sides: kbx ${entry.state} → ${kbState}, tracker ${entry.native} → ${r.native} (use --prefer kb|tracker)` });
      }
      if (pull && r.assignee !== undefined && r.assignee !== (next.fm.attrs.assignee ?? "")) {
        const attrs = { ...next.fm.attrs };
        if (r.assignee) attrs.assignee = r.assignee;
        else delete attrs.assignee;
        touched.set(id, { ...next, fm: { ...next.fm, attrs } });
        record({ id, action: "assignee", key: ref.key, detail: r.assignee || "unassigned" });
        didSomething = true;
      }
      if (!o.dryRun && didSomething) entry.syncedAt = now();
      if (!didSomething) unchanged++;
    } catch (e) {
      record({ id, action: "error", key: entry?.key, detail: (e as Error).message.split("\n")[0]! });
    }
  }

  if (!o.dryRun) {
    for (const n of touched.values()) await o.store.write(n);
    await writeSyncFile(o.store, o.name, file);
  }
  return { tracker: o.tracker.label, changes, unchanged };
}
