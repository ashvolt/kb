/**
 * The reports in the studio: speed (kb/_reports/sla.json), technical debt (kb/_reports/debt.json) and security.
 * The full security report lives on the machine that ran kbx security (.kbx/reports): the studio shows it only
 * in local mode; a shared studio shows its counts (kb/_reports/security-summary.json), or the report a person
 * chose to share into the KB (kbx security --share). Decisions (status, level, note) are kept in
 * kb/_reports/decisions.json by finding id, as `kbx <report> set` keeps them; the next run of the report uses them.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const REPORT_NAMES = ["sla", "debt", "security"] as const;
export type ReportName = (typeof REPORT_NAMES)[number];
export const LEVELS = ["critical", "high", "medium", "low"] as const;
export const STATUSES = ["open", "accepted", "fixed", "ignored"] as const;

export const REPORT_TITLES: Record<ReportName, string> = { sla: "Speed", debt: "Technical debt", security: "Security" };

type Finding = Record<string, unknown> & { id: string; level?: string; measured?: string; status?: string; note?: string; seen?: boolean };
interface Decision {
  status?: string;
  level?: string;
  note?: string;
  by?: string;
  at: string;
}

export interface ReportView {
  name: ReportName;
  title: string;
  /** False: no such report yet (the command to run says how). */
  exists: boolean;
  generatedAt?: string;
  /** Where the findings come from; "summary": counts only. */
  source: "kb" | "local" | "shared" | "summary";
  findings: Finding[];
  counts: Record<string, number>;
  command: string;
  note?: string;
}

async function json<T>(file: string): Promise<T | undefined> {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

const decisionsFile = (kbRoot: string) => path.join(kbRoot, "_reports", "decisions.json");

function countsOf(fs: Finding[]): Record<string, number> {
  const c: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of fs) if (f.level && f.level in c && f.seen !== false && f.status !== "fixed" && f.status !== "ignored") c[f.level]!++;
  return c;
}

/** A report as the studio shows it. `securityDir` is .kbx/reports, given only in local mode. */
export async function readReport(kbRoot: string, name: ReportName, securityDir?: string): Promise<ReportView> {
  const command = name === "sla" ? "kbx sla" : name === "debt" ? "kbx debt" : "kbx security";
  const base = { name, title: REPORT_TITLES[name], command };
  let r: { generatedAt?: string; findings?: Finding[] } | undefined;
  let source: ReportView["source"] = "kb";
  if (name === "security") {
    r = securityDir ? await json(path.join(securityDir, "security.json")) : undefined;
    source = "local";
    if (!r) {
      r = await json(path.join(kbRoot, "_reports", "security.json"));
      source = "shared";
    }
    if (!r) {
      const s = await json<{ generatedAt?: string; counts?: Record<string, number> }>(path.join(kbRoot, "_reports", "security-summary.json"));
      if (!s?.counts) return { ...base, exists: false, source: "summary", findings: [], counts: {} };
      return {
        ...base,
        exists: true,
        generatedAt: s.generatedAt,
        source: "summary",
        findings: [],
        counts: s.counts,
        note: securityDir ? "Only the counts are in the KB. Run kbx security on this machine to see where they are." : "This studio is shared: where the signs of risk are stays on the machine that ran kbx security. Open the studio there (kbx studio, without --host) to see them.",
      };
    }
  } else r = await json(path.join(kbRoot, "_reports", `${name}.json`));
  if (!r || !Array.isArray(r.findings)) return { ...base, exists: false, source, findings: [], counts: {} };
  // decisions made since the report ran
  const d = ((await json<Record<string, Record<string, Decision>>>(decisionsFile(kbRoot))) ?? {})[name] ?? {};
  const findings = r.findings.map((f) => {
    const x = d[f.id];
    return x ? { ...f, ...(x.status ? { status: x.status } : {}), ...(x.level ? { level: x.level } : { level: f.measured ?? f.level }), ...(x.note !== undefined ? { note: x.note } : {}) } : f;
  });
  return { ...base, exists: true, generatedAt: r.generatedAt, source, findings, counts: countsOf(findings) };
}

export async function reportsOverview(kbRoot: string, securityDir?: string) {
  return Promise.all(REPORT_NAMES.map(async (n) => {
    const r = await readReport(kbRoot, n, securityDir);
    return { name: n, title: r.title, exists: r.exists, counts: r.counts, generatedAt: r.generatedAt, source: r.source };
  }));
}

/** Keep a decision about findings; level "measured" (or null) gives the report's own level back. */
export async function setDecision(kbRoot: string, name: ReportName, ids: string[], change: { status?: string; level?: string | null; note?: string }, by?: string): Promise<void> {
  if (change.status !== undefined && !(STATUSES as readonly string[]).includes(change.status)) throw new Error(`status: one of ${STATUSES.join(", ")}`);
  if (change.level && change.level !== "measured" && !(LEVELS as readonly string[]).includes(change.level)) throw new Error(`level: one of ${LEVELS.join(", ")}, or measured`);
  if (!ids.length || ids.some((id) => !/^[A-Z]+-[0-9a-f]{8}$/.test(id))) throw new Error("ids: finding ids such as SLA-3f2a9c1b");
  const file = decisionsFile(kbRoot);
  const all = (await json<Record<string, Record<string, Decision>>>(file)) ?? {};
  const mine = (all[name] ??= {});
  const at = new Date().toISOString();
  for (const id of ids) {
    const cur: Decision = { ...(mine[id] ?? { at }) };
    if (change.status !== undefined) cur.status = change.status;
    if (change.level === "measured" || change.level === null) delete cur.level;
    else if (change.level) cur.level = change.level;
    if (change.note !== undefined) {
      if (change.note.trim()) cur.note = change.note.trim().slice(0, 2000);
      else delete cur.note;
    }
    if (by) cur.by = by;
    cur.at = at;
    mine[id] = cur;
  }
  await mkdir(path.dirname(file), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, Object.fromEntries(Object.entries(v ?? {}).sort(([a], [b]) => a.localeCompare(b)))]));
  await writeFile(file, JSON.stringify(sorted, null, 2) + "\n", "utf8");
}
