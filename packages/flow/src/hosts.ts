import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Git } from "./git.js";

export type HostKind = "github" | "gitlab" | "azure" | "bitbucket" | "git";

export interface PullRequest {
  /** Host-native id: GitHub number, GitLab iid, Azure id, Bitbucket id, or the branch for plain git. */
  id: string;
  url: string;
  title: string;
  state: "open" | "merged" | "closed";
  draft: boolean;
  /** Who approved (logins / names). */
  approvals: string[];
}

export interface OpenPullRequest {
  source: string;
  target: string;
  title: string;
  body: string;
  draft?: boolean;
}

/** A git host's pull/merge-request API. Everything else (branches, commits, pushes) is plain git. */
export interface GitHost {
  kind: HostKind;
  /** e.g. "github owner/repo" */
  label: string;
  /** Whether the host records reviews; plain git does not (approval is the `kbx cr approve` command itself). */
  reviews: boolean;
  open(o: OpenPullRequest): Promise<PullRequest>;
  get(id: string): Promise<PullRequest>;
  find(source: string): Promise<PullRequest | undefined>;
  update(id: string, o: { title?: string; body?: string }): Promise<void>;
}

export interface HostConfig {
  /** "auto" (from the remote URL) or a host kind. */
  kind?: HostKind | "auto";
  /** API base URL, for self-hosted GitHub Enterprise, GitLab, Bitbucket or Azure DevOps Server. */
  apiUrl?: string;
  /** Environment variable holding the token (defaults per host, see TOKEN_ENV). */
  tokenEnv?: string;
  remote?: string;
}

/** Where tokens are read from, per host (first one set wins). Tokens are never written to disk. */
export const TOKEN_ENV: Record<Exclude<HostKind, "git">, string[]> = {
  github: ["GITHUB_TOKEN", "GH_TOKEN"],
  gitlab: ["GITLAB_TOKEN"],
  azure: ["AZURE_DEVOPS_TOKEN", "AZURE_DEVOPS_EXT_PAT"],
  bitbucket: ["BITBUCKET_TOKEN"],
};

export interface RemoteInfo {
  kind: HostKind;
  host: string;
  /** github/bitbucket: owner/workspace; gitlab: namespace path; azure: organization */
  owner: string;
  /** azure only */
  project?: string;
  repo: string;
}

/** Recognise the host from a remote URL (https or ssh). Unknown hosts are plain git. */
export function parseRemote(url: string): RemoteInfo | undefined {
  const u = url.trim().replace(/\.git$/, "").replace(/\/$/, "");
  let host: string;
  let p: string;
  const ssh = u.match(/^(?:ssh:\/\/)?[^@/]+@([^:/]+)(?::\d+)?[:/](.+)$/);
  const http = u.match(/^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+)$/);
  if (http) [, host, p] = http as unknown as [string, string, string];
  else if (ssh) [, host, p] = ssh as unknown as [string, string, string];
  else return undefined;
  host = host.toLowerCase();
  const parts = p.split("/").filter(Boolean);
  if (host === "ssh.dev.azure.com" && parts[0] === "v3" && parts.length >= 4)
    return { kind: "azure", host: "dev.azure.com", owner: parts[1]!, project: parts[2]!, repo: parts[3]! };
  if (host === "dev.azure.com" && parts[2] === "_git") return { kind: "azure", host, owner: parts[0]!, project: parts[1]!, repo: parts[3]! };
  if (host.endsWith(".visualstudio.com") && parts[1] === "_git")
    return { kind: "azure", host, owner: host.split(".")[0]!, project: parts[0]!, repo: parts[2]! };
  if (parts.length < 2) return undefined;
  const repo = parts[parts.length - 1]!;
  const owner = parts.slice(0, -1).join("/");
  if (host === "github.com" || host.startsWith("github.")) return { kind: "github", host, owner, repo };
  if (host === "bitbucket.org") return { kind: "bitbucket", host, owner, repo };
  if (host === "gitlab.com" || host.startsWith("gitlab.")) return { kind: "gitlab", host, owner, repo };
  return { kind: "git", host, owner, repo };
}

export type Fetch = typeof fetch;

export interface CreateHostOptions {
  git: Git;
  config?: HostConfig;
  env?: Record<string, string | undefined>;
  fetch?: Fetch;
  /** Where plain-git review requests are written. */
  workDir: string;
}

