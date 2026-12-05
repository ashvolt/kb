import { Http } from "./http.js";
import { stateMapper, type StateConfig } from "./states.js";
import type { ItemType, RemoteRef, RemoteStatus, Tracker, TrackerItem, WorkState } from "./types.js";

export interface LinearConfig extends StateConfig {
  /** Team key, e.g. ENG. */
  team: string;
  url?: string;
}

type LState = { id: string; name: string; type: string };

/** Linear workflow state types, in kbx terms. */
const TYPE_STATE: Record<string, WorkState> = { triage: "backlog", backlog: "backlog", unstarted: "todo", started: "in-progress", completed: "done", canceled: "cancelled" };
const STATE_TYPE: Partial<Record<WorkState, string>> = { backlog: "backlog", todo: "unstarted", "in-progress": "started", "in-review": "started", done: "completed", cancelled: "canceled" };

const ISSUE = "id identifier url state { name } assignee { name displayName }";

/** Linear via GraphQL. Epics, stories and tasks become a parent/sub-issue tree; markdown is native. */
export class LinearTracker implements Tracker {
  kind = "linear" as const;
  label: string;
  private url: string;
  private teamId?: string;
  private teamStates: LState[] = [];
  private states: ReturnType<typeof stateMapper>;

  constructor(
    private http: Http,
    private cfg: LinearConfig,
  ) {
    this.url = cfg.url ?? "https://api.linear.app/graphql";
    this.label = `linear ${cfg.team}`;
    this.states = stateMapper({ all: {} }, cfg);
  }

  private async gql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const r = await this.http.call<{ data?: T; errors?: { message: string }[] }>("POST", this.url, { query, variables });
    if (r.errors?.length) throw new Error(`linear: ${r.errors.map((e) => e.message).join("; ")}`);
    return r.data as T;
  }

  async prepare() {
    if (this.teamId) return;
    const d = await this.gql<{ teams: { nodes: { id: string; key: string; states: { nodes: LState[] } }[] } }>(
      `query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id key states { nodes { id name type } } } } }`,
      { key: this.cfg.team },
    );
    const team = d.teams.nodes[0];
    if (!team) throw new Error(`linear: no team with key ${this.cfg.team}`);
    this.teamId = team.id;
    this.teamStates = team.states.nodes;
  }

  private status(i: { state?: { name: string } | null; assignee?: { name?: string; displayName?: string } | null }): RemoteStatus {
    return { native: i.state?.name ?? "", assignee: i.assignee?.displayName ?? i.assignee?.name ?? "" };
  }

  async create(item: TrackerItem) {
    await this.prepare();
    const d = await this.gql(`mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${ISSUE} } } }`, {
      input: { teamId: this.teamId, title: item.title, description: item.body, ...(item.parent?.ref.id ? { parentId: item.parent.ref.id } : {}) },
    });
    const i = d.issueCreate.issue;
    return { key: i.identifier, id: i.id, url: i.url, native: this.status(i).native };
  }

  async update(ref: RemoteRef, item: TrackerItem) {
    await this.gql(`mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`, {
      id: ref.id ?? ref.key,
      input: { title: item.title, description: item.body },
    });
  }

  async setState(ref: RemoteRef, _item: TrackerItem, native: string) {
    await this.prepare();
    const st = this.teamStates.find((s) => s.name.toLowerCase() === native.toLowerCase());
    if (!st) throw new Error(`linear: team ${this.cfg.team} has no state “${native}”`);
    await this.gql(`mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }`, {
      id: ref.id ?? ref.key,
      input: { stateId: st.id },
    });
    return st.name;
  }

  async read(refs: RemoteRef[]) {
    const out = new Map<string, RemoteStatus>();
    const keyOf = new Map(refs.map((r) => [r.id ?? r.key, r.key]));
    for (let i = 0; i < refs.length; i += 100) {
      const ids = refs.slice(i, i + 100).map((r) => r.id ?? r.key);
      const d = await this.gql<{ issues: { nodes: any[] } }>(`query($ids: [ID!]) { issues(first: 100, filter: { id: { in: $ids } }) { nodes { ${ISSUE} } } }`, { ids });
      for (const n of d.issues.nodes) out.set(keyOf.get(n.id) ?? n.identifier, this.status(n));
    }
    return out;
  }

  async link(item: RemoteRef, blocker: RemoteRef) {
    await this.gql(`mutation($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }`, {
      input: { issueId: blocker.id ?? blocker.key, relatedIssueId: item.id ?? item.key, type: "blocks" },
    });
  }

  toNative(type: ItemType, state: WorkState) {
    const mapped = this.states.toNative(type, state);
    if (mapped) return mapped;
    const want = STATE_TYPE[state];
    if (!want) return undefined;
    const ofType = this.teamStates.filter((s) => s.type === want);
    const review = (s: LState) => /review/i.test(s.name);
    const pick =
      state === "in-review" ? (ofType.find(review) ?? ofType[0]) : state === "in-progress" ? (ofType.find((s) => !review(s)) ?? ofType[0]) : ofType[0];
    return (pick ?? (state === "backlog" ? this.teamStates.find((s) => s.type === "unstarted") : undefined))?.name;
  }

  fromNative(type: ItemType, native: string) {
    const mapped = this.states.fromNative(type, native);
    if (mapped) return mapped;
    const st = this.teamStates.find((s) => s.name.toLowerCase() === native.toLowerCase());
    if (!st) return undefined;
    return st.type === "started" && /review/i.test(st.name) ? "in-review" : TYPE_STATE[st.type];
  }
}
