/**
 * The eight steps of building a KB for an existing application, as commands:
 *
 *   1 kbx connect     settings, KB folder, models, browser (init + doctor)
 *   2 kbx map         read the code: pages, APIs, data, services
 *   3 kbx watch       record the running app (record); logging in happens only here
 *   4 kbx group       features, modules, capabilities, for you to approve
 *   5 kbx understand  a model reads the code of each workflow; every claim is checked against it
 *   6 kbx verify      check every page against the code and the recordings
 *   7 kbx ask         questions the code cannot answer (interview), documents (intake)
 *   8 kbx book        summaries, BRD and TDD sections, documents
 *
 * plus `kbx status`: where each step stands and the command to run next.
 *
 * A step runs the older commands it is made of, each in its own kbx process, so they behave exactly
 * as before and keep their own run history. The older commands keep working; run by hand, they
 * name the step they now belong to.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore, readManifest, type KbNode } from "@kbx/spec";
import { listSessions, openQuestions, planGaps, readAnswers } from "@kbx/discovery";
import { CONFIG_FILE, loadConfig, type ResolvedConfig } from "./config.js";
import { recordConfig } from "./record-cmds.js";
import { reviewQueues } from "./review.js";

export type StepId = "connect" | "map" | "watch" | "group" | "understand" | "verify" | "ask" | "book";

export const STEPS: { n: number; id: StepId; what: string; built: boolean }[] = [
  { n: 1, id: "connect", what: "settings, KB folder, models and browser", built: true },
  { n: 2, id: "map", what: "read the code: pages, APIs, data, services", built: true },
  { n: 3, id: "watch", what: "record the running app (you log in here)", built: true },
  { n: 4, id: "group", what: "features, modules and capabilities, for you to approve", built: true },
  { n: 5, id: "understand", what: "a model reads the code of each workflow, claims checked", built: true },
  { n: 6, id: "verify", what: "check every page against the code and the recordings", built: true },
  { n: 7, id: "ask", what: "what the code cannot say: questions, documents", built: true },
  { n: 8, id: "book", what: "summaries, BRD and TDD sections, documents", built: true },
];

/** Plugins that belong to other steps, never run by `kbx map`. */
const NOT_MAP = new Set(["features", "modules", "capabilities", "docs", "glossary", "process", "screens", "journeys", "intake"]);
const GROUP_PLUGINS = ["features", "modules", "capabilities"] as const;
/** Pages the autopilot walks per module (record.maxPagesPerModule's default). */
const DEFAULT_WALK_PAGES = 40;

/** Set in the kbx processes a step starts: they do not print "now part of …". */
const STEP_ENV = "KBX_STEP";