/** The host for this repository: from config, else from the remote URL, else plain git. */
export async function createHost(o: CreateHostOptions): Promise<GitHost> {
  const cfg = o.config ?? {};
  const env = o.env ?? process.env;
  const remoteUrl = await o.git.remoteUrl(cfg.remote ?? "origin");
  const info = remoteUrl ? parseRemote(remoteUrl) : undefined;
  const kind: HostKind = cfg.kind && cfg.kind !== "auto" ? cfg.kind : (info?.kind ?? "git");
  if (kind === "git") return new PlainGitHost(o.git, o.workDir);
  if (!info) throw new Error(`flow.host is "${kind}" but the remote URL (${remoteUrl ?? "none"}) could not be parsed`);
  const names = cfg.tokenEnv ? [cfg.tokenEnv] : TOKEN_ENV[kind];
  const token = names.map((n) => env[n]).find(Boolean);
  const basic = kind === "bitbucket" && !token && env.BITBUCKET_USERNAME && env.BITBUCKET_APP_PASSWORD;
  if (!token && !basic)
    throw new Error(
      `no token for ${kind}: set ${names.join(" or ")}${kind === "bitbucket" ? " (or BITBUCKET_USERNAME + BITBUCKET_APP_PASSWORD)" : ""}, or use flow.host "git" to skip the host API`,
    );
  const auth =
    kind === "github" || kind === "bitbucket"
      ? token
        ? `Bearer ${token}`
        : `Basic ${Buffer.from(`${env.BITBUCKET_USERNAME}:${env.BITBUCKET_APP_PASSWORD}`).toString("base64")}`
      : kind === "azure"
        ? `Basic ${Buffer.from(`:${token}`).toString("base64")}`
        : undefined;
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json", "user-agent": "kbx" };
  if (auth) headers.authorization = auth;
  if (kind === "gitlab") headers["private-token"] = token!;
  const api = new Api(o.fetch ?? fetch, headers);
  switch (kind) {
    case "github":
      return new GitHubHost(api, info, cfg.apiUrl ?? (info.host === "github.com" ? "https://api.github.com" : `https://${info.host}/api/v3`));
    case "gitlab":
      return new GitLabHost(api, info, cfg.apiUrl ?? `https://${info.host}/api/v4`);
    case "azure":
      return new AzureHost(api, info, cfg.apiUrl ?? `https://dev.azure.com/${info.owner}`);
    case "bitbucket":
      return new BitbucketHost(api, info, cfg.apiUrl ?? "https://api.bitbucket.org/2.0");
  }
}

class Api {
  constructor(
    private readonly f: Fetch,
    private readonly headers: Record<string, string>,
  ) {}

