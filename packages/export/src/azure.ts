import { Http } from "./http.js";
import { mdToHtml } from "./markup.js";
import { stateMapper, type StateConfig, type StateMap } from "./states.js";
import type { ItemType, RemoteRef, RemoteStatus, Tracker, TrackerItem, WorkState } from "./types.js";

export type AzureProcess = "agile" | "scrum" | "basic" | "cmmi";

export interface AzureConfig extends StateConfig {
  /** Organization URL: https://dev.azure.com/acme (or an Azure DevOps Server collection URL). */
  url: string;
  project: string;
  /** Process template of the project; picks work item types and states. */
  process?: AzureProcess;
  types?: Partial<Record<ItemType, string>>;
  /** Extra tags (always tagged "kbx"). */
  labels?: string[];
}

const API = "api-version=7.1";

const PROCESS: Record<AzureProcess, { types: Record<ItemType, string>; all: StateMap; byType?: Partial<Record<ItemType, StateMap>>; reproSteps: boolean }> = {
  agile: {
    types: { Epic: "Epic", Story: "User Story", Task: "Task", Bug: "Bug" },
    all: { backlog: "New", todo: "New", "in-progress": "Active", "in-review": "Resolved", done: "Closed", cancelled: "Removed" },
    byType: { Task: { "in-review": "Active" } },
    reproSteps: true,
  },
  scrum: {
    types: { Epic: "Epic", Story: "Product Backlog Item", Task: "Task", Bug: "Bug" },
    all: { backlog: "New", todo: "Approved", "in-progress": "Committed", "in-review": "Committed", done: "Done", cancelled: "Removed" },
    byType: {
      Epic: { todo: "New", "in-progress": "In Progress", "in-review": "In Progress" },
      Task: { backlog: "To Do", todo: "To Do", "in-progress": "In Progress", "in-review": "In Progress" },
    },
    reproSteps: true,
  },
  basic: {
    types: { Epic: "Epic", Story: "Issue", Task: "Task", Bug: "Issue" },
    all: { backlog: "To Do", todo: "To Do", "in-progress": "Doing", "in-review": "Doing", done: "Done" },
    reproSteps: false,
  },
  cmmi: {
    types: { Epic: "Epic", Story: "Requirement", Task: "Task", Bug: "Bug" },
    all: { backlog: "Proposed", todo: "Proposed", "in-progress": "Active", "in-review": "Resolved", done: "Closed" },
    reproSteps: true,
  },
};

type Op = { op: "add"; path: string; value: unknown };

/** Azure Boards (Azure DevOps Services and Server): work items via JSON Patch, HTML descriptions. */
export class AzureTracker implements Tracker {
  kind = "azure" as const;
  label: string;
  private org: string;
  private proj: string;
  private process: (typeof PROCESS)[AzureProcess];
  private types: Record<ItemType, string>;
  private states: ReturnType<typeof stateMapper>;

  constructor(
    private http: Http,
    private cfg: AzureConfig,
  ) {
    this.org = cfg.url.replace(/\/$/, "");
    this.proj = `${this.org}/${encodeURIComponent(cfg.project)}`;
    this.label = `azure ${this.org.replace(/^https?:\/\//, "")}/${cfg.project}`;
    this.process = PROCESS[cfg.process ?? "agile"];
    this.types = { ...this.process.types, ...cfg.types };
    this.states = stateMapper(this.process, cfg);
  }

  private apiUrl(id: string) {
    return `${this.org}/_apis/wit/workItems/${id}`;
  }

  private ref(raw: { id: number; _links?: { html?: { href?: string } } }): RemoteRef {
    return { key: String(raw.id), id: this.apiUrl(String(raw.id)), url: raw._links?.html?.href ?? `${this.proj}/_workitems/edit/${raw.id}` };
  }

  private patch(url: string, ops: Op[]) {
    return this.http.call<any>("PATCH", url, ops, { "Content-Type": "application/json-patch+json" });
  }

  private contentOps(item: TrackerItem): Op[] {
    // Bugs show "Repro Steps" on their form, not Description
    const field = item.type === "Bug" && this.process.reproSteps && this.types.Bug === "Bug" ? "Microsoft.VSTS.TCM.ReproSteps" : "System.Description";
    return [
      { op: "add", path: "/fields/System.Title", value: item.title.slice(0, 255) },
      { op: "add", path: `/fields/${field}`, value: mdToHtml(item.body) },
    ];
  }

  async create(item: TrackerItem) {
    const ops: Op[] = [...this.contentOps(item), { op: "add", path: "/fields/System.Tags", value: ["kbx", ...(this.cfg.labels ?? [])].join("; ") }];
    if (item.parent)
      ops.push({ op: "add", path: "/relations/-", value: { rel: "System.LinkTypes.Hierarchy-Reverse", url: item.parent.ref.id ?? this.apiUrl(item.parent.ref.key) } });
    const raw = await this.http.call<any>("POST", `${this.proj}/_apis/wit/workitems/$${encodeURIComponent(this.types[item.type])}?${API}`, ops, {
      "Content-Type": "application/json-patch+json",
    });
    return { ...this.ref(raw), native: raw.fields?.["System.State"] ?? "" };
  }

  async update(ref: RemoteRef, item: TrackerItem) {
    await this.patch(`${this.org}/_apis/wit/workitems/${ref.key}?${API}`, this.contentOps(item));
  }

  async setState(ref: RemoteRef, _item: TrackerItem, native: string) {
    const raw = await this.patch(`${this.org}/_apis/wit/workitems/${ref.key}?${API}`, [{ op: "add", path: "/fields/System.State", value: native }]);
    return (raw.fields?.["System.State"] as string | undefined) ?? native;
  }

  async read(refs: RemoteRef[]) {
    const out = new Map<string, RemoteStatus>();
    for (let i = 0; i < refs.length; i += 200) {
      const ids = refs.slice(i, i + 200).map((r) => r.key);
      const r = await this.http.call<{ value: ({ id: number; fields: Record<string, any> } | null)[] }>(
        "GET",
        `${this.org}/_apis/wit/workitems?ids=${ids.join(",")}&fields=System.State,System.AssignedTo&errorPolicy=omit&${API}`,
      );
      for (const w of r.value) {
        if (!w) continue;
        const a = w.fields["System.AssignedTo"];
        out.set(String(w.id), { native: w.fields["System.State"], assignee: (typeof a === "string" ? a : a?.displayName) ?? "" });
      }
    }
    return out;
  }

  async link(item: RemoteRef, blocker: RemoteRef) {
    // Dependency-Reverse = "Predecessor": the blocker comes first
    await this.patch(`${this.org}/_apis/wit/workitems/${item.key}?${API}`, [
      { op: "add", path: "/relations/-", value: { rel: "System.LinkTypes.Dependency-Reverse", url: blocker.id ?? this.apiUrl(blocker.key) } },
    ]);
  }

  toNative(type: ItemType, state: WorkState) {
    return this.states.toNative(type, state);
  }

  fromNative(type: ItemType, native: string) {
    return this.states.fromNative(type, native);
  }
}
