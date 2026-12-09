/**
 * What identifies a run, for debugging later: kbx's version and the commit it was built from, the
 * step versions, and a one-line record of every command in .kbx/runs.jsonl.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SPEC_VERSION, STEP_VERSIONS } from "@kbx/spec";

export const KBX_VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

let commit: string | null | undefined;
/** The git commit kbx was built from (an install from a clone), or null when it is not a git checkout. */
export function installCommit(): string | null {
  if (commit !== undefined) return commit;
  const root = path.resolve(fileURLToPath(new URL("../../../", import.meta.url)));
  try {
    const head = execFileSync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }).trim();
    const dirty = execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=no"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    commit = head ? `${head}${dirty ? "+changes" : ""}` : null;
  } catch {
    commit = null;
  }
  return commit;
}

/** `kbx 0.2.0 (83df7d2)`, for headers and `kbx version`. */
export function versionLine(): string {
  const c = installCommit();
  return `kbx ${KBX_VERSION}${c ? ` (${c})` : ""}`;
}

/** The lines `kbx version` prints and every debug log starts with. */
export function versionReport(): string[] {
  const width = Math.max(...Object.keys(STEP_VERSIONS).map((k) => k.length));
  return [
    versionLine(),
    `node ${process.version} | ${process.platform} ${process.arch} | KB format ${SPEC_VERSION}`,
    "steps:",
    ...Object.entries(STEP_VERSIONS).map(([k, v]) => `  ${k.padEnd(width)}  ${v}`),
  ];
}

/** One JSON line per command in <workDir>/runs.jsonl: when, what, which kbx, how long, how it ended. */
export function recordRuns(workAbs: string, command: string, args: string[]): void {
  const started = Date.now();
  process.on("exit", (code) => {
    try {
      mkdirSync(workAbs, { recursive: true });
      const entry = {
        at: new Date(started).toISOString(),
        command,
        args,
        kbx: KBX_VERSION,
        commit: installCommit(),
        ms: Date.now() - started,
        exit: process.exitCode ?? code,
        ...(process.env.KBX_DEBUG_FILE ? { debugLog: path.relative(workAbs, process.env.KBX_DEBUG_FILE) } : {}),
      };
      appendFileSync(path.join(workAbs, "runs.jsonl"), JSON.stringify(entry) + "\n");
    } catch {
      /* history is a help, never a failure */
    }
  });
}