  async call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await this.f(url, { method, headers: this.headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${url.replace(/\?.*/, "")} → ${res.status}: ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

// ---------------------------------------------------------------------------- GitHub

class GitHubHost implements GitHost {
  kind = "github" as const;
  reviews = true;
  label: string;
  private base: string;
  constructor(
    private api: Api,
    private info: RemoteInfo,
    apiUrl: string,
  ) {
    this.label = `github ${info.owner}/${info.repo}`;
    this.base = `${apiUrl}/repos/${info.owner}/${info.repo}`;
  }
  private async pr(raw: any): Promise<PullRequest> {
    const reviews: any[] = await this.api.call("GET", `${this.base}/pulls/${raw.number}/reviews?per_page=100`);
    const last = new Map<string, string>();
    for (const r of reviews) if (r.user?.login && r.state !== "COMMENTED") last.set(r.user.login, r.state);
    return {
      id: String(raw.number),
      url: raw.html_url,
      title: raw.title,
      state: raw.merged_at ? "merged" : raw.state === "closed" ? "closed" : "open",
      draft: !!raw.draft,
      approvals: [...last].filter(([, s]) => s === "APPROVED").map(([u]) => u).sort(),
    };
  }
  async open(o: OpenPullRequest) {
    return this.pr(await this.api.call("POST", `${this.base}/pulls`, { title: o.title, head: o.source, base: o.target, body: o.body, draft: !!o.draft }));
  }
  async get(id: string) {
    return this.pr(await this.api.call("GET", `${this.base}/pulls/${id}`));
  }
  async find(source: string) {
    const list: any[] = await this.api.call("GET", `${this.base}/pulls?state=all&head=${encodeURIComponent(`${this.info.owner.split("/")[0]}:${source}`)}`);
    return list[0] ? this.pr(list[0]) : undefined;
  }
  async update(id: string, o: { title?: string; body?: string }) {
    await this.api.call("PATCH", `${this.base}/pulls/${id}`, o);
  }
}

// ---------------------------------------------------------------------------- GitLab

class GitLabHost implements GitHost {
  kind = "gitlab" as const;
  reviews = true;
  label: string;
  private base: string;
  constructor(
    private api: Api,
    info: RemoteInfo,
    apiUrl: string,
  ) {
    this.label = `gitlab ${info.owner}/${info.repo}`;
    this.base = `${apiUrl}/projects/${encodeURIComponent(`${info.owner}/${info.repo}`)}`;
  }
  private async mr(raw: any): Promise<PullRequest> {
    const ap: any = await this.api.call("GET", `${this.base}/merge_requests/${raw.iid}/approvals`);
    return {
      id: String(raw.iid),
      url: raw.web_url,
      title: raw.title,
      state: raw.state === "merged" ? "merged" : raw.state === "closed" || raw.state === "locked" ? "closed" : "open",
      draft: !!(raw.draft ?? raw.work_in_progress),
      approvals: (ap?.approved_by ?? []).map((a: any) => a.user?.username).filter(Boolean).sort(),
    };
  }
  async open(o: OpenPullRequest) {
    return this.mr(
      await this.api.call("POST", `${this.base}/merge_requests`, {
        source_branch: o.source,
        target_branch: o.target,
        title: o.draft ? `Draft: ${o.title}` : o.title,
        description: o.body,
        remove_source_branch: true,
      }),
    );
  }
  async get(id: string) {
    return this.mr(await this.api.call("GET", `${this.base}/merge_requests/${id}`));
  }
  async find(source: string) {
    const list: any[] = await this.api.call("GET", `${this.base}/merge_requests?state=all&source_branch=${encodeURIComponent(source)}`);
    return list[0] ? this.mr(list[0]) : undefined;
  }
  async update(id: string, o: { title?: string; body?: string }) {
    await this.api.call("PUT", `${this.base}/merge_requests/${id}`, { title: o.title, description: o.body });
  }
}

// ---------------------------------------------------------------------------- Azure DevOps

/** Azure limits PR descriptions to 4000 characters. */
const AZURE_MAX = 4000;
const azureBody = (s: string) => (s.length <= AZURE_MAX ? s : `${s.slice(0, AZURE_MAX - 60)}\n\n_(truncated: see the CR page in the KB)_`);

class AzureHost implements GitHost {
  kind = "azure" as const;
  reviews = true;
  label: string;
  private base: string;
  private web: string;
  constructor(
    private api: Api,
    info: RemoteInfo,
    apiUrl: string,
  ) {
    this.label = `azure ${info.owner}/${info.project}/${info.repo}`;
    this.base = `${apiUrl}/${encodeURIComponent(info.project!)}/_apis/git/repositories/${encodeURIComponent(info.repo)}/pullrequests`;
    this.web = `https://dev.azure.com/${info.owner}/${encodeURIComponent(info.project!)}/_git/${encodeURIComponent(info.repo)}/pullrequest`;
  }
  private pr(raw: any): PullRequest {
    return {
      id: String(raw.pullRequestId),
      url: `${this.web}/${raw.pullRequestId}`,
      title: raw.title,
      state: raw.status === "completed" ? "merged" : raw.status === "abandoned" ? "closed" : "open",
      draft: !!raw.isDraft,
      // vote 10 = approved, 5 = approved with suggestions
      approvals: (raw.reviewers ?? []).filter((r: any) => r.vote >= 5).map((r: any) => r.uniqueName ?? r.displayName).sort(),
    };
  }
  async open(o: OpenPullRequest) {
    return this.pr(
      await this.api.call("POST", `${this.base}?api-version=7.1`, {
        sourceRefName: `refs/heads/${o.source}`,
        targetRefName: `refs/heads/${o.target}`,
        title: o.title,
        description: azureBody(o.body),
        isDraft: !!o.draft,
      }),
    );
  }
  async get(id: string) {
    return this.pr(await this.api.call("GET", `${this.base}/${id}?api-version=7.1`));
  }
  async find(source: string) {
    const r: any = await this.api.call(
      "GET",
      `${this.base}?searchCriteria.sourceRefName=${encodeURIComponent(`refs/heads/${source}`)}&searchCriteria.status=all&api-version=7.1`,
    );
    return r?.value?.[0] ? this.pr(r.value[0]) : undefined;
  }
  async update(id: string, o: { title?: string; body?: string }) {
    await this.api.call("PATCH", `${this.base}/${id}?api-version=7.1`, { title: o.title, description: o.body === undefined ? undefined : azureBody(o.body) });
  }
}

// ---------------------------------------------------------------------------- Bitbucket Cloud

class BitbucketHost implements GitHost {
  kind = "bitbucket" as const;
  reviews = true;
  label: string;
  private base: string;
  constructor(
    private api: Api,
    info: RemoteInfo,
    apiUrl: string,
  ) {
    this.label = `bitbucket ${info.owner}/${info.repo}`;
    this.base = `${apiUrl}/repositories/${info.owner}/${info.repo}/pullrequests`;
  }
  private pr(raw: any): PullRequest {
    return {
      id: String(raw.id),
      url: raw.links?.html?.href ?? "",
      title: raw.title,
      state: raw.state === "MERGED" ? "merged" : raw.state === "OPEN" ? "open" : "closed",
      draft: !!raw.draft,
      approvals: (raw.participants ?? []).filter((p: any) => p.approved).map((p: any) => p.user?.nickname ?? p.user?.display_name).filter(Boolean).sort(),
    };
  }
  async open(o: OpenPullRequest) {
    return this.pr(
      await this.api.call("POST", this.base, {
        title: o.title,
        description: o.body,
        source: { branch: { name: o.source } },
        destination: { branch: { name: o.target } },
        close_source_branch: true,
        draft: !!o.draft,
      }),
    );
  }
  async get(id: string) {
    return this.pr(await this.api.call("GET", `${this.base}/${id}`));
  }
  async find(source: string) {
    const q = encodeURIComponent(`source.branch.name="${source.replace(/"/g, "")}"`);
    const r: any = await this.api.call("GET", `${this.base}?q=${q}&state=OPEN&state=MERGED&state=DECLINED`);
    return r?.values?.[0] ? this.pr(r.values[0]) : undefined;
  }
  async update(id: string, o: { title?: string; body?: string }) {
    await this.api.call("PUT", `${this.base}/${id}`, { title: o.title, description: o.body });
  }
}

// ---------------------------------------------------------------------------- plain git

/**
 * No host API: the "pull request" is a review file under the work dir, and merged means
 * the branch is contained in its target. Approval is recorded by `kbx cr approve --by`.
 */
export class PlainGitHost implements GitHost {
  kind = "git" as const;
  reviews = false;
  label = "plain git (no host API)";
  constructor(
    private git: Git,
    private workDir: string,
  ) {}
  private file(source: string) {
    return path.join(this.workDir, "flow", "reviews", `${source.replace(/[^\w.-]+/g, "_")}.json`);
  }
  async open(o: OpenPullRequest): Promise<PullRequest> {
    const file = this.file(o.source);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(o, null, 2) + "\n", "utf8");
    await writeFile(file.replace(/\.json$/, ".md"), `# ${o.title}\n\n\`${o.source}\` → \`${o.target}\`\n\n${o.body}\n`, "utf8");
    return this.get(o.source);
  }
  async get(id: string): Promise<PullRequest> {
    const o = JSON.parse(await readFile(this.file(id), "utf8")) as OpenPullRequest;
    const merged = (await this.git.branchExists(o.target)) && (await this.git.branchExists(o.source)) && (await this.git.isAncestor(o.source, o.target));
    return { id, url: this.file(id).replace(/\.json$/, ".md"), title: o.title, state: merged ? "merged" : "open", draft: !!o.draft, approvals: [] };
  }
  async find(source: string) {
    try {
      return await this.get(source);
    } catch {
      return undefined;
    }
  }
  async update(id: string, o: { title?: string; body?: string }) {
    const cur = JSON.parse(await readFile(this.file(id), "utf8")) as OpenPullRequest;
    await this.open({ ...cur, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) });
  }
}
