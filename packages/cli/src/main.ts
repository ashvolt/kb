import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Command, Option } from "commander";
import pc from "picocolors";
import { KbIndex, KbStore, SPEC_VERSION, checkKb, checkSpecCompat, readManifest, writeManifest, type KbNode, type Manifest, type ReconcileReport } from "@kbx/spec";
import { BUILTIN_PLUGINS, INTAKE_PLUGIN_ID, INTERVIEW_FILE, SOURCES_DIR, applyInterview, enrichSummaries, writeUseCases, writeOverview, writeComponentSpecs, openQuestions, readAnswers, recordAnswer, resolveChoices, runtimeBrowser, extractText, kindOf, loadPlugin, runDiscovery, debugLog, writtenSections, docsLimits, type DocsOptions } from "@kbx/discovery";
import { Graph, PROCESS_DIR, checkProcesses, docsOf, fillGaps, generateDocs, layoutDir, listLayouts, listTemplates, loadBookData, type ProcessEdits } from "@kbx/docs";
import { LLM_TASKS, ollamaModels, pickLocalModel } from "@kbx/llm";
import { llmRouter } from "./llm.js";
import { verifyKb } from "@kbx/verify";
import { CONFIG_FILE, ConfigSchema, loadConfig, writeConfig, type ResolvedConfig } from "./config.js";
import { registerFlowCommands } from "./flow-cmds.js";
import { registerAgentCommands } from "./agent-cmds.js";
import { registerExportCommands } from "./export-cmds.js";
import { registerKiroCommands } from "./kiro-cmds.js";
import { recordConfig, registerRecordCommands, trackedRawRecordings, withRecordings } from "./record-cmds.js";
import { printReviewHint, registerReviewCommands } from "./review-cmds.js";
import { reviewHint } from "./review.js";
import { suggestNext } from "./next.js";
import { recordRuns, versionLine, versionReport } from "./runinfo.js";
import { oldCommandHint, registerStepCommands } from "./steps-cmds.js";
import { registerReportCommands } from "./report-cmds.js";
import { registerFindingsCommands, verifySignoffs } from "./findings-cmds.js";
import { registerReadyCommand } from "./ready-cmds.js";
import { registerUnderstandCommand } from "./understand-cmds.js";
import { registerPrivacyCommands } from "./privacy.js";
import { checkCurrent, pinnedLabel, printCurrent } from "./current.js";
import { studioExporter } from "./doc-export.js";

const program = new Command();
program
  .name("kbx")
  .description("Knowledge base for your application: discover → document → plan → build")
  .version(versionLine())
  .option("--llm <profile>", "LLM profile for this run (llm.profiles in kbx.config.json), e.g. local or kiro; same as KBX_LLM")
  .option("--debug", "write every step, its timing and each model call to .kbx/logs/ (to find a step that is slow or stuck)")
  .option("-j, --jobs <n>", "model calls one step runs at once (features, enrich, intake, critique); overrides llm.concurrency")
  .option("--kiro-model <id>", "Kiro model for this run's Kiro steps (see kbx kiro models); same as KBX_KIRO_MODEL")
  .option("--kiro-critic-model <id>", "Kiro model for this run's critique step only; same as KBX_KIRO_CRITIC_MODEL")
  .hook("preAction", async (_root, action) => {
    const g = program.opts<{ llm?: string; debug?: boolean; jobs?: string; kiroModel?: string; kiroCriticModel?: string }>();
    if (g.llm) process.env.KBX_LLM = g.llm;
    if (g.kiroModel) process.env.KBX_KIRO_MODEL = g.kiroModel;
    if (g.kiroCriticModel) process.env.KBX_KIRO_CRITIC_MODEL = g.kiroCriticModel;
    if (g.jobs !== undefined) {
      const n = Number(g.jobs);
      if (!Number.isInteger(n) || n < 1 || n > 16) throw new Error(`--jobs must be a whole number from 1 to 16 (got "${g.jobs}")`);
      process.env.KBX_JOBS = String(n);
    }
    // the command as typed after "kbx" (subcommands like "review accept" included)
    const names: string[] = [];
    for (let c: Command | null = action; c && c !== program; c = c.parent) names.unshift(c.name());
    const command = names.join(" ");
    if (command === "version") return;
    const workAbs = await loadConfig()
      .then((c) => c.workAbs)
      .catch(() => path.resolve(".kbx"));
    const args = process.argv.slice(2);
    if (g.debug || process.env.KBX_DEBUG) startDebugLog(workAbs, command, args);
    recordRuns(workAbs, command, args);
    oldCommandHint(command, args);
  });

// ---------------------------------------------------------------- version
program
  .command("version")
  .description("kbx version, the commit it was built from and each step's version (include this when reporting a problem)")
  .action(() => {
    for (const l of versionReport()) console.log(l);
  });

// ---------------------------------------------------------------- init
program
  .command("init")
  .description(`create ${CONFIG_FILE} and the KB manifest`)
  .option("--repo <path>", "repository to analyse (relative to here)", ".")
  .option("--kb <dir>", "knowledge base folder (commit this)", "kb")
  .option("--product <name>", "product name (default: package.json name or folder name)")
  .action(async (o: { repo: string; kb: string; product?: string }) => {
    const dir = process.cwd();
    if (existsSync(path.join(dir, CONFIG_FILE))) return fail(`${CONFIG_FILE} already exists here.`);
    const cfg = ConfigSchema.parse({ repo: o.repo, kbDir: o.kb });
    // use a model that is actually installed in the local Ollama (asks localhost only)
    const p = cfg.llm.providers.local;
    const local = p?.kind === "openai-compatible" ? p : undefined;
    const installed = local ? await ollamaModels(local.baseUrl) : undefined;
    const picked = local && installed ? pickLocalModel(installed, local.model) : undefined;
    if (local && picked) local.model = picked;
    await writeConfig(dir, cfg);
    const kbAbs = path.resolve(dir, o.kb);
    const product = o.product ?? (await guessProduct(path.resolve(dir, o.repo)));
    if (!(await readManifest(kbAbs))) await writeManifest(kbAbs, { product });
    await ensureGitignore(dir, cfg.workDir);
    ok(`wrote ${CONFIG_FILE} and ${path.join(o.kb, "kb.yaml")} (spec ${SPEC_VERSION}, product "${product}")`);
    if (!local) console.log(`  LLM: no local model configured.`);
    else if (picked) console.log(`  LLM: local-only, ${pc.cyan(picked)} from Ollama at ${pc.cyan(local.baseUrl)}.`);
    else if (installed) console.log(`  LLM: local-only. Ollama has no chat model yet: ollama pull ${local.model}`);
    else console.log(`  LLM: local-only (Ollama at ${pc.cyan(local.baseUrl)}, not running now; then ollama pull ${local.model}).`);
    const ignored = await kbIgnoredByGit(kbAbs);
    if (ignored) warn(`git ignores ${ignored}: remove it from .gitignore. The KB is meant to be committed (team review, change requests).`);
    if (!process.env.KBX_STEP) console.log(`  Next: ${pc.bold("kbx connect")} ${pc.dim("(checks models and browser), then kbx map")}`);
  });

