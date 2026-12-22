import { AzureTracker, type AzureConfig } from "./azure.js";
import { GitHubIssuesTracker, type GitHubIssuesConfig } from "./github.js";
import { Http, basic } from "./http.js";
import { JiraTracker, type JiraConfig } from "./jira.js";
import { LinearTracker, type LinearConfig } from "./linear.js";
import type { TrackerFetch, Tracker, TrackerKind } from "./types.js";

export * from "./types.js";
export * from "./markup.js";
export * from "./render.js";
export * from "./states.js";
export * from "./sync.js";
export * from "./confluence.js";
export { Http } from "./http.js";
export { JiraTracker, type JiraConfig } from "./jira.js";
export { AzureTracker, type AzureConfig, type AzureProcess } from "./azure.js";
export { LinearTracker, type LinearConfig } from "./linear.js";
export { GitHubIssuesTracker, type GitHubIssuesConfig } from "./github.js";

export type TrackerConfig =
  | ({ kind: "jira"; tokenEnv?: string; userEnv?: string } & JiraConfig)
  | ({ kind: "azure"; tokenEnv?: string } & AzureConfig)
  | ({ kind: "linear"; tokenEnv?: string } & LinearConfig)
  | ({ kind: "github"; tokenEnv?: string } & GitHubIssuesConfig);

/** Where credentials are read from (first one set wins). They are never written to disk. */
export const TRACKER_TOKEN_ENV: Record<TrackerKind, string[]> = {
  jira: ["JIRA_API_TOKEN", "JIRA_TOKEN"],
  azure: ["AZURE_DEVOPS_TOKEN", "AZURE_DEVOPS_EXT_PAT"],
  linear: ["LINEAR_API_KEY"],
  github: ["GITHUB_TOKEN", "GH_TOKEN"],
};

export interface CreateTrackerOptions {
  config: TrackerConfig;
  env?: Record<string, string | undefined>;
  fetch?: TrackerFetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createTracker(o: CreateTrackerOptions): Tracker {
  const env = o.env ?? process.env;
  const c = o.config;
  const names = c.tokenEnv ? [c.tokenEnv] : TRACKER_TOKEN_ENV[c.kind];
  const token = names.map((n) => env[n]).find(Boolean);
  if (!token) throw new Error(`${c.kind}: set ${names.join(" or ")} (a token for the tracker; kbx never stores it)`);
  const http = (headers: Record<string, string>) => new Http(o.fetch ?? fetch, { Accept: "application/json", ...headers }, o.sleep);
  switch (c.kind) {
    case "jira": {
      // Jira Cloud: e-mail + API token (basic). Server/Data Center: personal access token (bearer).
      const user = env[c.userEnv ?? "JIRA_EMAIL"];
      return new JiraTracker(http({ Authorization: user ? basic(user, token) : `Bearer ${token}` }), c);
    }
    case "azure":
      return new AzureTracker(http({ Authorization: basic("", token) }), c);
    case "linear":
      return new LinearTracker(http({ Authorization: token.startsWith("lin_api_") ? token : `Bearer ${token}` }), c);
    case "github":
      return new GitHubIssuesTracker(http({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }), c);
  }
}
export { buildExport, exportHtml, cleanMarkdown, linkTarget, plain, unescapeMd, type ExportDoc, type ExportChapter, type ExportSource, type Drawn } from "./document.js";
export { exportDocx, zip } from "./docx.js";
