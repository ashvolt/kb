import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import pc from "picocolors";
import { KbIndex, KbStore, SPEC_VERSION, checkKb, checkSpecCompat, readManifest, writeManifest, type Manifest, type ReconcileReport } from "@kbx/spec";
import { BUILTIN_PLUGINS, enrichSummaries, loadPlugin, runDiscovery } from "@kbx/discovery";
import { generateDocs, listTemplates } from "@kbx/docs";
import { LLM_TASKS, LlmRouter } from "@kbx/llm";
import { CONFIG_FILE, ConfigSchema, loadConfig, writeConfig, type ResolvedConfig } from "./config.js";

const program = new Command();
program.name("kbx").description("Knowledge base for your application: discover → document → plan → build").version("0.1.0");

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
    await writeConfig(dir, cfg);
    const kbAbs = path.resolve(dir, o.kb);
    const product = o.product ?? (await guessProduct(path.resolve(dir, o.repo)));
    if (!(await readManifest(kbAbs))) await writeManifest(kbAbs, { product });
    await ensureGitignore(dir, cfg.workDir);
    ok(`wrote ${CONFIG_FILE} and ${path.join(o.kb, "kb.yaml")} (spec ${SPEC_VERSION}, product "${product}")`);
    console.log(`  LLM: local-only by default (Ollama at ${pc.cyan("http://localhost:11434/v1")}).`);
    console.log(`  Next: ${pc.bold("kbx discover")}`);
  });

// ---------------------------------------------------------------- discover
program
  .command("discover")
  .description("run discovery plugins and reconcile their output into the KB, then regenerate documents")
  .option("-p, --plugin <name...>", "plugins to run (default: discovery.plugins from config)")
  .option("--enrich", "write plain-language summaries with the 'summarize' LLM route")
  .option("--force-enrich", "re-summarise nodes that already have a generated summary")
  .option("--no-docs", "skip regenerating composed documents")
  .action(async (o: { plugin?: string[]; enrich?: boolean; forceEnrich?: boolean; docs: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const store = new KbStore(cfg.kbAbs);
    const plugins = await Promise.all((o.plugin ?? cfg.discovery.plugins).map((p) => loadPlugin(p, cfg.root)));
    const runs = await runDiscovery({
      plugins,
      repo: cfg.repoAbs,
      kb: store,
      workDir: cfg.workAbs,
      options: cfg.discovery.options,
      llm: new LlmRouter(cfg.llm),
      progress: tty((m) => m),
    });
    clearLine();
    for (const r of runs) {
      ok(`${pc.bold(r.plugin.id)} ${pc.dim(r.plugin.mode)} ${pc.dim(Object.entries(r.result.stats ?? {}).map(([k, v]) => `${k}=${v}`).join(" "))}`);
      printReconcile(r.report);
      for (const w of r.result.warnings.slice(0, 8)) console.log(pc.yellow(`    ⚠ ${w}`));
      if (r.result.warnings.length > 8) console.log(pc.yellow(`    … ${r.result.warnings.length - 8} more`));
    }

    if (o.enrich || o.forceEnrich) await enrich(cfg, store, !!o.forceEnrich);
    if (o.docs) await docs(store, manifest);
    await reportDangling(cfg);
  });

// ---------------------------------------------------------------- docs
program
  .command("docs")
  .description("render composed documents (BRD, functional spec, HLD, LLD, WBS, traceability, test strategy) into kb/_docs")
  .option("--only <name...>", "render only these templates")
  .option("--list", "list available templates")
  .action(async (o: { only?: string[]; list?: boolean }) => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    if (o.list) {
      for (const t of await listTemplates(cfg.kbAbs))
        console.log(`${t.name.padEnd(18)} ${t.title.padEnd(36)} ${pc.dim(t.source)}${manifest.docs.includes(t.name) || t.name === "index" ? "" : pc.dim(" (not in kb.yaml docs)")}`);
      return;
    }
    await docs(new KbStore(cfg.kbAbs), manifest, o.only);
  });