/** The KB folder relative to its repository when git ignores it; undefined otherwise (or outside git). */
async function kbIgnoredByGit(kbAbs: string): Promise<string | undefined> {
  const { Git, kbPathInRepo } = await import("@kbx/flow");
  const root = await new Git(path.dirname(kbAbs)).root().catch(() => undefined);
  if (!root) return undefined;
  const git = new Git(root);
  const rel = await kbPathInRepo(git, kbAbs).catch(() => undefined);
  return rel !== undefined && rel !== "" && (await git.isIgnored(rel)) ? rel : undefined;
}

// ---------------------------------------------------------------- discover
program
  .command("discover")
  .description("run discovery plugins and reconcile their output into the KB, then regenerate documents")
  .option("-p, --plugin <name...>", "plugins to run (default: discovery.plugins from config)")
  .option("--enrich", "write plain-language summaries with the 'summarize' LLM route")
  .option("--force-enrich", "re-summarise nodes that already have a generated summary")
  .option("--no-docs", "skip regenerating composed documents")
  // kbx book: summaries only, without scanning the code again
  .addOption(new Option("--no-scan", "run no discovery plugin (with --enrich)").hideHelp())
  .action(async (o: { plugin?: string[]; enrich?: boolean; forceEnrich?: boolean; docs: boolean; scan: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const store = new KbStore(cfg.kbAbs);
    if (o.scan) await runPlugins(cfg, store, o.plugin ?? cfg.discovery.plugins);
    if (o.enrich || o.forceEnrich) await enrich(cfg, store, !!o.forceEnrich);
    if (o.docs) {
      tty(() => "writing documents")();
      await docs(store, manifest);
    }
    tty(() => "checking links between pages")();
    await reportDangling(cfg);
    clearLine();
    await printReviewHint(store);
    debugLog("finished");
  });

/**
 * A debug log for this run in .kbx/logs/<time>-<command>.log (the last 30 are kept). It starts with the
 * kbx, commit and step versions; every progress message, step and model call goes in as it happens, so
 * the last line names the step a stuck run is on, even after Ctrl+C.
 */
function startDebugLog(workAbs: string, command: string, args: string[]) {
  const dir = path.join(workAbs, "logs");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = path.join(dir, `${stamp}-${command.replace(/\s+/g, "-")}.log`);
  process.env.KBX_DEBUG = "1";
  process.env.KBX_DEBUG_FILE = file;
  try {
    mkdirSync(dir, { recursive: true });
    const old = readdirSync(dir).filter((f) => f.endsWith(".log")).sort();
    for (const f of old.slice(0, Math.max(0, old.length - 29))) rmSync(path.join(dir, f), { force: true });
    writeFileSync(file, [`kbx ${args.join(" ")} (${command})`,`started ${new Date().toISOString()}`, ...versionReport(), `jobs: ${process.env.KBX_JOBS ?? "from config"}`, ""].join("\n") + "\n");
  } catch (e) {
    warn(`cannot write ${rel(file)}: ${(e as Error).message}`);
    return;
  }
  console.log(pc.dim(`debug log: ${rel(file)}`));
  process.on("SIGINT", () => {
    debugLog(`stopped with Ctrl+C${ttyLast ? ` during: ${ttyLast.text} (${Math.round((Date.now() - ttyLast.at) / 1000)} s)` : ""}`);
    clearLine();
    console.log(pc.dim(`debug log: ${rel(file)}`));
    process.exit(130);
  });
}

async function runPlugins(cfg: ResolvedConfig, store: KbStore, specs: string[], options: Record<string, unknown> = withRecordings(cfg)) {
  const plugins = await Promise.all(specs.map((p) => loadPlugin(p, cfg.root)));
  const runs = await runDiscovery({
    plugins,
    repo: cfg.repoAbs,
    kb: store,
    workDir: cfg.workAbs,
    options: options as Record<string, Record<string, unknown>>,
    llm: llmRouter(cfg),
    log: (m) => (clearLine(), console.log(pc.dim(`    ${m}`))),
    progress: tty((m) => m),
    // one plugin failing (e.g. no browser for the crawl) must not lose what the others found
    onError: (p, e) => {
      clearLine();
      console.log(`${pc.red("✗")} ${e.message.startsWith(p.id) ? e.message : `${pc.bold(p.id)}: ${e.message}`}`);
      process.exitCode = 1;
    },
  });
  clearLine();
  for (const r of runs) {
    ok(`${pc.bold(r.plugin.id)} ${pc.dim(r.plugin.mode)} ${pc.dim(Object.entries(r.result.stats ?? {}).map(([k, v]) => `${k}=${v}`).join(" "))}`);
    printReconcile(r.report);
    for (const w of r.result.warnings.slice(0, 8)) console.log(pc.yellow(`    ⚠ ${w}`));
    if (r.result.warnings.length > 8) console.log(pc.yellow(`    … ${r.result.warnings.length - 8} more`));
  }
  return runs;
}

// ---------------------------------------------------------------- verify (discriminator)
program
  .command("verify")
  .description("check every page against independent evidence; failures go to the review queue (never marks anything verified)")
  .option("--probe [baseUrl]", "GET-probe parameter-free endpoints on the running app (default: discovery.options.runtime.baseUrl)")
  .option("--critique", "have the 'critique' LLM route check machine-written summaries against the code")
  .option("--strict-critique", "with --critique: also send pages the critic finds only partly supported to review (default: advisory note)")
  .option("--no-thread", "skip the traceability check (action → API → server checks → data → table)")
  .option("--dry-run", "report only, do not write the KB")
  .option("--no-docs", "skip regenerating composed documents")
  .action(async (o: { probe?: string | boolean; critique?: boolean; strictCritique?: boolean; thread: boolean; dryRun?: boolean; docs: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const store = new KbStore(cfg.kbAbs);
    const runtimeOpts = (cfg.discovery.options.runtime ?? {}) as { baseUrl?: string };
    const baseUrl = typeof o.probe === "string" ? o.probe : o.probe ? runtimeOpts.baseUrl : undefined;
    if (o.probe && !baseUrl) fail("--probe needs a URL, or discovery.options.runtime.baseUrl in kbx.config.json");
    const critique = !!(o.critique || o.strictCritique);
    // the critic checks each section against the facts its writer saw: the same limits
    const writer = critique ? (() => { try { return llmRouter(cfg).for("generate"); } catch { return undefined; } })() : undefined;
    const written = critique ? await writtenSections({ kb: store, repo: cfg.repoAbs, workDir: cfg.workAbs, limits: docsLimits((cfg.discovery.options.docs ?? {}) as DocsOptions, writer) }) : undefined;
    for (const w of written?.warnings ?? []) console.error(`warning: ${w}`);
    const r = await verifyKb({
      kb: store,
      sections: written?.sections.map((x) => ({ nodeId: x.node.fm.id, heading: x.fill.heading, ask: x.fill.ask, from: x.fill.from, text: x.text, facts: x.facts })),
      repo: cfg.repoAbs,
      workDir: cfg.workAbs,
      probe: baseUrl ? { baseUrl } : undefined,
      critique,
      slowMs: recordConfig(cfg).slowMs,
      critiqueGate: o.strictCritique ? "partly" : "unsupported",
      llm: llmRouter(cfg),
      thread: o.thread,
      dryRun: o.dryRun,
      progress: tty((m) => m),
    });
    clearLine();
    for (const n of r.notes) warn(n);
    ok(`checked ${r.results.length} pages, ${r.counts.pass + r.counts.warn + r.counts.fail + r.counts.info} checks: ${pc.green(`${r.counts.pass} passed`)} · ${pc.yellow(`${r.counts.warn} warnings`)} · ${pc.red(`${r.counts.fail} failed`)} · ${r.counts.info} notes`);
    for (const res of r.results) {
      const bad = res.checks.filter((c) => c.outcome === "fail" || c.outcome === "warn");
      if (!bad.length) continue;
      console.log(`  ${res.status.after !== res.status.before ? pc.yellow(`${res.status.before}→${res.status.after}`) : pc.dim(res.status.after)} ${res.id}`);
      for (const c of bad) console.log(`      ${c.outcome === "fail" ? pc.red("✗") : pc.yellow("⚠")} ${c.check}: ${c.message}`);
    }
    if (r.flagged.length) console.log(pc.dim(`${r.flagged.length} page(s) moved to the review queue.`));
    await verifyProcesses(store, !!o.dryRun);
    await verifySignoffs();
    if (o.dryRun) console.log(pc.dim("dry run: nothing written"));
    else {
      console.log(pc.dim(`${r.written} page(s) updated · report: ${rel(path.join(cfg.workAbs, "verify", "report.json"))}`));
      if (o.docs) await docs(store, manifest);
    }
    if (r.flagged.length) await printReviewHint(store);
    if (r.counts.fail) process.exitCode = 1;
  });

// ---------------------------------------------------------------- intake (greenfield)
program
  .command("intake [files...]")
  .description("add BRDs, PRDs, notes, meeting transcripts or recordings to kb/_assets/sources and propose business nodes from them")
  .option("--no-docs", "skip regenerating composed documents")
  .action(async (files: string[], o: { docs: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const store = new KbStore(cfg.kbAbs);
    const dir = store.abs(SOURCES_DIR);
    await mkdir(dir, { recursive: true });
    const intakeOpts = (cfg.discovery.options.intake ?? cfg.discovery.options[INTAKE_PLUGIN_ID] ?? {}) as { transcribe?: string };
    for (const f of files) {
      const abs = path.resolve(f);
      const kind = kindOf(abs);
      if (!existsSync(abs)) fail(`no such file: ${f}`);
      if (!kind) fail(`${f}: unsupported type (md, txt, docx, pdf, vtt, srt, or audio with a transcribe command)`);
      if (kind === "recording") {
        // keep the transcript, not the audio: recordings are large and may hold more than the meeting's content
        const text = await extractText(abs, { transcribe: intakeOpts.transcribe, cacheDir: path.join(cfg.workAbs, "transcripts") });
        const out = path.join(dir, `${path.basename(abs, path.extname(abs))}.transcript.txt`);
        await writeFile(out, text + "\n");
        ok(`transcribed ${rel(abs)} -> ${rel(out)}`);
      } else {
        const out = path.join(dir, path.basename(abs));
        await writeFile(out, await readFile(abs));
        ok(`added ${rel(out)}`);
      }
    }
    await runPlugins(cfg, store, ["intake"]);
    if (o.docs) await docs(store, manifest);
    await reportDangling(cfg);
    await printReviewHint(store);
  });

// ---------------------------------------------------------------- interview
program
  .command("interview")
  .description("guided questions about what the KB is still missing (roles, capabilities, features, acceptance criteria, rules…); answers become proposed nodes")
  .option("--list", "print the open questions and exit")
  .option("--section <name>", "only this section: product, people, capabilities, features, quality, context")
  .option("--no-docs", "skip regenerating composed documents")
  .action(async (o: { list?: boolean; section?: string; docs: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const store = new KbStore(cfg.kbAbs);
    const skipped = new Set<string>();
    const open = async () =>
      openQuestions((await store.loadAll()).nodes, await readAnswers(store)).filter((q) => !skipped.has(q.key) && (!o.section || q.section === o.section));

    if (o.list) {
      const qs = await open();
      if (!qs.length) return ok("no open questions");
      for (const q of qs) console.log(`${pc.dim(q.section.padEnd(13))} ${q.text}`);
      return;
    }
    // the name given to `kbx init` answers the first question
    const { nodes } = await store.loadAll();
    if (!nodes.some((n) => n.fm.type === "Product") && !(await readAnswers(store)).some((a) => a.key === "product-name"))
      await recordAnswer(store, { key: "product-name", text: "What is the product called?" }, manifest.product);

    // answers may also be piped in (one per line, empty line ends a list); end of input = quit
    const tty = !!process.stdin.isTTY;
    const queue = tty ? [] : (await readStdin()).split(/\r?\n/);
    const rl = tty ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
    const closed = new Promise<null>((resolve) => rl?.once("close", () => resolve(null)));
    const ask = async (prompt: string): Promise<string | null> => {
      if (rl) return Promise.race([rl.question(prompt), closed]);
      const line = queue.shift();
      if (line !== undefined) console.log(prompt + line);
      return line ?? null;
    };
    console.log(pc.dim("Answer in plain words. Lists: one item per line, empty line to finish. 'skip' to come back later, 'quit' to stop. Nothing leaves this machine."));
    let answered = 0;
    try {
      for (;;) {
        const qs = await open();
        const q = qs[0];
        if (!q) break;
        console.log(`\n${pc.bold(q.text)} ${pc.dim(`(${qs.length} open)`)}\n${pc.dim(q.help)}`);
        if (q.choices?.length) console.log(q.choices.map((c, i) => `  ${pc.cyan(String(i + 1))}. ${c}`).join("\n"));
        const lines: string[] = [];
        for (;;) {
          const line = await ask(pc.cyan(q.list ? "› " : "> "));
          if (line === null) {
            if (!lines.length) lines.push("quit");
            break;
          }
          if (!lines.length && /^(skip|quit|q)$/i.test(line.trim())) {
            lines.push(line.trim().toLowerCase());
            break;
          }
          if (!line.trim()) break;
          lines.push(line);
          if (!q.list) break;
        }
        if (lines[0] === "quit" || lines[0] === "q") break;
        if (lines[0] === "skip" || (!lines.length && !q.optional)) {
          skipped.add(q.key);
          continue;
        }
        await recordAnswer(store, q, resolveChoices(q, lines.join("\n")));
        const r = await applyInterview(store);
        answered++;
        const created = r.created.filter((id) => id !== "SRC-interview");
        const updated = r.updated.filter((id) => id !== "SRC-interview");
        if (created.length) console.log(pc.green(`  + ${created.join(", ")}`));
        if (updated.length) console.log(pc.dim(`  ~ ${updated.join(", ")}`));
      }
    } finally {
      rl?.close();
    }
    if (!answered) return;
    ok(`${answered} answer(s) saved in ${rel(store.abs(INTERVIEW_FILE))}`);
    if (o.docs) await docs(store, manifest);
    const left = (await open()).length;
    if (left) console.log(pc.dim(`${left} question(s) still open (kbx interview to continue).`));
    await printReviewHint(store);
  });

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

// ---------------------------------------------------------------- docs
program
  .command("docs")
  .description("render composed documents (BRD, functional spec, HLD, LLD, WBS, traceability, test strategy, UI spec) and openapi.json into kb/_docs, and the documentation trees (layouts) in kb.yaml")
  .option("--only <name...>", "render only these templates")
  .option("--layout <name...>", "render these documentation trees (e.g. sdlc → kb/_sdlc), besides kb.yaml layouts")
  .option("--list", "list available templates and layouts")
  .action(async (o: { only?: string[]; layout?: string[]; list?: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    if (o.list) {
      for (const t of await listTemplates(cfg.kbAbs))
        console.log(`${t.name.padEnd(18)} ${t.title.padEnd(36)} ${pc.dim(t.source)}${docsOf(manifest).includes(t.name) || t.name === "index" ? "" : pc.dim(" (not in kb.yaml docs)")}`);
      for (const l of await listLayouts(cfg.kbAbs))
        console.log(`${l.name.padEnd(18)} ${`layout → kb/${layoutDir(l.name)}`.padEnd(36)} ${pc.dim(l.source)}${manifest.layouts.includes(l.name) ? "" : pc.dim(" (not in kb.yaml layouts)")}`);
      return;
    }
    const layouts = o.layout ? [...new Set([...(o.only ? [] : manifest.layouts), ...o.layout])] : undefined;
    await docs(new KbStore(cfg.kbAbs), manifest, o.only, layouts);
  });

// ---------------------------------------------------------------- studio
program
  .command("studio")
  .description("open the local studio: edit pages WYSIWYG, read composed docs, board, graph, whiteboards, review queue, change requests, interview")
  .option("-p, --port <port>", "port", "4321")
  .option("--host <host>", "interface to bind; anything but localhost enables team-server mode (token required)", "127.0.0.1")
  .option("--token <token>", "access token for team-server mode (generated when omitted)")
  .option("--user <name>", "your name, shown in the studio")
  .action(async (o: { port: string; host: string; token?: string; user?: string }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const { startStudio } = await import("@kbx/studio");
    const { studioInterview } = await import("./studio-interview.js");
    const interview = studioInterview(new KbStore(cfg.kbAbs), { productName: manifest.product });
    // change requests need git; without a repository the studio still edits the KB
    let flow: import("@kbx/studio").StudioFlow | undefined;
    let user = o.user;
    try {
      const { context } = await import("./flow-cmds.js");
      const { studioFlow } = await import("./studio-flow.js");
      const { f } = await context();
      user ??= f.user;
      flow = studioFlow({ ...f, user });
    } catch (e) {
      console.log(pc.dim(`change requests unavailable in the studio: ${(e as Error).message.split(/\r?\n/)[0]}`));
    }
    const { reportDirOf } = await import("@kbx/discovery");
    const { recordConfig } = await import("./record-cmds.js");
    const s = await startStudio({ kbRoot: cfg.kbAbs, port: Number(o.port), host: o.host, token: o.token, user, flow, interview, reportDir: reportDirOf(path.join(cfg.workAbs, "test-results")), recordingsDir: recordConfig(cfg).dirAbs, securityDir: path.join(cfg.workAbs, "reports"), exporter: studioExporter(cfg, (m) => console.log(pc.yellow(`⚠ ${m}`))) });
    ok(`studio running at ${pc.cyan(s.url)}`);
    if (s.shareUrls.length > 1) for (const u of s.shareUrls.slice(1)) console.log(`  also at ${pc.cyan(u)}`);
    if (s.shareUrls.length) console.log(pc.dim(`  share a link above with people on your network; on this machine use http://localhost:${o.port}/?token=${s.token}`));
    if (s.token) warn(`team-server mode: anyone on the network with the link (token) can edit this KB. Prefer HTTPS via a reverse proxy.`);
    console.log(pc.dim("Ctrl+C to stop"));
    const stop = () => void s.close().then(() => process.exit(0));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });

// ---------------------------------------------------------------- check
program
  .command("check")
  .description("validate the KB against the KB Format Specification")
  .option("--docs", "also list the document sections (BRD, TDD) that are still empty or TBD, so approvers see the gaps")
  .option("--current", "also check that the KB is true to the code now: the code steps run again on a copy, any fact that differs fails (for CI: no browser, no model)")
  .option("--strict", "with --current: fail also when the pin lags (code changed without changing a fact, or other lines cited)")
  .action(async (o: { docs?: boolean; current?: boolean; strict?: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const compat = checkSpecCompat(manifest);
    if (compat) warn(compat);
    const { nodes, issues } = await new KbStore(cfg.kbAbs).loadAll();
    if (o.docs) await printDocGaps(cfg, manifest, nodes);
    // raw recordings (trace, HAR, video) hold headers, URLs and the screen: they must never be committed
    const tracked = trackedRawRecordings(cfg);
    if (tracked.length) warn(`git tracks ${tracked.length} raw recording file(s) (${tracked.slice(0, 3).join(", ")}${tracked.length > 3 ? ", …" : ""}): remove them (git rm --cached) and ignore ${path.relative(cfg.root, recordConfig(cfg).dirAbs).split(path.sep).join("/")}/`);
    const problems = checkKb(nodes, issues);
    for (const p of problems) console.log(`${p.severity === "error" ? pc.red("✗") : pc.yellow("⚠")} ${p.id ?? p.path}: ${p.message}`);
    const errors = problems.filter((p) => p.severity === "error").length;
    if (!problems.length) ok(`${nodes.length} nodes, consistent with spec ${SPEC_VERSION}`);
    else console.log(pc.dim(`\n${errors} error(s), ${problems.length - errors} warning(s) in ${nodes.length} nodes`));
    if (errors) process.exitCode = 1;
    if (o.current) {
      const r = await checkCurrent(cfg, (m) => console.log(pc.dim(m)));
      if (printCurrent(r, { strict: o.strict, pinned: await pinnedLabel(cfg) })) process.exitCode = 1;
    }
  });

// ---------------------------------------------------------------- queries
program
  .command("ls")
  .description("list KB nodes")
  .option("-t, --type <type>", "filter by node type (Page, Endpoint, Requirement, …)")
  .action(async (o: { type?: string }) => {
    const idx = await reindex(await loadConfig());
    const rows = idx.list(o.type);
    for (const r of rows) console.log(`${pc.dim(r.type.padEnd(12))} ${r.id.padEnd(42)} ${r.title} ${statusTag(r.status)}`);
    console.log(pc.dim(`\n${rows.length} node(s)`));
    idx.close();
  });

program
  .command("show <id>")
  .description("show a node and its relationships")
  .action(async (id: string) => {
    const cfg = await loadConfig();
    const idx = await reindex(cfg);
    const n = idx.get(id);
    if (!n) return fail(`no node ${id}`);
    console.log(`${pc.bold(String(n.title))}  ${pc.dim(id)}  ${statusTag(String(n.status))}`);
    console.log(pc.dim(path.join(rel(cfg.kbAbs), String(n.path))));
    for (const e of idx.out(id)) console.log(`  → ${e.rel.padEnd(12)} ${e.id}`);
    for (const e of idx.in(id)) console.log(`  ← ${e.rel.padEnd(12)} ${e.id}`);
    idx.close();
  });

program
  .command("search <terms...>")
  .description("search titles and content")
  .action(async (q: string[]) => {
    const idx = await reindex(await loadConfig());
    for (const r of idx.search(q)) console.log(`${r.id.padEnd(42)} ${r.title}\n  ${pc.dim(r.snip)}`);
    idx.close();
  });

// ---------------------------------------------------------------- environment
program
  .command("plugins")
  .description("list discovery plugins")
  .action(async () => {
    const cfg = await loadConfig().catch(() => undefined);
    const configured = new Set(cfg?.discovery.plugins ?? []);
    for (const [name, p] of Object.entries(BUILTIN_PLUGINS))
      console.log(`${configured.has(name) ? pc.green("●") : pc.dim("○")} ${name.padEnd(10)} ${p.id.padEnd(22)} ${pc.dim(p.mode)}  ${p.description}`);
    for (const ext of [...configured].filter((n) => !BUILTIN_PLUGINS[n])) {
      try {
        const p = await loadPlugin(ext, cfg!.root);
        console.log(`${pc.green("●")} ${ext.padEnd(10)} ${p.id.padEnd(22)} ${pc.dim(p.mode)}  ${p.description}`);
      } catch (e) {
        console.log(`${pc.red("✗")} ${ext}: ${(e as Error).message}`);
      }
    }
  });

program
  .command("doctor")
  .description("check configuration, KB manifest and LLM providers")
  .action(async () => {
    const cfg = await loadConfig();
    ok(`config: ${path.join(cfg.root, CONFIG_FILE)}`);
    console.log(`  repo: ${cfg.repoAbs}${existsSync(cfg.repoAbs) ? "" : pc.red(" (missing)")}`);
    const m = await readManifest(cfg.kbAbs);
    console.log(`  kb:   ${cfg.kbAbs} ${m ? pc.dim(`(spec ${m.spec}, view ${m.view}, product ${m.product})`) : pc.dim("(no kb.yaml yet: the first kbx discover, intake or interview creates it)")}`);
    console.log(`  discovery plugins: ${cfg.discovery.plugins.join(", ")}`);
    // the crawl is half of brownfield discovery: check it can really start a browser
    const br = await runtimeBrowser({ repo: cfg.repoAbs, browser: recordConfig(cfg).browser });
    const crawls = cfg.discovery.plugins.includes("runtime");
    if (br.browser) console.log(`  runtime crawler: ${pc.green(`ready (${br.browser})`)}${crawls ? "" : pc.dim(" — add \"runtime\" to discovery.plugins to crawl the running app")}`);
    else {
      console.log(`  runtime crawler: ${(crawls ? pc.red : pc.dim)("no browser could be started")} ${pc.dim("— install Edge or Chrome, or run: npx playwright install chromium")}`);
      for (const e of br.errors) console.log(pc.dim(`    ${e.slice(0, 160)}`));
    }
    const profiles = Object.keys(cfg.llm.profiles ?? {});
    if (profiles.length) console.log(`  llm profile: ${pc.bold(cfg.llm.activeProfile ?? "(none: base routes)")} ${pc.dim(`of ${profiles.join(", ")} — switch with --llm <name> or KBX_LLM`)}`);
    const approved = cfg.llm.cloud ?? [];
    console.log(
      `  localOnly: ${
        cfg.llm.localOnly
          ? approved.length
            ? pc.yellow(`true, except approved cloud service(s): ${approved.join(", ")}`)
            : pc.green("true (code never leaves this machine)")
          : pc.yellow("false (cloud providers allowed)")
      }`,
    );
    const router = llmRouter(cfg);
    const down = new Set<string>();
    for (const task of LLM_TASKS) {
      try {
        const p = router.for(task);
        if (!p) {
          console.log(`  ${task.padEnd(10)} ${pc.dim("not routed (step skipped)")}`);
          continue;
        }
        const up = await p.ping();
        if (!up) down.add(p.name);
        const pc0 = cfg.llm.providers[p.name];
        const model = pc0?.kind === "kiro" ? pc.dim(` model ${pc0.model ?? "Kiro's default (pick one: kbx kiro models --set)"}`) : "";
        console.log(`  ${task.padEnd(10)} ${p.name} ${p.isLocal ? pc.dim("(local)") : pc.yellow("(cloud)")} ${up ? pc.green("reachable") : pc.red("unreachable")}${model}`);
      } catch (e) {
        console.log(`  ${task.padEnd(10)} ${pc.red((e as Error).message)}`);
      }
    }
    for (const name of down) {
      const p = cfg.llm.providers[name];
      const local = p?.kind === "openai-compatible" ? p : undefined;
      if (p?.kind === "kiro" || p?.kind === "command") {
        console.log(pc.dim(`  → "${name}": ${p.command} did not answer --version. Install it and make sure it is on PATH${p.kind === "kiro" ? "; then kiro-cli login, and kbx kiro init for the kbx agents" : ""}.`));
        continue;
      }
      console.log(pc.dim(`  → "${name}"${local ? ` (${local.baseUrl}, model ${local.model})` : ""} is not running: scanning, checks, the interview and the studio work without it; summaries, intake, feature proposals, story narratives and the agent wait for it.`));
      if (local && /:11434\b/.test(local.baseUrl)) console.log(pc.dim(`    Ollama: ollama serve, then ollama pull ${local.model}`));
    }
    // where the KB stands, and what to do next
    const store = new KbStore(cfg.kbAbs);
    const { nodes, issues } = existsSync(cfg.kbAbs) ? await store.loadAll() : { nodes: [], issues: [] };
    const { Git } = await import("@kbx/flow");
    const repoRoot = await new Git(cfg.root).root().catch(() => undefined);
    const branch = repoRoot ? await new Git(repoRoot).currentBranch().catch(() => "?") : undefined;
    console.log(`  git: ${repoRoot ? `${repoRoot} ${pc.dim(`(branch ${branch})`)}` : pc.dim("not a git repository (change requests and kbx work need one)")}`);
    const kbIgnored = await kbIgnoredByGit(cfg.kbAbs);
    if (kbIgnored) warn(`git ignores the KB folder (${kbIgnored}): remove it from .gitignore so the KB is versioned`);
    const problems = checkKb(nodes, issues).filter((p) => p.severity === "error").length;
    console.log(`  nodes: ${nodes.length}${problems ? pc.red(` · ${problems} error(s): kbx check`) : ""}`);
    const hint = reviewHint(nodes);
    if (hint) console.log(`  ${hint.replace(/ → .*$/, "")}`);
    const open = openQuestions(nodes, await readAnswers(store)).filter((q) => !q.optional).length;
    console.log(`\nNext:`);
    for (const s of suggestNext({ nodes, openQuestions: open, git: !!repoRoot, kbIgnored })) console.log(`  ${pc.bold(s.cmd.padEnd(22))} ${pc.dim(s.why)}`);
  });

registerFlowCommands(program);
registerAgentCommands(program);
registerExportCommands(program);
registerReviewCommands(program);
registerKiroCommands(program);
registerStepCommands(program);
registerReportCommands(program);
registerFindingsCommands(program, reindex);
registerReadyCommand(program);
registerUnderstandCommand(program);
registerPrivacyCommands(program);
program.addHelpText(
  "after",
  `
Building a KB for an existing application, step by step (kbx status shows where each stands):
  1 kbx connect     settings, KB folder, models and browser
  2 kbx map         read the code: pages, APIs, data, services
  3 kbx watch       walk the running app (--auto) or record a workflow; logging in happens here
  4 kbx group       features, modules and capabilities, for you to approve
  5 kbx understand  a model reads the code of each workflow; every claim is checked against it
  6 kbx verify      check every page against the code and the recordings
  7 kbx ask         the questions the code cannot answer; with files, your documents
  8 kbx book        summaries, BRD and TDD sections, documents

Reports, each with its own levels (critical, high, medium, low):
  kbx sla           speed: slow API calls and screens, failures, likely causes, a fix
  kbx debt          technical debt: packages, large files, circular imports, copied code, untested workflows
  kbx security      signs of risk: secrets (place only), install scripts, typosquats, obfuscated code, access checks`,
);
registerRecordCommands(
  program,
  (cfg, store, plugins, options) => runPlugins(cfg, store, plugins, options),
  async (cfg, store) => docs(store, await requireManifest(cfg)),
);

// ---------------------------------------------------------------- helpers

/** Document sections still empty or TBD, per page, with what fills them. */
async function printDocGaps(cfg: ResolvedConfig, manifest: Manifest, nodes: KbNode[]) {
  const templates = (await listTemplates(cfg.kbAbs)).filter((t) => docsOf(manifest).includes(t.name));
  const gaps = fillGaps(await Promise.all(templates.map(async (t) => ({ name: t.name, text: await readFile(t.file, "utf8") }))), nodes);
  if (!gaps.length) {
    ok("documents: every generated section has content");
    return;
  }
  const byNode = new Map<string, typeof gaps>();
  for (const g of gaps) byNode.set(g.node.fm.id, [...(byNode.get(g.node.fm.id) ?? []), g]);
  console.log(pc.bold(`Document sections to fill (${gaps.length}):`));
  for (const [id, gs] of byNode) {
    console.log(`  ${pc.bold(id)} ${pc.dim(`(${gs[0]!.node.path})`)}`);
    for (const g of gs) console.log(`    ${g.why === "missing" ? pc.yellow("○ not written") : pc.magenta("✍ TBD       ")} ${g.fill.heading} ${pc.dim(`[${g.template}, from ${g.fill.from}]`)}`);
  }
  const missing = gaps.filter((g) => g.why === "missing").length;
  console.log(pc.dim(`  ${missing ? "not written: run `kbx discover -p docs` (needs a model). " : ""}TBD: add a source (\`kbx intake\`), answer \`kbx interview\`, or write the section on the page.\n`));
}

async function enrich(cfg: ResolvedConfig, store: KbStore, force: boolean) {
  let llm;
  try {
    llm = llmRouter(cfg).for("summarize");
  } catch (e) {
    return fail((e as Error).message);
  }
  if (!llm) return warn("llm.routes.summarize is not set; skipping summaries.");
  if (!(await llm.ping())) return warn(`LLM provider "${llm.name}" is not reachable; skipping summaries. Run "kbx doctor".`);
  const took = (t: number) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s} s` : `${Math.round(s / 60)} min`; };
  let t = Date.now();
  const er = await enrichSummaries({ store, repo: cfg.repoAbs, llm, force, onProgress: tty((id, i, n) => `summarising ${i}/${n} ${id}`) });
  clearLine();
  ok(`summaries: ${er.enriched.length} written, ${er.failed.length} failed in ${took(t)} (${llm.name}${llm.isLocal ? ", local" : ", cloud"})`);
  for (const f of er.failed.slice(0, 5)) console.log(pc.red(`  ✗ ${f.id}: ${f.error}`));

  // for the documents: a use case per feature and an overview of the system, from what the KB now holds
  let gen;
  try {
    gen = llmRouter(cfg).for("generate");
  } catch (e) {
    return warn(`use cases skipped: ${(e as Error).message}`);
  }
  if (!gen) return warn("llm.routes.generate is not set; skipping use cases and the system overview.");
  t = Date.now();
  const uc = await writeUseCases({ store, llm: gen, force, onProgress: tty((id, i, n) => `use case ${i}/${n} ${id}`) });
  clearLine();
  const ov = await writeOverview({ store, llm: gen, force });
  const ucTook = took(t);
  t = Date.now();
  const cs = await writeComponentSpecs({ store, llm: gen, force, onProgress: tty((id, i, n) => `component spec ${i}/${n} ${id}`) });
  clearLine();
  ok(`use cases: ${uc.written.length} written, ${uc.current.length} current, ${uc.failed.length} failed · system overview: ${ov.written.length ? "written" : ov.current.length ? "current" : ov.failed.length ? "failed" : "skipped"} in ${ucTook} (${gen.name})`);
  ok(`component specs: ${cs.written.length} written, ${cs.current.length} current, ${cs.failed.length} failed${cs.kept.length ? `, ${cs.kept.length} kept (edited by hand)` : ""} in ${took(t)}`);
  for (const f of [...uc.failed, ...ov.failed, ...cs.failed].slice(0, 5)) console.log(pc.red(`  ✗ ${f.id}: ${f.error}`));
  const noLinks = uc.kept.filter((k) => k.why.startsWith("no screens")).length;
  if (noLinks) console.log(pc.dim(`  ${noLinks} feature(s) have no linked screens or APIs yet, so no use case`));
}

async function docs(store: KbStore, manifest: Manifest, only?: string[], layouts?: string[]) {
  const r = await generateDocs({ store, manifest, only, layouts });
  clearLine();
  const dirs = ["_docs", ...(layouts ?? (only ? [] : manifest.layouts)).map(layoutDir)].map((d) => path.relative(process.cwd(), store.abs(d)) || d);
  ok(`documents: ${r.written.length} written, ${r.unchanged.length} unchanged${r.removed.length ? `, ${r.removed.length} removed (their page is gone or retired)` : ""} ${pc.dim(`(${dirs.join(", ")})`)}`);
  for (const w of r.warnings) console.log(pc.yellow(`  ⚠ ${w}`));
}

function printReconcile(r: ReconcileReport) {
  console.log(
    `    created ${pc.green(r.created.length)} · updated ${pc.yellow(r.updated.length)} · unchanged ${r.unchanged} · stale ${pc.magenta(r.stale.length)}${r.revived.length ? ` · revived ${r.revived.length}` : ""}`,
  );
  if (r.changed.length) console.log(pc.yellow(`    🔄 ${r.changed.length} verified node(s) changed in code and need re-review: ${r.changed.join(", ")}`));
  for (const i of r.issues) console.log(pc.red(`    ✗ ${i.path}: ${i.message}`));
}

async function reportDangling(cfg: ResolvedConfig) {
  const idx = await reindex(cfg);
  const d = idx.dangling();
  idx.close();
  if (d.length) warn(`${d.length} edge(s) point to missing nodes (run "kbx check")`);
}

async function requireManifest(cfg: ResolvedConfig): Promise<Manifest> {
  const m = await readManifest(cfg.kbAbs);
  if (m) return m;
  // KBs created before the manifest existed: create one rather than failing
  const product = await guessProduct(cfg.repoAbs);
  console.log(pc.dim(`created ${path.join(rel(cfg.kbAbs), "kb.yaml")} (product "${product}"; rename it there)`));
  return writeManifest(cfg.kbAbs, { product });
}

async function guessProduct(repo: string) {
  const pkg = await readFile(path.join(repo, "package.json"), "utf8").catch(() => "");
  return pkg.match(/"name"\s*:\s*"([^"]+)"/)?.[1]?.replace(/^@[^/]+\//, "") ?? path.basename(repo);
}

async function reindex(cfg: ResolvedConfig) {
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const idx = KbIndex.at(cfg.workAbs);
  idx.rebuild(nodes);
  return idx;
}

async function ensureGitignore(dir: string, workDir: string) {
  const f = path.join(dir, ".gitignore");
  const cur = existsSync(f) ? await readFile(f, "utf8") : "";
  if (!cur.split(/\r?\n/).includes(`${workDir}/`)) await writeFile(f, cur + (cur && !cur.endsWith("\n") ? "\n" : "") + `${workDir}/\n`);
}

/** Progress callback that only draws on interactive terminals. */
// the last progress line and when it was shown: a step that runs long shows how long it has been going
let ttyLast: { text: string; at: number } | undefined;
let ttyTimer: NodeJS.Timeout | undefined;
function tty<A extends unknown[]>(fmt: (...a: A) => string) {
  return (...a: A) => {
    const text = fmt(...a);
    debugLog(text, true);
    if (!process.stdout.isTTY) return;
    ttyLast = { text: text.slice(0, 90), at: Date.now() };
    process.stdout.write(`\r  ${pc.dim(ttyLast.text)}\x1b[K`);
    ttyTimer ??= setInterval(() => {
      const s = ttyLast ? Math.round((Date.now() - ttyLast.at) / 1000) : 0;
      if (ttyLast && s >= 10) process.stdout.write(`\r  ${pc.dim(`${ttyLast.text} (${s} s)`)}\x1b[K`);
    }, 5000).unref();
  };
}
const clearLine = () => {
  ttyLast = undefined;
  if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
};
const rel = (p: string) => path.relative(process.cwd(), p) || ".";
const ok = (m: string) => console.log(`${pc.green("✓")} ${m}`);
const warn = (m: string) => console.log(`${pc.yellow("⚠")} ${m}`);
function fail(m: string) {
  console.error(`${pc.red("✗")} ${m}`);
  process.exitCode = 1;
}
function statusTag(s: string) {
  const c: Record<string, (x: string) => string> = { verified: pc.green, changed: pc.yellow, stale: pc.magenta, "needs-review": pc.cyan, proposed: pc.blue, approved: pc.blue };
  return (c[s] ?? pc.dim)(`[${s}]`);
}

program.parseAsync().catch((e: Error) => {
  debugLog(`error: ${e.stack ?? e.message}`, true);
  fail(e.message);
});

/**
 * kbx verify, the process diagrams: edits whose box is gone, boxes whose page is gone or retired, what is new
 * since the last verify, what is still to record. Keeps the snapshot in kb/_process/<feature>.json (with the
 * person's edits), so the next drawing marks what is new.
 */
async function verifyProcesses(store: KbStore, dryRun: boolean): Promise<void> {
  const { nodes } = await store.loadAll();
  const book = await loadBookData(store.root);
  const checks = checkProcesses(new Graph(nodes), { data: book.process, claims: book.understanding?.workflows });
  if (!checks.length) return;
  const toRecord = checks.reduce((n, c) => n + c.unseen, 0);
  const problems = checks.filter((c) => c.outdated.length || c.stale.length);
  ok(`process diagrams: ${checks.length} feature(s)${toRecord ? `, ${toRecord} path(s) still to record` : ""}${problems.length ? `, ${pc.yellow(`${problems.length} to look at`)}` : ""}`);
  for (const c of problems) {
    console.log(`  ${pc.yellow("⚠")} ${c.feature} (${c.title})`);
    if (c.outdated.length) console.log(`      an edit in kb/${PROCESS_DIR}/${c.feature}.json is for a box no longer drawn: ${c.outdated.join(", ")} (the code or the recordings changed; edit it again in the studio)`);
    if (c.stale.length) console.log(`      what these stood for is gone or retired: ${c.stale.join("; ")}`);
  }
  for (const c of checks.filter((x) => x.fresh.length)) console.log(pc.dim(`  new in ${c.title}: ${c.fresh.slice(0, 5).join("; ")}${c.fresh.length > 5 ? ` and ${c.fresh.length - 5} more` : ""}`));
  if (dryRun) return;
  const dir = path.join(store.root, PROCESS_DIR);
  await mkdir(dir, { recursive: true });
  for (const c of checks) {
    const file = path.join(dir, `${c.feature}.json`);
    const had = existsSync(file) ? (JSON.parse(await readFile(file, "utf8").catch(() => "{}")) as ProcessEdits) : {};
    if (JSON.stringify(had.snapshot ?? []) === JSON.stringify(c.snapshot)) continue;
    await writeFile(file, `${JSON.stringify({ ...had, snapshot: c.snapshot }, null, 2)}\n`, "utf8");
  }
}
