import { Http } from "./http.js";
import { mdToJira } from "./markup.js";
import { stateMapper, type StateConfig } from "./states.js";
import type { ItemType, RemoteRef, RemoteStatus, Tracker, TrackerItem, WorkState } from "./types.js";

export interface JiraConfig extends StateConfig {
  /** Site URL, e.g. https://acme.atlassian.net or a Jira Server/Data Center base URL. */
  url: string;
  /** Project key, e.g. SHOP. */
  project: string;
  /** Issue type names. Tasks become sub-tasks of their story by default. */
  types?: Partial<Record<ItemType, string>>;
  /** Jira Server/DC "Epic Link" custom field (e.g. customfield_10014); Jira Cloud uses `parent`. */
  epicLinkField?: string;
  /** Issue link type for depends_on (default "Blocks"). */
  linkType?: string;
  labels?: string[];
}

const TYPES: Record<ItemType, string> = { Epic: "Epic", Story: "Story", Task: "Sub-task", Bug: "Bug" };
const STATES = { all: { backlog: "Backlog", todo: "To Do", "in-progress": "In Progress", "in-review": "In Review", done: "Done" } };
/** Jira's fixed status categories, used when a status name is not mapped. */
const CATEGORY_STATE: Record<string, WorkState> = { new: "todo", indeterminate: "in-progress", done: "done" };
const STATE_CATEGORY: Partial<Record<WorkState, string>> = { backlog: "new", todo: "new", "in-progress": "indeterminate", "in-review": "indeterminate", done: "done", cancelled: "done" };

/** Jira Cloud, Server and Data Center through REST v2 (wiki-markup descriptions). */
export class JiraTracker implements Tracker {
  kind = "jira" as const;
  label: string;
  private base: string;
  private types: Record<ItemType, string>;
  private states: ReturnType<typeof stateMapper>;
  /** status name (lower case) → status category key, learned from reads and transitions */
  private categories = new Map<string, string>();

  constructor(
    private http: Http,
    private cfg: JiraConfig,
  ) {
    this.base = cfg.url.replace(/\/$/, "");
    this.label = `jira ${this.base.replace(/^https?:\/\//, "")}/${cfg.project}`;
    this.types = { ...TYPES, ...cfg.types };
    this.states = stateMapper(STATES, cfg);
  }

  private isSubtask(type: ItemType) {
    return /sub-?task/i.test(this.types[type]);
  }

  private ref(key: string, id?: string): RemoteRef {
    return { key, id, url: `${this.base}/browse/${key}` };
  }

  private fields(item: TrackerItem, create: boolean): Record<string, unknown> {
    const f: Record<string, unknown> = { summary: item.title.slice(0, 255), description: mdToJira(item.body) };
    if (!create) return f;
    f.project = { key: this.cfg.project };
    f.issuetype = { name: this.types[item.type] };
    f.labels = this.cfg.labels ?? ["kbx"];
    const p = item.parent;
    if (p?.type === "Epic" && item.type !== "Epic" && this.cfg.epicLinkField && !this.isSubtask(item.type)) f[this.cfg.epicLinkField] = p.ref.key;
    else if (p && (p.type === "Epic" || this.isSubtask(item.type))) f.parent = { key: p.ref.key };
    return f;
  }

  async create(item: TrackerItem) {
    const r: { id: string; key: string } = await this.http.call("POST", `${this.base}/rest/api/2/issue`, { fields: this.fields(item, true) });
    const status = (await this.read([this.ref(r.key)])).get(r.key);
    return { ...this.ref(r.key, r.id), native: status?.native ?? "" };
  }

  async update(ref: RemoteRef, item: TrackerItem) {
    await this.http.call("PUT", `${this.base}/rest/api/2/issue/${ref.key}`, { fields: this.fields(item, false) });
  }

  async setState(ref: RemoteRef, item: TrackerItem, native: string): Promise<string> {
    const url = `${this.base}/rest/api/2/issue/${ref.key}/transitions`;
    const { transitions } = await this.http.call<{ transitions: { id: string; name: string; to: { name: string; statusCategory?: { key: string } } }[] }>("GET", url);
    for (const t of transitions) if (t.to.statusCategory) this.categories.set(t.to.name.toLowerCase(), t.to.statusCategory.key);
    let t = transitions.find((x) => x.to.name.toLowerCase() === native.toLowerCase());
    if (!t) {
      // the workflow has no status with that name: fall back to the status category
      const want = this.states.fromNative(item.type, native);
      const cat = want && STATE_CATEGORY[want];
      t = cat ? transitions.find((x) => x.to.statusCategory?.key === cat) : undefined;
    }
    if (!t) throw new Error(`${ref.key}: no transition to “${native}” (available: ${transitions.map((x) => x.to.name).join(", ") || "none"})`);
    await this.http.call("POST", url, { transition: { id: t.id } });
    return t.to.name;
  }

  async read(refs: RemoteRef[]) {
    const out = new Map<string, RemoteStatus>();
    for (const r of refs) {
      try {
        const i = await this.http.call<{ fields: { status: { name: string; statusCategory?: { key: string } }; assignee?: { displayName?: string } | null } }>(
          "GET",
          `${this.base}/rest/api/2/issue/${r.key}?fields=status,assignee`,
        );
        const st = i.fields.status;
        if (st.statusCategory) this.categories.set(st.name.toLowerCase(), st.statusCategory.key);
        out.set(r.key, { native: st.name, assignee: i.fields.assignee?.displayName ?? "" });
      } catch (e) {
        if (!/→ 404/.test((e as Error).message)) throw e;
      }
    }
    return out;
  }

  async link(item: RemoteRef, blocker: RemoteRef) {
    // inward description of "Blocks" is "is blocked by": the inward issue is the blocked one
    await this.http.call("POST", `${this.base}/rest/api/2/issueLink`, {
      type: { name: this.cfg.linkType ?? "Blocks" },
      inwardIssue: { key: item.key },
      outwardIssue: { key: blocker.key },
    });
  }

  toNative(type: ItemType, state: WorkState) {
    return this.states.toNative(type, state);
  }

  fromNative(type: ItemType, native: string) {
    const cat = this.categories.get(native.toLowerCase());
    return this.states.fromNative(type, native) ?? (cat ? CATEGORY_STATE[cat] : undefined);
  }
}