// ---------------------------------------------------------------- studio
program
  .command("studio")
  .description("open the local studio: edit pages WYSIWYG, read composed docs, board, graph, whiteboards, review queue")
  .option("-p, --port <port>", "port", "4321")
  .option("--host <host>", "interface to bind; anything but localhost enables team-server mode (token required)", "127.0.0.1")
  .option("--token <token>", "access token for team-server mode (generated when omitted)")
  .option("--user <name>", "your name, shown in the studio")
  .action(async (o: { port: string; host: string; token?: string; user?: string }) => {
    const cfg = await loadConfig();
    await requireManifest(cfg);
    const { startStudio } = await import("@kbx/studio");
    const s = await startStudio({ kbRoot: cfg.kbAbs, port: Number(o.port), host: o.host, token: o.token, user: o.user });
    ok(`studio running at ${pc.cyan(s.url)}`);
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
  .action(async () => {
    const cfg = await loadConfig();
    const manifest = await requireManifest(cfg);
    const compat = checkSpecCompat(manifest);
    if (compat) warn(compat);
    const { nodes, issues } = await new KbStore(cfg.kbAbs).loadAll();
    const problems = checkKb(nodes, issues);
    for (const p of problems) console.log(`${p.severity === "error" ? pc.red("✗") : pc.yellow("⚠")} ${p.id ?? p.path}: ${p.message}`);
    const errors = problems.filter((p) => p.severity === "error").length;
    if (!problems.length) ok(`${nodes.length} nodes, consistent with spec ${SPEC_VERSION}`);
    else console.log(pc.dim(`\n${errors} error(s), ${problems.length - errors} warning(s) in ${nodes.length} nodes`));
    if (errors) process.exitCode = 1;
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
  .command("impact <id>")
  .description("everything that depends on this node (change-request blast radius)")
  .option("-d, --depth <n>", "max hops", "4")
  .action(async (id: string, o: { depth: string }) => {
    const idx = await reindex(await loadConfig());
    if (!idx.get(id)) return fail(`no node ${id}`);
    const rows = idx.impact(id, Number(o.depth));
    console.log(`Changing ${pc.bold(id)} affects ${rows.length} node(s):`);
    for (const r of rows) console.log(`  ${"  ".repeat(r.depth - 1)}${pc.dim(`[${r.depth}]`)} ${pc.dim((r.type ?? "?").padEnd(12))} ${r.id} ${r.title ?? pc.red("(missing)")}`);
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
    console.log(`  kb:   ${cfg.kbAbs} ${m ? pc.dim(`(spec ${m.spec}, view ${m.view}, product ${m.product})`) : pc.red("(no kb.yaml: run kbx init)")}`);
    console.log(`  discovery plugins: ${cfg.discovery.plugins.join(", ")}`);
    console.log(`  localOnly: ${cfg.llm.localOnly ? pc.green("true (code never leaves this machine)") : pc.yellow("false (cloud providers allowed)")}`);
    const router = new LlmRouter(cfg.llm);
    for (const task of LLM_TASKS) {
      try {
        const p = router.for(task);
        if (!p) {
          console.log(`  ${task.padEnd(10)} ${pc.dim("not routed (step skipped)")}`);
          continue;
        }
        const up = await p.ping();
        console.log(`  ${task.padEnd(10)} ${p.name} ${p.isLocal ? pc.dim("(local)") : pc.yellow("(cloud)")} ${up ? pc.green("reachable") : pc.red("unreachable")}`);
      } catch (e) {
        console.log(`  ${task.padEnd(10)} ${pc.red((e as Error).message)}`);
      }
    }
  });

// ---------------------------------------------------------------- helpers

async function enrich(cfg: ResolvedConfig, store: KbStore, force: boolean) {
  let llm;
  try {
    llm = new LlmRouter(cfg.llm).for("summarize");
  } catch (e) {
    return fail((e as Error).message);
  }
  if (!llm) return warn("llm.routes.summarize is not set; skipping summaries.");
  if (!(await llm.ping())) return warn(`LLM provider "${llm.name}" is not reachable; skipping summaries. Run "kbx doctor".`);
  const er = await enrichSummaries({ store, repo: cfg.repoAbs, llm, force, onProgress: tty((id, i, n) => `summarising ${i}/${n} ${id}`) });
  clearLine();
  ok(`summaries: ${er.enriched.length} written, ${er.failed.length} failed (${llm.name}${llm.isLocal ? ", local" : ", cloud"})`);
  for (const f of er.failed.slice(0, 5)) console.log(pc.red(`  ✗ ${f.id}: ${f.error}`));
}

async function docs(store: KbStore, manifest: Manifest, only?: string[]) {
  const r = await generateDocs({ store, manifest, only });
  ok(`documents: ${r.written.length} written, ${r.unchanged.length} unchanged ${pc.dim(`(${path.relative(process.cwd(), store.abs("_docs")) || "_docs"})`)}`);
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
  warn(`no ${path.join(rel(cfg.kbAbs), "kb.yaml")}; creating it (product "${product}")`);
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
function tty<A extends unknown[]>(fmt: (...a: A) => string) {
  return (...a: A) => {
    if (process.stdout.isTTY) process.stdout.write(`\r  ${pc.dim(fmt(...a).slice(0, 100))}\x1b[K`);
  };
}
const clearLine = () => process.stdout.isTTY && process.stdout.write("\r\x1b[K");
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

program.parseAsync().catch((e: Error) => fail(e.message));
