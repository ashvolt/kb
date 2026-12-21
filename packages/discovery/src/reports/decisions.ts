/**
 * What people decided about report findings (SLA, technical debt, security): a status and a level of
 * their own, kept in kb/_reports/decisions.json across runs, keyed by the finding's id. A finding's id
 * comes from what it is about, so a rerun finds the same finding and keeps the decision.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const LEVELS = ["critical", "high", "medium", "low"] as const;
export type Level = (typeof LEVELS)[number];
export const FINDING_STATUSES = ["open", "accepted", "fixed", "ignored"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export interface Decision {
  status?: FindingStatus;
  /** The level a person gave it, instead of the measured one. */
  level?: Level;
  note?: string;
  by?: string;
  at: string;
}

export type ReportName = "sla" | "debt" | "security";
export type Decisions = Partial<Record<ReportName, Record<string, Decision>>>;

export const REPORTS_DIR = "_reports";
export const DECISIONS_FILE = "decisions.json";

export const reportsDir = (kbAbs: string) => path.join(kbAbs, REPORTS_DIR);

/** A stable id from what a finding is about: `SLA-3f2a9c1b`. */
export function findingId(prefix: string, key: string): string {
  return `${prefix}-${createHash("sha1").update(key).digest("hex").slice(0, 8)}`;
}

export async function readDecisions(kbAbs: string): Promise<Decisions> {
  const file = path.join(reportsDir(kbAbs), DECISIONS_FILE);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(await readFile(file, "utf8")) as Decisions;
  } catch (e) {
    throw new Error(`${path.join("kb", REPORTS_DIR, DECISIONS_FILE)} is not valid JSON (${(e as Error).message}): fix or delete it`);
  }
}

export async function writeDecisions(kbAbs: string, d: Decisions): Promise<void> {
  await mkdir(reportsDir(kbAbs), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Object.fromEntries(Object.entries(v ?? {}).sort(([a], [b]) => a.localeCompare(b)))]));
  await writeFile(path.join(reportsDir(kbAbs), DECISIONS_FILE), JSON.stringify(sorted, null, 2) + "\n", "utf8");
}

export const rankOf = (l: Level) => LEVELS.indexOf(l);
