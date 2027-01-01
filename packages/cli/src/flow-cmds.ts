import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Command } from "commander";
import pc from "picocolors";
import { KbStore, type KbNode } from "@kbx/spec";
import { applyPlan, describeChange, diffKb, narrateStories, planChanges, specChanges } from "@kbx/planner";
import { llmRouter } from "./llm.js";
import {
  Git,
  acceptCr,
  approveCr,
  contextPack,
  createHost,
  crChanges,
  kbPathInRepo,
  listCrs,
  loadKbAt,
  openCr,
  planCr,
  startWork,
  submitCr,
  submitWork,
  syncWork,
  workDone,
  type FlowOptions,
  type GitHost,
} from "@kbx/flow";
import { loadConfig, type ResolvedConfig } from "./config.js";

const ok = (m: string) => console.log(`${pc.green("✓")} ${m}`);
const warn = (m: string) => console.log(`${pc.yellow("⚠")} ${m}`);
const note = (m: string) => console.log(`  ${pc.dim(m)}`);

export async function context(o: { push?: boolean } = {}): Promise<{ cfg: ResolvedConfig; f: FlowOptions }> {
  const cfg = await loadConfig();
  // pathspecs and rev:path lookups are relative to the repository root
  const git = new Git(await new Git(cfg.root).root());
  const store = new KbStore(cfg.kbAbs);
  const user = (await git.tryRun(["config", "user.name"]))?.trim() || undefined;
  let host: GitHost | undefined;
  const f: FlowOptions = {
    git,
    store,
    kbRel: await kbPathInRepo(git, cfg.kbAbs),
    repo: cfg.repoAbs,
    workDir: cfg.workAbs,
    push: o.push !== false && cfg.flow.push,
    remote: cfg.flow.host.remote,
    user,
    log: (m) => note(m),
    // created on first use: commands that never talk to the host need no token
    host: async () => (host ??= await createHost({ git, config: cfg.flow.host, workDir: cfg.workAbs })),
  };
  return { cfg, f };
}

/** The CR for the current branch when no id is given. */
async function crId(f: FlowOptions, id?: string): Promise<string> {
  if (id) return id;
  const branch = await f.git.currentBranch();
  const { nodes } = await f.store.loadAll();
  const crs = nodes.filter((n) => n.fm.type === "CR");
  const onBranch = crs.find((n) => n.fm.attrs.branch === branch);
  if (onBranch) return onBranch.fm.id;
  // on the main branch: the only CR still in flight
  const open = crs.filter((n) => n.fm.status === "proposed" || n.fm.status === "approved");
  if (open.length === 1) return open[0]!.fm.id;
  throw new Error(`no CR for branch ${branch}${open.length ? ` and ${open.length} open CRs` : ""}; pass a CR id (kbx cr list)`);
}

/** How a branch gets merged: its pull request on a hosting service, a local merge with plain git (the review is a file). */
export async function mergeHow(f: FlowOptions, branch: string, target?: string): Promise<{ plain: boolean; text: string }> {
  const host = f.host ? await f.host().catch(() => undefined) : undefined;
  if (host && host.kind !== "git") return { plain: false, text: "merge its pull request" };
  const into = target ?? (await f.git.defaultBranch(f.remote).catch(() => "main"));
  return { plain: true, text: `merge ${branch} into ${into} (git switch ${into} && git merge --no-ff ${branch})` };
}

