import { WORK_ITEM_STATES } from "@kbx/spec";
import { Http } from "./http.js";
import type { ItemType, RemoteRef, RemoteStatus, Tracker, TrackerItem, WorkState } from "./types.js";

export interface GitHubIssuesConfig {
  /** owner/repo */
  repo: string;
  /** API base for GitHub Enterprise Server (default https://api.github.com). */
  url?: string;
  labels?: string[];
}

const STATE_LABEL = "kbx:";

/**
 * GitHub Issues. GitHub has only open/closed, so open states are kept as `kbx:<state>` labels;
 * done closes as completed and cancelled as not planned. Epics → stories → tasks use sub-issues.
 * Native state strings: "open:<state>", "closed:completed", "closed:not_planned".
 */
export class GitHubIssuesTracker implements Tracker {
  kind = "github" as const;
  label: string;
  private base: string;
  private web: string;

  constructor(
    private http: Http,
    private cfg: GitHubIssuesConfig,
  ) {
    const api = (cfg.url ?? "https://api.github.com").replace(/\/$/, "");
    this.base = `${api}/repos/${cfg.repo}`;
    this.web = api === "https://api.github.com" ? `https://github.com/${cfg.repo}` : `${api.replace(/\/api\/v3$/, "")}/${cfg.repo}`;
    this.label = `github ${cfg.repo}`;
  }

  private native(i: { state: string; state_reason?: string | null; labels?: (string | { name: string })[] }): string {
    if (i.state === "closed") return `closed:${i.state_reason === "not_planned" ? "not_planned" : "completed"}`;
    const label = (i.labels ?? []).map((l) => (typeof l === "string" ? l : l.name)).find((l) => l.startsWith(STATE_LABEL));
    return `open:${label ? label.slice(STATE_LABEL.length) : ""}`;
  }

  async create(item: TrackerItem) {
    const i = await this.http.call<any>("POST", `${this.base}/issues`, {
      title: item.title,
      body: item.body,
      labels: [...(this.cfg.labels ?? ["kbx"]), item.type.toLowerCase()],
    });
    if (item.parent?.ref) {
      // sub-issues; not on every GitHub version: the "Part of" line in the body still links them
      await this.http.call("POST", `${this.base}/issues/${item.parent.ref.key}/sub_issues`, { sub_issue_id: i.id }).catch(() => undefined);
    }
    return { key: String(i.number), id: String(i.id), url: i.html_url ?? `${this.web}/issues/${i.number}`, native: this.native(i) };
  }

  async update(ref: RemoteRef, item: TrackerItem) {
    await this.http.call("PATCH", `${this.base}/issues/${ref.key}`, { title: item.title, body: item.body });
  }

  async setState(ref: RemoteRef, _item: TrackerItem, native: string) {
    const [state, detail] = native.split(":") as [string, string];
    const cur = await this.http.call<any>("GET", `${this.base}/issues/${ref.key}`);
    const labels = (cur.labels ?? []).map((l: string | { name: string }) => (typeof l === "string" ? l : l.name)).filter((l: string) => !l.startsWith(STATE_LABEL));
    if (state === "open" && detail) labels.push(`${STATE_LABEL}${detail}`);
    const patch: Record<string, unknown> = { state, labels };
    if (state === "closed") patch.state_reason = detail;
    else if (cur.state === "closed") patch.state_reason = "reopened";
    return this.native(await this.http.call<any>("PATCH", `${this.base}/issues/${ref.key}`, patch));
  }

  async read(refs: RemoteRef[]) {
    const out = new Map<string, RemoteStatus>();
    for (const r of refs) {
      try {
        const i = await this.http.call<any>("GET", `${this.base}/issues/${r.key}`);
        out.set(r.key, { native: this.native(i), assignee: i.assignees?.[0]?.login ?? i.assignee?.login ?? "" });
      } catch (e) {
        if (!/→ (404|410)/.test((e as Error).message)) throw e;
      }
    }
    return out;
  }

  toNative(_type: ItemType, state: WorkState) {
    if (state === "done") return "closed:completed";
    if (state === "cancelled") return "closed:not_planned";
    return `open:${state}`;
  }

  fromNative(_type: ItemType, native: string): WorkState | undefined {
    if (native === "closed:completed") return "done";
    if (native === "closed:not_planned") return "cancelled";
    const s = native.slice("open:".length);
    return (WORK_ITEM_STATES as readonly string[]).includes(s) ? (s as WorkState) : "todo";
  }
}
