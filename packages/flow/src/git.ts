import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export class GitError extends Error {
  constructor(
    readonly args: string[],
    readonly stderr: string,
  ) {
    super(`git ${args.join(" ")}: ${stderr.trim().split("\n").slice(-3).join(" ")}`);
  }
}

/** Thin wrapper over the git CLI (works with every host, including plain git). */
export class Git {
  constructor(readonly cwd: string) {}

  async run(args: string[]): Promise<string> {
    try {
      const { stdout } = await exec("git", ["-c", "core.quotepath=off", ...args], { cwd: this.cwd, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
      return stdout;
    } catch (e) {
      const err = e as { stderr?: string; message: string };
      throw new GitError(args, err.stderr || err.message);
    }
  }

  async tryRun(args: string[]): Promise<string | undefined> {
    try {
      return await this.run(args);
    } catch {
      return undefined;
    }
  }

  async root(): Promise<string> {
    return path.resolve((await this.run(["rev-parse", "--show-toplevel"])).trim());
  }

  async currentBranch(): Promise<string> {
    return (await this.run(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  }

  async revParse(rev: string): Promise<string> {
    return (await this.run(["rev-parse", "--verify", `${rev}^{commit}`])).trim();
  }

  async branchExists(branch: string): Promise<boolean> {
    return (await this.tryRun(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])) !== undefined;
  }

  async createBranch(branch: string, from = "HEAD"): Promise<void> {
    await this.run(["switch", "-c", branch, from]);
  }

  async switch(branch: string): Promise<void> {
    await this.run(["switch", branch]);
  }

  async mergeBase(a: string, b: string): Promise<string> {
    return (await this.run(["merge-base", a, b])).trim();
  }

  async isAncestor(a: string, b: string): Promise<boolean> {
    return (await this.tryRun(["merge-base", "--is-ancestor", a, b])) !== undefined;
  }

  /** Paths (relative to the repo root) with uncommitted changes, optionally limited to some paths. */
  async dirty(paths: string[] = []): Promise<string[]> {
    const out = await this.run(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", ...paths]);
    return out
      .split("\0")
      .filter(Boolean)
      .map((l) => l.slice(3));
  }

  /** Stage and commit the given paths. Returns the new commit, or undefined when nothing changed. */
  async commit(message: string, paths: string[]): Promise<string | undefined> {
    await this.run(["add", "-A", "--", ...paths]);
    const staged = await this.run(["diff", "--cached", "--name-only", "--", ...paths]);
    if (!staged.trim()) return undefined;
    await this.run(["commit", "-q", "-m", message, "--", ...paths]);
    return (await this.run(["rev-parse", "HEAD"])).trim();
  }

  /** Whether git ignores a path (then the KB cannot be versioned and the flow cannot work). */
  async isIgnored(p: string): Promise<boolean> {
    return (await this.tryRun(["check-ignore", "-q", "--no-index", p || "."])) !== undefined;
  }

  async remoteUrl(remote = "origin"): Promise<string | undefined> {
    return (await this.tryRun(["remote", "get-url", remote]))?.trim() || undefined;
  }

  async push(branch: string, remote = "origin"): Promise<void> {
    await this.run(["push", "-u", remote, branch]);
  }

  /** The default branch: origin/HEAD, else main/master if present, else the current branch. */
  async defaultBranch(remote = "origin"): Promise<string> {
    const head = (await this.tryRun(["symbolic-ref", "--quiet", `refs/remotes/${remote}/HEAD`]))?.trim();
    if (head) return head.replace(`refs/remotes/${remote}/`, "");
    for (const b of ["main", "master", "trunk", "develop"]) if (await this.branchExists(b)) return b;
    return this.currentBranch();
  }

  /** Files under `dir` at `rev` (paths relative to the repo root). */
  async listFiles(rev: string, dir: string): Promise<string[]> {
    const out = await this.run(["ls-tree", "-r", "-z", "--name-only", rev, "--", dir || "."]);
    return out.split("\0").filter(Boolean);
  }

  /** Read many files at one revision with a single `git cat-file --batch` process. */
  async readFiles(rev: string, files: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!files.length) return out;
    const proc = spawn("git", ["cat-file", "--batch"], { cwd: this.cwd, windowsHide: true });
    const chunks: Buffer[] = [];
    const err: Buffer[] = [];
    proc.stdout.on("data", (c: Buffer) => chunks.push(c));
    proc.stderr.on("data", (c: Buffer) => err.push(c));
    const done = new Promise<number>((resolve, reject) => {
      proc.on("error", reject);
      proc.on("close", (code) => resolve(code ?? 0));
    });
    proc.stdin.end(files.map((f) => `${rev}:${f}\n`).join(""));
    const code = await done;
    if (code !== 0) throw new GitError(["cat-file", "--batch"], Buffer.concat(err).toString());
    const buf = Buffer.concat(chunks);
    let pos = 0;
    for (const f of files) {
      const nl = buf.indexOf(10, pos);
      const header = buf.subarray(pos, nl).toString();
      pos = nl + 1;
      if (header.endsWith(" missing")) continue;
      const size = Number(header.split(" ")[2]);
      out.set(f, buf.subarray(pos, pos + size).toString("utf8"));
      pos += size + 1;
    }
    return out;
  }
}