export function registerFlowCommands(program: Command) {
  const cr = program.command("cr").description("spec-first change requests: open → edit the KB → submit → approve (plans the work) → accept");

  cr.command("new <title>")
    .description("open a change request: creates branch cr/<slug> and a CR page; then edit the KB on that branch")
    .option("--by <who>", "who requested it (default: git user.name)")
    .option("--summary <text>", "why the change is needed")
    .option("--base <branch>", "branch to start from (default: current)")
    .action(async (title: string, o: { by?: string; summary?: string; base?: string }) => {
      const { f } = await context();
      const r = await openCr(f, { title, requestedBy: o.by, summary: o.summary, base: o.base });
      ok(`${pc.bold(r.id)} on branch ${pc.cyan(r.branch)} ${pc.dim(path.posix.join(f.kbRel, r.path))}`);
      note("Edit the KB on this branch (kbx studio, or any editor), then: kbx cr submit");
    });

  cr.command("diff [id]")
    .description("show the spec changes of a CR (default: the CR of the current branch)")
    .action(async (id?: string) => {
      const { f } = await context();
      const n = (await f.store.loadAll()).nodes.find((x) => x.fm.id === id) ?? (await nodeOf(f, await crId(f, id)));
      const { changes, baseRev } = await crChanges(f, n);
      console.log(pc.dim(`against ${baseRev.slice(0, 10)}`));
      if (!changes.length) return note("no spec changes yet");
      for (const c of changes) console.log(`  ${kindMark(c.kind)} ${pc.bold(c.id)} ${pc.dim(c.type)} ${describeChange(c).join("; ")}`);
    });

  cr.command("submit [id]")
    .description("mark the changed nodes proposed, list them on the CR, push and open/update the pull request")
    .option("--draft", "open the pull request as a draft")
    .option("--no-push", "commit locally only")
    .action(async (id: string | undefined, o: { draft?: boolean; push: boolean }) => {
      const { f } = await context({ push: o.push });
      const r = await submitCr(f, await crId(f, id), { draft: o.draft });
      ok(`${r.changes.length} spec change(s) submitted; ${r.proposed.length} node(s) now proposed`);
      for (const w of r.warnings) warn(w);
      if (r.pr) ok(`review: ${pc.cyan(r.pr.url)}`);
      else note("not pushed (no remote, or --no-push / flow.push=false)");
      note("When reviewers approve: kbx cr approve");
    });

  cr.command("approve [id]")
    .description("record approval (from the pull request, or --by for plain git), mark nodes approved, plan epic/stories/tasks")
    .option("--by <names...>", "approvers (plain git, or in addition to the pull request's)")
    .option("--force", "approve without pull-request approvals / after later edits")
    .action(async (id: string | undefined, o: { by?: string[]; force?: boolean }) => {
      const { f } = await context();
      const r = await approveCr(f, await crId(f, id), o);
      ok(`approved by ${r.approvedBy.join(", ")}: ${r.approved.length} node(s) approved`);
      printPlan(r.plan, r.report);
      const first = r.plan.stories[0]?.id ?? "<STORY-id>";
      const merge = await mergeHow(f, await f.git.currentBranch());
      note(`Next: ${merge.text}, then build each story: kbx agent run ${first} (or kbx work start ${first} to build it yourself)`);
    });

  cr.command("plan [id]")
    .description("re-plan an approved CR (human edits to work items are kept)")
    .action(async (id?: string) => {
      const { f } = await context();
      const { plan, report } = await planCr(f, await crId(f, id));
      printPlan(plan, report);
      await f.git.commit(`kbx: re-plan ${plan.epic.id}`, [f.kbRel || "."]);
    });

  cr.command("list")
    .alias("ls")
    .description("change requests with their status and work progress")
    .action(async () => {
      const { f } = await context();
      const rows = await listCrs(f);
      if (!rows.length) return note("no change requests (kbx cr new <title>)");
      for (const r of rows) {
        const work = Object.entries(r.work).map(([k, v]) => `${k} ${v}`).join(", ");
        console.log(`  ${pc.bold(r.id)} ${pc.blue(`[${r.status}]`)} ${r.state} ${pc.dim(`${r.changes} change(s)${work ? ` · stories: ${work}` : ""}${r.branch ? ` · ${r.branch}` : ""}`)}`);
        if (r.pr) console.log(`    ${pc.dim(r.pr)}`);
      }
    });

  cr.command("accept [id]")
    .description("after the work is merged and verified: write the change back into the KB (what was asked and changed, criteria linked to their tests, work done) and mark the CR's approved nodes verified")
    .option("--force", "accept although something blocks it (not code that changed since it was read); needs --reason")
    .option("--reason <text>", "why it is accepted all the same (kept on the CR)")
    .action(async (id: string | undefined, o: { force?: boolean; reason?: string }) => {
      const { f } = await context();
      const r = await acceptCr(f, await crId(f, id), o);
      const wb = r.writeBack;
      if (r.blocked.length) {
        warn(`not accepted: ${r.blocked.length} thing(s) stop it`);
        for (const b of r.blocked) console.log(`    ${pc.bold(b.id)}: ${b.reason}${b.forceable === false ? pc.red(" (cannot be forced)") : ""}`);
        if (wb?.automatic.length) note(`once it passes, accepting writes: ${wb.automatic.map((a) => a.id).join(", ")}`);
        for (const w of r.readyWarnings ?? []) warn(`next to the change: ${w}`);
        if (r.blocked.some((b) => b.forceable !== false)) note('fix them, or accept all the same: --force --reason "..."');
        process.exitCode = 1;
        return;
      }
      ok(`${r.verified.length} node(s) verified${r.forced ? pc.yellow(` (forced: ${r.forced})`) : ""}`);
      for (const a of wb?.automatic ?? []) console.log(`    ${pc.green("+")} ${pc.bold(a.id)}: ${a.what}`);
      if (wb?.proposed.length) {
        warn(`${wb.proposed.length} page(s) next to the change to check (listed on the CR under "Check these after the change"):`);
        for (const p of wb.proposed.slice(0, 12)) console.log(`    ${pc.bold(p.id)}`);
      }
      if (r.humanOnly.length) note(`accepted on your review alone (nothing machine-checkable): ${r.humanOnly.join(", ")}`);
      for (const w of r.readyWarnings ?? []) warn(`next to the change: ${w}`);
    });

  const work = program.command("work").description("build work items: start (branch + context pack) → submit (pull request)");

  work
    .command("start <id>")
    .description("start a Story/Task/Bug: branch work/<story>, state in-progress, context pack for the builder")
    .option("--no-branch", "stay on the current branch")
    .action(async (id: string, o: { branch: boolean }) => {
      const { f } = await context();
      const r = await startWork(f, id, { branch: o.branch });
      ok(`${pc.bold(id)} in progress on ${pc.cyan(r.branch)}`);
      ok(`context pack: ${pc.cyan(path.relative(process.cwd(), r.pack))} ${pc.dim(`(${r.spec.length} spec node(s))`)}`);
      note(`When done: kbx work submit ${id}`);
    });

  work
    .command("submit <id>")
    .description("state in-review, push the branch, open/update its pull request")
    .option("--draft", "open the pull request as a draft")
    .option("--target <branch>", "branch to merge into (default: the default branch)")
    .option("--no-push", "commit locally only")
    .action(async (id: string, o: { draft?: boolean; target?: string; push: boolean }) => {
      const { f } = await context({ push: o.push });
      const branch = await f.git.currentBranch();
      const r = await submitWork(f, id, o);
      ok(`${pc.bold(id)} in review`);
      const merge = await mergeHow(f, branch, o.target);
      if (r.pr) ok(`${merge.plain ? "review" : "pull request"}: ${pc.cyan(r.pr.url)}`);
      note(`Next: ${merge.text}, then: kbx sync`);
    });

  work
    .command("pack <id>")
    .description("print (or write) the context pack for a work item")
    .option("-o, --out <file>", "write to a file")
    .option("--base <rev>", "show what changed since this revision (default: the revision its CR was approved against)")
    .action(async (id: string, o: { out?: string; base?: string }) => {
      const { f } = await context();
      const pack = await contextPack(f, id, { base: o.base });
      if (!o.out) return void process.stdout.write(pack.markdown);
      await mkdir(path.dirname(path.resolve(o.out)), { recursive: true });
      await writeFile(o.out, pack.markdown, "utf8");
      ok(`wrote ${o.out}${pack.baseRev ? pc.dim(` (changes since ${pack.baseRev.slice(0, 10)})`) : ""}`);
    });

  work
    .command("narrate [ids...]")
    .description("write a user-story narrative (As a …, I want …, so that …) on planned stories with the 'generate' LLM route")
    .option("--force", "rewrite narratives whose inputs did not change (hand-edited ones are always kept)")
    .option("--no-commit", "leave the changes uncommitted")
    .action(async (ids: string[], o: { force?: boolean; commit: boolean }) => {
      const { cfg, f } = await context();
      const llm = llmRouter(cfg).for("generate"); // throws when a cloud model is routed while llm.localOnly is true
      if (!llm) throw new Error("llm.routes.generate is not set in kbx.config.json");
      if (!(await llm.ping())) throw new Error(`LLM provider "${llm.name}" is not reachable. Run "kbx doctor".`);
      const tty = process.stdout.isTTY;
      const r = await narrateStories({
        store: f.store,
        llm,
        only: ids.length ? ids : undefined,
        force: o.force,
        onProgress: (id, i, n) => tty && process.stdout.write(`\r\x1b[K  ${pc.dim(`narrating ${i}/${n} ${id}`)}`),
      });
      if (tty) process.stdout.write("\r\x1b[K");
      ok(`narratives: ${r.written.length} written, ${r.current.length} up to date, ${r.kept.length} kept, ${r.failed.length} failed (${llm.name}${llm.isLocal ? ", local" : ", cloud"})`);
      for (const k of r.kept) note(`${k.id}: ${k.why}`);
      for (const x of r.failed) console.log(pc.red(`  ✗ ${x.id}: ${x.error}`));
      if (r.written.length && o.commit) {
        const sha = await f.git.commit(`kbx: narrate ${r.written.length} stor${r.written.length === 1 ? "y" : "ies"}`, [f.kbRel || "."]);
        if (sha) note(`committed ${sha.slice(0, 10)}`);
      }
    });

  work
    .command("done <id>")
    .description("work merged without a pull request (by hand, or in another repository): mark it done, with the commit it is in; states roll up as with sync")
    .option("--commit <sha>", "the commit of the application the work is in")
    .action(async (id: string, o: { commit?: string }) => {
      const { f } = await context();
      const changes = await workDone(f, id, o);
      for (const c of changes) console.log(`  ${pc.bold(c.id)} ${c.from} → ${pc.green(c.to)} ${pc.dim(c.why)}`);
      ok(changes.length ? `${changes.length} state change(s) committed` : "already done");
      for (const c of changes.filter((x) => x.id.startsWith("CR-") && x.to === "done")) note(`${c.id} is built: kbx map, kbx verify, then kbx cr accept ${c.id}`);
    });

  program
    .command("sync")
    .description("update work-item states from pull requests (merged → done) and roll them up to stories, epics and CRs")
    .action(async () => {
      const { f } = await context();
      const changes = await syncWork(f);
      if (!changes.length) return ok("everything up to date");
      for (const c of changes) console.log(`  ${pc.bold(c.id)} ${c.from} → ${pc.green(c.to)} ${pc.dim(c.why)}`);
      ok(`${changes.length} state change(s) committed`);
      for (const c of changes.filter((x) => x.id.startsWith("CR-") && x.to === "done")) note(`${c.id} is built: kbx verify, then kbx cr accept ${c.id}`);
    });

  program
    .command("plan")
    .description("plan the KB changes since a git revision without a CR (e.g. a to-be branch)")
    .option("--base <rev>", "compare against this revision", "HEAD")
    .option("--key <key>", "stable plan key (default: current branch)")
    .option("--title <title>", "epic title")
    .option("--dry-run", "print the plan only")
    .action(async (o: { base: string; key?: string; title?: string; dryRun?: boolean }) => {
      const { f } = await context();
      const base = (await loadKbAt(f.git, o.base, f.kbRel)).nodes;
      const { nodes } = await f.store.loadAll();
      const changes = specChanges(diffKb(base, nodes));
      if (!changes.length) return note(`no spec changes since ${o.base}`);
      const key = o.key ?? (await f.git.currentBranch());
      const plan = planChanges({ nodes, changes, key, title: o.title ?? `Changes on ${key}` });
      if (o.dryRun) return printPlan(plan);
      printPlan(plan, await applyPlan(f.store, plan));
    });
}

async function nodeOf(f: FlowOptions, id: string): Promise<KbNode> {
  const n = (await f.store.loadAll()).nodes.find((x) => x.fm.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
}

const kindMark = (k: string) => (k === "added" ? pc.green("+") : k === "removed" ? pc.red("−") : pc.yellow("~"));

function printPlan(plan: ReturnType<typeof planChanges>, report?: Awaited<ReturnType<typeof applyPlan>>) {
  ok(`${pc.bold(plan.epic.id)}: ${plan.epic.title}`);
  for (const s of plan.stories) {
    console.log(`  ${pc.bold(s.id)} ${s.title}`);
    for (const t of plan.tasks.filter((t) => t.edges?.part_of?.[0] === s.id)) console.log(`    ${pc.dim("·")} ${t.title}`);
  }
  if (plan.docOnly.length) note(`documentation only (no work): ${plan.docOnly.map((c) => c.id).join(", ")}`);
  for (const w of plan.warnings) warn(w);
  if (report) note(`created ${report.created.length} · updated ${report.updated.length} · unchanged ${report.unchanged} · stale ${report.stale.length}`);
}