/** Runs `kbx <args>` in a new process with this terminal; resolves with its exit code. */
function runKbx(step: StepId, args: string[]): Promise<number> {
  console.log(pc.dim(`\n› kbx ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { stdio: "inherit", env: { ...process.env, [STEP_ENV]: step } });
    child.on("error", () => resolve(1));
    child.on("exit", (code, signal) => resolve(signal ? 130 : (code ?? 1)));
  });
}

/** Runs the commands in order; stops at the first that fails. */
async function runAll(step: StepId, runs: string[][]): Promise<boolean> {
  for (const args of runs) {
    const code = await runKbx(step, args);
    if (code !== 0) {
      process.exitCode = code;
      console.log(pc.red(`\n✗ kbx ${step} stopped: kbx ${args[0]} ended with code ${code}`));
      return false;
    }
  }
  return true;
}

function nextLine(cmd: string, why: string) {
  console.log(`\n${pc.bold("Next:")} ${pc.cyan(cmd)} ${pc.dim(why)}`);
}

/** After a step: the next command, from where every step stands now. */
export async function printNext() {
  const cfg = await loadConfig().catch(() => undefined);
  const next = nextStep(stepStatus(await gatherFacts(cfg)));
  if (next) nextLine(next.next!, next.why ?? "");
  else nextLine("kbx studio", "every step is done: read the KB and the documents");
}

// ---------------------------------------------------------------- run history

interface Run {
  at: string;
  command: string;
  args: string[];
  exit?: number | null;
}

function readRuns(workAbs: string): Run[] {
  const file = path.join(workAbs, "runs.jsonl");
  if (!existsSync(file)) return [];
  const out: Run[] = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as Run);
    } catch {
      /* a broken line is skipped */
    }
  }
  return out;
}

/** The plugins a `discover` run named with -p/--plugin ([] = the configured ones). */
function pluginsOf(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "-p" && args[i] !== "--plugin") continue;
    for (let j = i + 1; j < args.length && !args[j]!.startsWith("-"); j++) out.push(args[j]!);
  }
  return out;
}

/** Which steps a past run did (an older command counts for the step it now belongs to). */
export function stepsOfRun(r: Pick<Run, "command" | "args">): StepId[] {
  const a = r.args;
  switch (r.command) {
    case "connect":
    case "init":
      return ["connect"];
    case "map":
    case "group":
    case "verify":
    case "book":
    case "understand":
      return [r.command];
    case "watch":
    case "record":
      // a recording also checks features and capabilities again (unless --no-recheck or --no-import)
      if (a.some((x) => ["--list", "--open", "--dry-run", "--help", "-h"].includes(x))) return [];
      return a.includes("--no-recheck") || a.includes("--no-import") ? ["watch"] : ["watch", "group"];
    case "ask":
    case "interview":
    case "intake":
      return a.includes("--list") ? [] : ["ask"];
    case "docs":
      return a.includes("--list") ? [] : ["book"];
    case "discover": {
      const ps = pluginsOf(a);
      const out = new Set<StepId>();
      if (!ps.length && !a.includes("--no-scan")) out.add("map");
      if (ps.some((p) => !NOT_MAP.has(p))) out.add("map");
      if (ps.some((p) => (GROUP_PLUGINS as readonly string[]).includes(p))) out.add("group");
      if (ps.includes("docs") || ps.includes("glossary") || ps.includes("process") || ps.includes("screens") || a.includes("--enrich") || a.includes("--force-enrich")) out.add("book");
      return [...out];
    }
    default:
      return [];
  }
}

/** When each step last ended well. */
export function lastRuns(runs: Run[]): Map<StepId, Date> {
  const out = new Map<StepId, Date>();
  for (const r of runs) {
    if (r.exit !== 0 && r.exit !== undefined && r.exit !== null) continue;
    const at = new Date(r.at);
    if (Number.isNaN(at.getTime())) continue;
    for (const s of stepsOfRun(r)) if (!out.has(s) || out.get(s)! < at) out.set(s, at);
  }
  return out;
}

// ---------------------------------------------------------------- status

export type StepState = "done" | "partly" | "todo" | "redo" | "later";

export interface StepStatus {
  n: number;
  id: StepId;
  what: string;
  state: StepState;
  /** What the KB shows for this step. */
  detail: string;
  /** The command to run for this step now, when there is one. */
  next?: string;
  why?: string;
  last?: Date;
}

export interface StatusFacts {
  connected: boolean;
  nodes: KbNode[];
  runs: Map<StepId, Date>;
  sessions: { mode: string; startedAt?: string }[];
  /** Pages the autopilot has not walked yet, or whose code changed since (undefined: not known). */
  pagesToWalk?: number;
  openQuestions: number;
  docsWritten: boolean;
  /** Pages the autopilot walks per module (record.maxPagesPerModule). */
  walkPages?: number;
  /** What kbx understand wrote last (kb/_understand/understanding.json). */
  understood?: { workflows: number; claims: number };
}

const count = (nodes: KbNode[], type: string) => nodes.filter((n) => n.fm.type === type).length;
const live = (n: KbNode) => n.fm.status !== "deprecated";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where each step stands, from what the KB, the recordings and the run history show. Pure, for tests. */
export function stepStatus(f: StatusFacts): StepStatus[] {
  const nodes = f.nodes.filter(live);
  const after = (s: StepId, ...others: StepId[]) => {
    const t = f.runs.get(s);
    return !!t && others.some((o) => (f.runs.get(o) ?? 0) > t);
  };
  const out: StepStatus[] = [];
  const push = (id: StepId, s: Omit<StepStatus, "n" | "id" | "what" | "last">) => {
    const d = STEPS.find((x) => x.id === id)!;
    out.push({ n: d.n, id, what: d.what, last: f.runs.get(id), ...s });
  };

  // 1 connect
  push("connect", f.connected ? { state: "done", detail: `${CONFIG_FILE} and kb.yaml are here` } : { state: "todo", detail: `no ${CONFIG_FILE} here`, next: "kbx connect", why: "write the settings and the KB folder, and check models and browser" });

  // 2 map
  const pages = count(nodes, "Page");
  const apis = count(nodes, "Endpoint");
  const services = count(nodes, "Service");
  const mapped = pages + apis > 0;
  push(
    "map",
    mapped
      ? { state: "done", detail: `${plural(pages, "page")}, ${plural(apis, "API")}, ${plural(count(nodes, "Entity"), "data entity", "data entities")}, ${plural(services, "service")}`, next: "kbx map", why: "again after the code changed" }
      : { state: "todo", detail: "the code has not been read yet", next: "kbx map", why: "read pages, APIs, data and services from the code" },
  );

  // 3 watch
  const manual = f.sessions.filter((s) => s.mode === "manual").length;
  const walks = f.sessions.filter((s) => s.mode === "auto").length;
  const toWalk = f.pagesToWalk;
  const watchDetail = [
    `${plural(manual, "recorded workflow")}`,
    `${plural(walks, "autopilot walk")}`,
    toWalk === undefined ? "" : toWalk ? `${plural(toWalk, "page")} not walked yet or changed since` : "every page walked",
  ].filter(Boolean).join(", ");
  const modules = count(nodes, "Module");
  const WALK_PAGES = f.walkPages ?? DEFAULT_WALK_PAGES;
  if (!mapped) push("watch", { state: "todo", detail: watchDetail, why: "after kbx map" });
  else if (!modules && pages > WALK_PAGES && !f.sessions.length)
    push("watch", { state: "todo", detail: watchDetail, next: "kbx group --only features modules", why: `first: the walk goes module by module, and without modules it covers only ${WALK_PAGES} of the ${pages} pages` });
  else if (!f.sessions.length) push("watch", { state: "todo", detail: watchDetail, next: "kbx watch --auto", why: "walk every page of the running app (you only log in), then record your main workflows" });
  else if (toWalk) push("watch", { state: "partly", detail: watchDetail, next: "kbx watch --auto", why: "walk only what is missing or changed" });
  else if (!manual) push("watch", { state: "partly", detail: watchDetail, next: 'kbx watch "Create project"', why: "record the 3 to 5 workflows that matter most (a name of yours)" });
  else push("watch", { state: "done", detail: watchDetail, next: 'kbx watch "<workflow>"', why: "to record another workflow" });

  // 4 group
  const groups = ["Feature", "Module", "Capability"].map((t) => ({ t, all: nodes.filter((n) => n.fm.type === t) }));
  const proposed = groups.reduce((n, g) => n + g.all.filter((x) => x.fm.status === "proposed").length, 0);
  const groupDetail = `${plural(groups[0]!.all.length, "feature")}, ${plural(groups[1]!.all.length, "module")}, ${plural(groups[2]!.all.length, "capability", "capabilities")}${proposed ? `, ${proposed} waiting for your approval` : ""}`;
  if (!mapped) push("group", { state: "todo", detail: groupDetail, why: "after kbx map" });
  else if (!groups[2]!.all.length) push("group", { state: "todo", detail: groupDetail, next: "kbx group", why: f.sessions.length ? "propose features, modules and capabilities from the code and the recordings" : "best after kbx watch: recordings show how people work" });
  else if (after("group", "watch", "map")) push("group", { state: "redo", detail: groupDetail, next: "kbx group", why: "the code or the recordings changed since (earlier answers are reused)" });
  else if (proposed) push("group", { state: "partly", detail: groupDetail, next: "kbx review", why: "approve or reject the proposals (kbx review approve 'CAP-*')" });
  else push("group", { state: "done", detail: groupDetail });

  // 5 understand
  const approved = groups[2]!.all.filter((c) => c.fm.status === "approved" || c.fm.status === "verified").length;
  const u = f.understood;
  const uDetail = u ? `${plural(u.claims, "checked claim")} on ${plural(u.workflows, "workflow")}` : "";
  if (!approved) push("understand", { state: "todo", detail: "no approved capability yet", why: "after kbx group and your approval (kbx review approve 'CAP-*')" });
  else if (!u || !f.runs.get("understand")) push("understand", { state: "todo", detail: `${plural(approved, "approved capability", "approved capabilities")}`, next: "kbx understand", why: "a model reads the code of each workflow; kbx checks every claim against the code" });
  else if (after("understand", "map", "watch", "group")) push("understand", { state: "redo", detail: uDetail, next: "kbx understand", why: "the code, the recordings or the capabilities changed since (unchanged workflows reuse earlier answers)" });
  else push("understand", { state: "done", detail: uDetail });

  // 6 verify
  const needs = nodes.filter((n) => n.fm.status === "needs-review").length;
  const verifyDetail = needs ? `${plural(needs, "page")} flagged for review` : "nothing flagged";
  if (!mapped) push("verify", { state: "todo", detail: "", why: "after kbx map" });
  else if (!f.runs.get("verify")) push("verify", { state: "todo", detail: "not run yet", next: "kbx verify", why: "check every page against the code and the recordings" });
  else if (after("verify", "map", "watch", "group", "book")) push("verify", { state: "redo", detail: verifyDetail, next: "kbx verify", why: "the KB changed since the last check" });
  else push("verify", { state: "done", detail: verifyDetail });

  // 7 ask
  if (f.openQuestions) push("ask", { state: "partly", detail: `${plural(f.openQuestions, "open question")}`, next: "kbx ask", why: "answer what the code cannot say (\"skip\" leaves a question, \"quit\" stops); documents: kbx ask <files…>" });
  else push("ask", { state: "done", detail: "no open questions", next: "kbx ask <files…>", why: "to add requirement documents, notes or meeting transcripts" });

  // 8 book
  if (!mapped) push("book", { state: "todo", detail: "", why: "after the steps above" });
  else if (!f.docsWritten || !f.runs.get("book")) push("book", { state: "todo", detail: f.docsWritten ? "documents written, summaries and sections not yet" : "no documents yet", next: "kbx book", why: "write summaries, the BRD and TDD sections and the documents" });
  else if (after("book", "map", "watch", "group", "understand", "ask")) push("book", { state: "redo", detail: "the KB changed since the documents were written", next: "kbx book", why: "write them again (earlier answers are reused)" });
  else push("book", { state: "done", detail: "documents are up to date" });

  return out;
}

/** The step to run next: the first one with a command that is not done. */
export function nextStep(steps: StepStatus[]): StepStatus | undefined {
  return steps.find((s) => s.state !== "done" && s.state !== "later" && s.next);
}

async function gatherFacts(cfg: ResolvedConfig | undefined): Promise<StatusFacts> {
  if (!cfg || !(await readManifest(cfg.kbAbs))) return { connected: false, nodes: [], runs: new Map(), sessions: [], openQuestions: 0, docsWritten: false };
  const store = new KbStore(cfg.kbAbs);
  const { nodes } = await store.loadAll();
  const rc = recordConfig(cfg);
  const sessions = (await listSessions(rc.dirAbs)).flatMap((s) => (s.session ? [{ mode: s.session.mode, startedAt: s.session.startedAt }] : []));
  let pagesToWalk: number | undefined;
  try {
    const plan = await planGaps({ nodes, repo: cfg.repoAbs, dir: rc.dirAbs, sampleIds: rc.sampleIds, maxPagesPerModule: rc.maxPagesPerModule, maxActionsPerPage: rc.maxActionsPerPage, avoid: rc.avoid, soleRole: (rc.roles?.length ?? 0) <= 1 });
    pagesToWalk = plan.todo.reduce((n, m) => n + m.pages.length, 0);
  } catch {
    /* no pages with routes yet */
  }
  const docsDir = path.join(cfg.kbAbs, "_docs");
  return {
    connected: true,
    nodes,
    runs: lastRuns(readRuns(cfg.workAbs)),
    sessions,
    pagesToWalk,
    openQuestions: openQuestions(nodes, await readAnswers(store)).filter((q) => !q.optional).length,
    docsWritten: existsSync(docsDir) && statSync(docsDir).isDirectory(),
    walkPages: rc.maxPagesPerModule,
    understood: readUnderstood(cfg.kbAbs),
  };
}

function readUnderstood(kbAbs: string): StatusFacts["understood"] {
  try {
    const u = JSON.parse(readFileSync(path.join(kbAbs, "_understand", "understanding.json"), "utf8")) as { workflows?: Record<string, { claims?: unknown[] }> };
    const ws = Object.values(u.workflows ?? {});
    return { workflows: ws.length, claims: ws.reduce((n, w) => n + (w.claims?.length ?? 0), 0) };
  } catch {
    return undefined;
  }
}

const MARK: Record<StepState, string> = { done: pc.green("done  "), partly: pc.yellow("partly"), todo: pc.dim("to do "), redo: pc.yellow("again "), later: pc.dim("later ") };

function ago(d: Date): string {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

// ---------------------------------------------------------------- commands

export function registerStepCommands(program: Command) {
  program
    .command("status")
    .description("where each step of building the KB stands, and the command to run next")
    .option("--json", "print the steps as JSON")
    .action(async (o: { json?: boolean }) => {
      const cfg = await loadConfig().catch(() => undefined);
      const facts = await gatherFacts(cfg);
      const steps = stepStatus(facts);
      const waiting = reviewQueues(facts.nodes).filter((q) => q.nodes.length);
      const next = nextStep(steps);
      if (o.json) {
        console.log(JSON.stringify({ steps: steps.map((s) => ({ ...s, last: s.last?.toISOString() })), review: Object.fromEntries(waiting.map((q) => [q.status, q.nodes.length])), next: next?.next }, null, 2));
        return;
      }
      for (const s of steps) {
        const last = s.last ? pc.dim(` · last ${ago(s.last)}`) : "";
        console.log(`${MARK[s.state]}  ${pc.bold(`${s.n} ${s.id.padEnd(10)}`)} ${s.detail || pc.dim(s.what)}${last}`);
        if (s.state !== "done" && s.state !== "later" && s.next && s !== next) console.log(pc.dim(`            ${s.next}: ${s.why}`));
        else if (!s.next && s.why && s.state === "todo") console.log(pc.dim(`            ${s.why}`));
      }
      if (waiting.length) console.log(`\nReview: ${waiting.map((q) => `${q.nodes.length} ${q.title.toLowerCase()}`).join(" · ")} ${pc.dim("→ kbx review (or kbx studio)")}`);
      if (next) nextLine(next.next!, next.why ?? "");
      else console.log(`\n${pc.green("✓")} every step is done. ${pc.dim("kbx studio to read the KB; kbx status again after the code changes")}`);
    });

  program
    .command("connect")
    .description("step 1: write the settings and the KB folder (first time), then check models and browser (init + doctor)")
    .option("--repo <path>", "first time: repository to analyse (relative to here)")
    .option("--kb <dir>", "first time: knowledge base folder (commit this)")
    .option("--product <name>", "first time: product name")
    .action(async (o: { repo?: string; kb?: string; product?: string }) => {
      const runs: string[][] = [];
      if (!existsSync(path.resolve(CONFIG_FILE))) runs.push(["init", ...(o.repo ? ["--repo", o.repo] : []), ...(o.kb ? ["--kb", o.kb] : []), ...(o.product ? ["--product", o.product] : [])]);
      else if (o.repo || o.kb || o.product) console.log(pc.yellow(`${CONFIG_FILE} exists: --repo, --kb and --product are only for the first time (edit ${CONFIG_FILE} to change them)`));
      runs.push(["doctor"]);
      if (await runAll("connect", runs)) await printNext();
    });

  program
    .command("map")
    .description("step 2: read the code (pages, APIs, data, services) into the KB (discover + discover -p services)")
    .action(async () => {
      const cfg = await loadConfig();
      const plugins = [...new Set([...cfg.discovery.plugins.filter((p) => !NOT_MAP.has(p)), "services"])];
      if (await runAll("map", [["discover", "-p", ...plugins, "--no-docs"]])) await printNext();
    });

  program
    .command("group")
    .description("step 4: propose features, modules and capabilities from the code and the recordings, for you to approve (discover -p features modules capabilities)")
    .option("--only <part...>", "only these: features, modules, capabilities")
    .action(async (o: { only?: string[] }) => {
      const cfg = await loadConfig();
      const bad = (o.only ?? []).filter((p) => !(GROUP_PLUGINS as readonly string[]).includes(p));
      if (bad.length) throw new Error(`--only takes features, modules or capabilities (got ${bad.join(", ")})`);
      const parts = GROUP_PLUGINS.filter((p) => !o.only || o.only.includes(p));
      const sessions = await listSessions(recordConfig(cfg).dirAbs);
      if (!sessions.some((s) => s.session?.mode === "manual"))
        console.log(pc.yellow('no recorded workflows yet: the groups come from the code only. Recordings show how people work: kbx watch "<workflow>", then kbx group again'));
      if (await runAll("group", [["discover", "-p", ...parts, "--no-docs"]])) await printNext();
    });

  program
    .command("ask")
    .description("step 7: answer the questions the code cannot (interview); with files, read requirement documents, notes or transcripts (intake)")
    .argument("[files...]", "documents to read (BRD, PRD, notes, meeting transcripts)")
    .allowUnknownOption()
    .helpOption(false)
    .action(async () => {
      // everything after "ask" goes to interview or intake as typed
      const i = process.argv.findIndex((a, k) => k >= 2 && a === "ask");
      const rest = process.argv.slice(i + 1);
      const files = rest.filter((a) => !a.startsWith("-"));
      if (rest.includes("--help") || rest.includes("-h")) {
        console.log("kbx ask                 answer the open questions (kbx interview; options: kbx interview --help)");
        console.log("kbx ask <files…>        read documents into the KB (kbx intake; options: kbx intake --help)");
        return;
      }
      const ok = await runAll("ask", [[files.length ? "intake" : "interview", ...rest]]);
      if (ok) await printNext();
    });

  program
    .command("book")
    .description("step 8: write the glossary, summaries and use cases, the process diagrams' and screens' names, the BRD and TDD sections, the documents and openapi.json (discover -p glossary, discover --enrich, discover -p process, discover -p screens, discover -p docs, export openapi)")
    .option("--no-enrich", "skip the glossary, summaries and use cases (no model calls for them)")
    .option("--no-glossary", "skip the glossary (the words of the product, defined for new readers)")
    .option("--no-process", "skip naming the process diagrams' boxes in business words (they keep the names from the code)")
    .option("--no-screens", "skip naming the screens and their parts in business words (they keep the names from the code)")
    .option("--force-enrich", "write the summaries again, also those already written")
    .action(async (o: { enrich: boolean; glossary: boolean; process: boolean; screens: boolean; forceEnrich?: boolean }) => {
      const runs: string[][] = [];
      // first: the summaries and sections then use the product's words as the glossary defines them
      if (o.enrich && o.glossary) runs.push(["discover", "-p", "glossary", "--no-docs"]);
      if (o.enrich) runs.push(["discover", "--no-scan", o.forceEnrich ? "--force-enrich" : "--enrich", "--no-docs"]);
      if (o.enrich && o.process) runs.push(["discover", "-p", "process", "--no-docs"]);
      if (o.enrich && o.screens) runs.push(["discover", "-p", "screens", "--no-docs"]);
      runs.push(["discover", "-p", "docs"], ["export", "openapi"]);
      if (await runAll("book", runs)) await printNext();
    });
}

/** For an older command run by hand: the step it now belongs to, on stderr. */
export function oldCommandHint(command: string, args: string[]): void {
  if (process.env[STEP_ENV]) return;
  if (!args.includes(command)) return; // typed by another name (watch is record)
  const steps = stepsOfRun({ command, args });
  const own: Record<string, StepId> = { init: "connect", doctor: "connect", record: "watch", interview: "ask", intake: "ask", docs: "book", discover: "map" };
  if (!(command in own)) return;
  const to = steps.length ? steps : [own[command]!];
  const names = to.map((s) => `kbx ${s}`).join(" and ");
  console.error(pc.dim(`(${`kbx ${command}`} is now part of ${names}; kbx status shows every step)`));
}
