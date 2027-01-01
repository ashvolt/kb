/**
 * Which code the KB's facts were read from: `kb/_meta/pin.json`.
 *
 * Written each time a step that reads code (static, services, modules) has run: the app's git commit,
 * whether its working tree had uncommitted changes, and a fingerprint of every file a live page cites as
 * evidence. No date, so a rerun on unchanged code leaves it byte-identical.
 *
 * `driftOf` compares the pin with the files as they are now: which cited files changed or are gone, and
 * which pages cite them. That is what "facts as of commit X" on a page or a pack rests on.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { KbNode } from "./schema.js";

export const PIN_FILE = "_meta/pin.json";

export interface AppPin {
  kbxPin: 1;
  /** The app repository's HEAD when the code was read (absent outside git). */
  commit?: string;
  /** The working tree had changes not committed: the facts are from those, not from the commit alone. */
  dirty?: boolean;
  /** Fingerprint (SHA-1 of the text with LF line ends, 12 hex) of each cited file, by path in the repo. "missing" when it could not be read. */
  files: Record<string, string>;
}

export interface Drift {
  /** No pin yet: the code was never read, or by a kbx before this one. */
  noPin: boolean;
  /** The pin's commit and the commit now (undefined outside git). */
  pinned?: string;
  head?: string;
  /** Cited files whose content differs from the pin. */
  changed: string[];
  /** Cited files gone since the pin. */
  missing: string[];
  /** Live pages that cite a changed or missing file. */
  nodes: string[];
}

const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";
const fileOf = (ref: string) => ref.replace(/#.*$/, "").replace(/\\/g, "/");

/** The repository files the live pages cite as code evidence. */
export function citedFiles(nodes: KbNode[]): string[] {
  const out = new Set<string>();
  for (const n of nodes) if (live(n)) for (const e of n.fm.evidence.code ?? []) if (e && !/^[a-z]+:\/\//i.test(e)) out.add(fileOf(e));
  return [...out].sort();
}

/** Fingerprints of files now: SHA-1 of their text with LF line ends, 12 hex; "missing" when unreadable. */
export async function filePrints(repo: string, files: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const f of files) {
    const abs = path.resolve(repo, f);
    if (path.relative(repo, abs).startsWith("..")) continue;
    out[f] = await readFile(abs, "utf8").then(
      (t) => createHash("sha1").update(t.replace(/\r\n/g, "\n")).digest("hex").slice(0, 12),
      () => "missing",
    );
  }
  return out;
}

/**
 * The app repository's HEAD (undefined outside git), and whether one of `files` differs from it: changed,
 * or not committed at all. Other files (the KB itself, when it lives in the app's repository) do not count.
 */
export function gitState(repo: string, files: string[] = []): { commit?: string; dirty?: boolean } {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: repo, encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const head = git("rev-parse", "HEAD");
  if (head.status !== 0) return {};
  const top = git("rev-parse", "--show-toplevel").stdout.trim();
  const st = git("status", "--porcelain", "--untracked-files=all", "--no-renames");
  if (st.status !== 0 || !top) return { commit: head.stdout.trim() };
  const want = new Set(files.map((f) => path.relative(top, path.resolve(repo, f)).replace(/\\/g, "/")));
  const dirty = st.stdout.split("\n").some((l) => l.length > 3 && want.has(l.slice(3).trim().replace(/^"|"$/g, "")));
  return { commit: head.stdout.trim(), ...(dirty ? { dirty: true } : {}) };
}

export async function makePin(nodes: KbNode[], repo: string): Promise<AppPin> {
  const files = citedFiles(nodes);
  const g = gitState(repo, files);
  return { kbxPin: 1, ...(g.commit ? { commit: g.commit } : {}), ...(g.dirty ? { dirty: true } : {}), files: await filePrints(repo, files) };
}

export async function readPin(kbRoot: string): Promise<AppPin | undefined> {
  try {
    const j = JSON.parse(await readFile(path.join(kbRoot, PIN_FILE), "utf8")) as AppPin;
    return j && j.kbxPin === 1 && j.files && typeof j.files === "object" ? j : undefined;
  } catch {
    return undefined;
  }
}

/** Writes the pin when it changed; true when written. */
export async function writePin(kbRoot: string, pin: AppPin): Promise<boolean> {
  const file = path.join(kbRoot, PIN_FILE);
  const sorted: AppPin = { kbxPin: 1, ...(pin.commit ? { commit: pin.commit } : {}), ...(pin.dirty ? { dirty: true } : {}), files: Object.fromEntries(Object.entries(pin.files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) };
  const text = JSON.stringify(sorted, null, 2) + "\n";
  if (existsSync(file) && (await readFile(file, "utf8")) === text) return false;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text, "utf8");
  return true;
}

/** What changed in the code since the pin, and which live pages it touches. */
export async function driftOf(pin: AppPin | undefined, nodes: KbNode[], repo: string): Promise<Drift> {
  const head = gitState(repo).commit;
  if (!pin) return { noPin: true, head, changed: [], missing: [], nodes: [] };
  const now = await filePrints(repo, Object.keys(pin.files));
  const changed: string[] = [];
  const missing: string[] = [];
  for (const [f, h] of Object.entries(pin.files)) {
    const cur = now[f];
    if (cur === h) continue;
    if (cur === "missing" || cur === undefined) {
      if (h !== "missing") missing.push(f);
    } else changed.push(f);
  }
  const touched = new Set([...changed, ...missing]);
  const ids = nodes.filter((n) => live(n) && (n.fm.evidence.code ?? []).some((e) => touched.has(fileOf(e)))).map((n) => n.fm.id);
  return { noPin: false, pinned: pin.commit, head, changed: changed.sort(), missing: missing.sort(), nodes: ids.sort() };
}

/** "commit abc1234", "commit abc1234 with changes not committed", or undefined without a pin or git. */
export function pinLabel(pin: AppPin | undefined): string | undefined {
  if (!pin?.commit) return pin ? "code not in git" : undefined;
  return `commit ${pin.commit.slice(0, 10)}${pin.dirty ? " with changes not committed" : ""}`;
}
