/**
 * The reports: kbx sla (speed, from the recordings). Each writes kb/_reports/<name>.md and .json, ranks
 * its findings on its own scale, and keeps what people decided about them (kbx <report> set).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore } from "@kbx/spec";
import { FINDING_STATUSES, LEVELS, listSessions, readDecisions, reportsDir, slaMarkdown, slaReport, writeDecisions, type FindingStatus, type Level, type SlaReport } from "@kbx/discovery";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { recordConfig } from "./record-cmds.js";

const LEVEL_COLOR: Record<Level, (s: string) => string> = { critical: (s) => pc.bold(pc.red(s)), high: pc.red, medium: pc.yellow, low: pc.dim };

async function readJson<T>(file: string): Promise<T | undefined> {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Builds the SLA report from the recordings and writes kb/_reports/sla.md and sla.json. */
async function buildSla(cfg: ResolvedConfig): Promise<{ report: SlaReport; md: string; json: string; sessions: number }> {
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const all = await listSessions(recordConfig(cfg).dirAbs);
  const sessions = all.flatMap((s) => (s.session ? [{ name: s.name, session: s.session }] : []));
  const dir = reportsDir(cfg.kbAbs);
  const json = path.join(dir, "sla.json");
  const md = path.join(dir, "sla.md");
  const previous = await readJson<SlaReport>(json);
  const decisions = (await readDecisions(cfg.kbAbs)).sla ?? {};
  const report = slaReport({ sessions, nodes, targets: cfg.sla, decisions, previous });
  await mkdir(dir, { recursive: true });
  await writeFile(json, JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(md, slaMarkdown(report), "utf8");
  return { report, md, json, sessions: sessions.length };
}

const rel = (p: string) => path.relative(process.cwd(), p) || ".";

export function registerReportCommands(program: Command) {
  const sla = program
    .command("sla")
    .description("speed report from the recordings: slow API calls and screens, failures, their likely causes and a fix, ranked critical/high/medium/low (a local measurement)")
    .option("--json", "print the report as JSON")
    .option("--all", "list every finding, not only the first 15")
    .action(async (o: { json?: boolean; all?: boolean }) => {
      const cfg = await loadConfig();
      const { report: r, md, sessions } = await buildSla(cfg);
      if (o.json) return void console.log(JSON.stringify(r, null, 2));
      if (!sessions) {
        console.log(pc.yellow("no recordings yet: walk the app with kbx watch --auto, or record a workflow with kbx watch \"<workflow>\""));
        return;
      }
      console.log(pc.dim(`local measurement: ${r.sessions} recording(s) on this machine, ${r.timedSteps} timed step(s); targets API ${r.targets.apiMs} ms, screen ${r.targets.screenMs} ms ("sla" in kbx.config.json)`));
      if (r.withoutTimes) console.log(pc.dim(`${r.withoutTimes} recording(s) made before kbx timed screens count for API times only: record them again for screen times`));
      console.log(`${LEVELS.map((l) => LEVEL_COLOR[l](`${r.counts[l]} ${l}`)).join(" · ")}`);
      const open = r.findings.filter((f) => f.seen && f.status !== "fixed" && f.status !== "ignored");
      for (const f of o.all ? open : open.slice(0, 15)) console.log(`  ${LEVEL_COLOR[f.level](f.level.padEnd(8))} ${pc.bold(f.id)} ${f.title}${f.status === "accepted" ? pc.dim(" (accepted)") : ""}`);
      if (!o.all && open.length > 15) console.log(pc.dim(`  … ${open.length - 15} more (--all)`));
      console.log(`\n${pc.green("✓")} ${rel(md)} ${pc.dim("(causes, suggested fixes and where each was seen; JSON beside it)")}`);
      if (open.length) console.log(pc.dim(`change one: kbx sla set ${open[0]!.id} --status accepted --note "why"   (or --level low)`));
    });

  sla
    .command("set <ids...>")
    .description("keep a decision about findings: their status (open, accepted, fixed, ignored), a level of your own, a note")
    .option("--status <status>", FINDING_STATUSES.join(", "))
    .option("--level <level>", `${LEVELS.join(", ")}, or "measured" to go back to the measured level`)
    .option("--note <text>", "why (shown in the report)")
    .action(async (ids: string[], o: { status?: string; level?: string; note?: string }) => {
      if (!o.status && !o.level && o.note === undefined) throw new Error("say what to keep: --status, --level or --note");
      if (o.status && !(FINDING_STATUSES as readonly string[]).includes(o.status)) throw new Error(`--status is one of ${FINDING_STATUSES.join(", ")} (got "${o.status}")`);
      if (o.level && o.level !== "measured" && !(LEVELS as readonly string[]).includes(o.level)) throw new Error(`--level is one of ${LEVELS.join(", ")} or measured (got "${o.level}")`);
      const cfg = await loadConfig();
      const known = new Set(((await readJson<SlaReport>(path.join(reportsDir(cfg.kbAbs), "sla.json")))?.findings ?? []).map((f) => f.id));
      const unknown = ids.filter((id) => !known.has(id));
      if (unknown.length) throw new Error(`no finding ${unknown.join(", ")} in the last report (kbx sla lists them)`);
      const all = await readDecisions(cfg.kbAbs);
      const mine = (all.sla ??= {});
      for (const id of ids) {
        const d = { ...(mine[id] ?? {}), at: new Date().toISOString() };
        if (o.status) d.status = o.status as FindingStatus;
        if (o.level === "measured") delete d.level;
        else if (o.level) d.level = o.level as Level;
        if (o.note !== undefined) d.note = o.note.slice(0, 500);
        mine[id] = d;
      }
      await writeDecisions(cfg.kbAbs, all);
      const { md } = await buildSla(cfg);
      console.log(`${pc.green("✓")} kept for ${ids.join(", ")}; ${rel(md)} written again`);
    });
}
