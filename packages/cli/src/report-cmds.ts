/**
 * The reports: kbx sla (speed, from the recordings) and kbx debt (technical debt, from the code). Each
 * writes kb/_reports/<name>.md and .json, ranks its findings on its own scale, and keeps what people
 * decided about them (kbx <report> set).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore } from "@kbx/spec";
import { FINDING_STATUSES, LEVELS, debtMarkdown, debtReport, listSessions, readDecisions, reportsDir, slaMarkdown, slaReport, writeDecisions, type DebtReport, type FindingStatus, type Level, type ReportName, type SlaReport } from "@kbx/discovery";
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

const rel = (p: string) => path.relative(process.cwd(), p) || ".";
const filesOf = (cfg: ResolvedConfig, name: ReportName) => ({ json: path.join(reportsDir(cfg.kbAbs), `${name}.json`), md: path.join(reportsDir(cfg.kbAbs), `${name}.md`) });

async function writeReport(cfg: ResolvedConfig, name: ReportName, report: unknown, md: string) {
  const f = filesOf(cfg, name);
  await mkdir(reportsDir(cfg.kbAbs), { recursive: true });
  await writeFile(f.json, JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(f.md, md, "utf8");
  return f.md;
}

/** Builds the SLA report from the recordings and writes kb/_reports/sla.md and sla.json. */
async function buildSla(cfg: ResolvedConfig): Promise<{ report: SlaReport; md: string; sessions: number }> {
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const all = await listSessions(recordConfig(cfg).dirAbs);
  const sessions = all.flatMap((s) => (s.session ? [{ name: s.name, session: s.session }] : []));
  const previous = await readJson<SlaReport>(filesOf(cfg, "sla").json);
  const decisions = (await readDecisions(cfg.kbAbs)).sla ?? {};
  const report = slaReport({ sessions, nodes, targets: cfg.sla, decisions, previous });
  return { report, md: await writeReport(cfg, "sla", report, slaMarkdown(report)), sessions: sessions.length };
}

/** Builds the technical debt report from the code and writes kb/_reports/debt.md and debt.json. */
async function buildDebt(cfg: ResolvedConfig, online = false): Promise<{ report: DebtReport; md: string }> {
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const previous = await readJson<DebtReport>(filesOf(cfg, "debt").json);
  const decisions = (await readDecisions(cfg.kbAbs)).debt ?? {};
  const st = (cfg.discovery.options.static ?? {}) as { exclude?: string[] };
  const kbRel = path.relative(cfg.repoAbs, cfg.kbAbs).split(path.sep).join("/");
  const exclude = [...(st.exclude ?? []), ...(kbRel && !kbRel.startsWith("..") ? [`${kbRel}/**`] : [])];
  // a rerun without --online keeps what the registry said last time
  const report = await debtReport({ repo: cfg.repoAbs, nodes, exclude, decisions, previous, online, keepOnline: !online && previous?.online ? previous : undefined });
  return { report, md: await writeReport(cfg, "debt", report, debtMarkdown(report)) };
}

function printFindings(name: ReportName, r: { counts: Record<Level, number>; findings: { id: string; level: Level; title: string; status: FindingStatus; seen: boolean }[] }, md: string, all?: boolean, what = "") {
  console.log(`${LEVELS.map((l) => LEVEL_COLOR[l](`${r.counts[l]} ${l}`)).join(" · ")}`);
  const open = r.findings.filter((f) => f.seen && f.status !== "fixed" && f.status !== "ignored");
  for (const f of all ? open : open.slice(0, 15)) console.log(`  ${LEVEL_COLOR[f.level](f.level.padEnd(8))} ${pc.bold(f.id)} ${f.title}${f.status === "accepted" ? pc.dim(" (accepted)") : ""}`);
  if (!all && open.length > 15) console.log(pc.dim(`  … ${open.length - 15} more (--all)`));
  console.log(`\n${pc.green("✓")} ${rel(md)} ${pc.dim(what)}`);
  if (open.length) console.log(pc.dim(`change one: kbx ${name} set ${open[0]!.id} --status accepted --note "why"   (or --level low)`));
}

/** kbx <report> set <ids…>: a status, a level of the person's own, a note; kept across runs. */
function registerSet(cmd: Command, name: ReportName, rebuild: (cfg: ResolvedConfig) => Promise<{ md: string }>) {
  cmd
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
      const known = new Set(((await readJson<{ findings: { id: string }[] }>(filesOf(cfg, name).json))?.findings ?? []).map((f) => f.id));
      const unknown = ids.filter((id) => !known.has(id));
      if (unknown.length) throw new Error(`no finding ${unknown.join(", ")} in the last report (kbx ${name} lists them)`);
      const all = await readDecisions(cfg.kbAbs);
      const mine = (all[name] ??= {});
      for (const id of ids) {
        const d = { ...(mine[id] ?? {}), at: new Date().toISOString() };
        if (o.status) d.status = o.status as FindingStatus;
        if (o.level === "measured") delete d.level;
        else if (o.level) d.level = o.level as Level;
        if (o.note !== undefined) d.note = o.note.slice(0, 500);
        mine[id] = d;
      }
      await writeDecisions(cfg.kbAbs, all);
      const { md } = await rebuild(cfg);
      console.log(`${pc.green("✓")} kept for ${ids.join(", ")}; ${rel(md)} written again`);
    });
}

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
      printFindings("sla", r, md, o.all, "(causes, suggested fixes and where each was seen; JSON beside it)");
    });
  registerSet(sla, "sla", buildSla);

  const debt = program
    .command("debt")
    .description("technical debt report from the code: unsupported and unused packages, large files, circular imports, copied code, notes, workflows without tests; ranked critical/high/medium/low and by how often the code changes")
    .option("--online", "also ask the npm registry which packages are outdated or deprecated (public package names only; off by default)")
    .option("--json", "print the report as JSON")
    .option("--all", "list every finding, not only the first 15")
    .action(async (o: { online?: boolean; json?: boolean; all?: boolean }) => {
      const cfg = await loadConfig();
      const { report: r, md } = await buildDebt(cfg, !!o.online);
      if (o.json) return void console.log(JSON.stringify(r, null, 2));
      console.log(pc.dim(`${r.files} source files (${r.lines} lines), ${r.packages} packages${r.online ? ", npm registry asked" : ", nothing sent anywhere"}${r.git ? "; ranked by changes in the last 12 months" : ""}`));
      for (const n of r.notes) console.log(pc.dim(`  ${n}`));
      printFindings("debt", r, md, o.all, "(why each matters, a suggested fix and where; JSON beside it)");
    });
  registerSet(debt, "debt", (cfg) => buildDebt(cfg));
}
