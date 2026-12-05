import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

/**
 * Resolve a path the builder asked for. It must stay inside the repository (symlinks included)
 * and outside protected folders (the KB, .git, the work dir, dependencies).
 */
export function safePath(root: string, rel: string, deny: string[]): string {
  if (!rel || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) throw new Error(`path must be relative to the repository: ${rel}`);
  const abs = path.resolve(root, rel);
  const inside = (p: string, base: string) => {
    const r = path.relative(base, p);
    return r === "" || (!r.startsWith("..") && !path.isAbsolute(r));
  };
  const realRoot = realpathSync(root);
  // the deepest existing ancestor must also resolve inside the repository
  let probe = abs;
  while (!existsSync(probe)) probe = path.dirname(probe);
  const real = path.join(realpathSync(probe), path.relative(probe, abs));
  if (!inside(abs, root) || !inside(real, realRoot)) throw new Error(`path escapes the repository: ${rel}`);
  const r = path.relative(root, abs).replace(/\\/g, "/");
  for (const d of deny) {
    const dd = d.replace(/\\/g, "/").replace(/\/$/, "");
    if (dd && (r === dd || r.startsWith(`${dd}/`))) throw new Error(`${rel} is protected (${dd})`);
  }
  return abs;
}

export interface CommandResult {
  code: number;
  output: string;
  timedOut: boolean;
}

/** Run a configured command through the shell; output is interleaved and kept to the last `keep` characters. */
export function runShell(command: string, cwd: string, o: { timeoutMs?: number; keep?: number; env?: NodeJS.ProcessEnv } = {}): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== "win32", env: { ...process.env, CI: "1", ...o.env } });
    let out = "";
    const keep = o.keep ?? 6000;
    const add = (b: Buffer) => {
      out += b.toString();
      if (out.length > keep * 2) out = out.slice(-keep);
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, o.timeoutMs ?? 10 * 60_000);
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, output: out.slice(-keep), timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: 127, output: String(e), timedOut });
    });
  });
}

export function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    else process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}
