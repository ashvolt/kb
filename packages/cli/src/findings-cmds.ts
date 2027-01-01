/**
 * kbx findings: the findings register (exact comparisons of code with code) and the queue of what needs a
 * decision; kbx findings set: a person's decision or answer, asked again when the code under it changes.
 * kbx impact <target>: what changing a file, function, API, table or page touches, in the book's terms.
 */
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore } from "@kbx/spec";
import { Git } from "@kbx/flow";
import { Graph, decisionQueue, findings, findingsMarkdown, impactMarkdown, impactOf, loadBookData, mergeImpacts, prBlock, queueMarkdown, questions, recordDecision, recordSignoff, signable, signoffRows, signoffsMarkdown, type Impact } from "@kbx/docs";
import { loadConfig, type ResolvedConfig } from "./config.js";

/** The KB index (kbx show, search): passed in by main.ts. */
type Index = { get(id: string): unknown; impact(id: string, depth?: number): { id: string; depth: number; type: string; title: string }[]; close(): void };

async function book() {
  const cfg = await loadConfig();
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const data = await loadBookData(cfg.kbAbs);
  return { cfg, g: new Graph(nodes), data };
}

/** kbx verify: the sign-offs whose own layer changed since they were signed (the other layer's changes do not count). */
export async function verifySignoffs(): Promise<number> {
  const { g, data } = await book();
  const rows = signoffRows(g, data.signoffs ?? {}, data.screens).filter((r) => r.state !== "signed");
  if (!rows.length) return 0;
  console.log(pc.yellow(`${rows.length} sign-off(s) to check again:`));
  for (const r of rows) {
    const what = [...r.changed.added.map((x) => `now ${x}`), ...r.changed.removed.map((x) => `was ${x}`)].slice(0, 3).join("; ");
    console.log(`  ${pc.yellow(r.layer.padEnd(8))} ${r.id} ${pc.dim(r.title)}${r.state === "gone" ? pc.dim(" (no longer found)") : what ? pc.dim(` — ${what}`) : ""}`);
  }
  console.log(pc.dim("sign again: kbx signoff <id> --layer business|code"));
  return rows.length;
}

export function registerFindingsCommands(program: Command, reindex: (cfg: ResolvedConfig) => Promise<Index>) {
  const cmd = program
    .command("findings")
    .description("the findings register (what the code says against what the code does, no model) and the queue of what needs a decision")
    .option("--developer", "every finding with its evidence, and the developer's questions (default: the business reader's rows, no code)")
    .option("--json", "print the register and the questions as JSON")
    .action(async (o: { developer?: boolean; json?: boolean }) => {
      const { g, data } = await book();
      const fs = findings(g, data.findings);
      const qs = questions(g, { data: data.screens, decisions: data.findings });
      if (o.json) return console.log(JSON.stringify({ findings: fs, questions: qs }, null, 2));
      const view = o.developer ? "developer" : "business";
      console.log(pc.bold("Findings"), pc.dim(`${fs.filter((f) => f.status === "open").length} open of ${fs.length}`));
      console.log(findingsMarkdown(fs, view));
      const q = decisionQueue(fs, qs, view);
      console.log(`\n${pc.bold("What needs a decision")} ${pc.dim(`${q.length}`)}`);
      console.log(queueMarkdown(q, view));
      const first = q.find((x) => x.id.startsWith("FND-"));
      const fq = q.find((x) => x.id.startsWith("Q-"));
      if (first) console.log(pc.dim(`\ndecide one: kbx findings set ${first.id} --status accepted --note "why"   (accepted, fixed, ignored, open)`));
      if (fq) console.log(pc.dim(`answer one: kbx findings set ${fq.id} --answer "..."`));
    });

  cmd
    .command("set <id>")
    .description("keep a decision on a finding (--status) or an answer to a question (--answer); asked again when the code under it changes")
    .option("--status <status>", "open, accepted, fixed or ignored (a finding)")
    .option("--answer <text>", "the answer (a question; empty takes it back)")
    .option("--rebuild <choice>", "for a rebuild from the KB: fix, keep or drop (a finding)")
    .option("--note <text>", "why")
    .option("--by <name>", "who decided (default: git user.name)")
    .action(async (id: string, o: { status?: string; answer?: string; rebuild?: string; note?: string; by?: string }) => {
      const { cfg, g, data } = await book();
      const by = o.by ?? ((await new Git(cfg.root).tryRun(["config", "user.name"]))?.trim() || undefined);
      const r = await recordDecision(cfg.kbAbs, g, id, { status: o.status, answer: o.answer, rebuild: o.rebuild, note: o.note, by }, { data: data.screens, decisions: data.findings });
      if ("error" in r) throw new Error(r.error);
      if (r.finding) console.log(`${pc.green("✓")} ${id}: ${r.finding.status}${r.finding.decision?.rebuild ? `, rebuild: ${r.finding.decision.rebuild}` : ""}`);
      else if (r.question) console.log(`${pc.green("✓")} ${id}: ${r.question.open ? "open" : "answered"}`);
    });

  program
    .command("signoff [id]")
    .description("sign a screen, part of a screen (PAGE-x#part), feature, capability, rule or object at one layer; with no id, every sign-off and what to check again")
    .option("--layer <layer>", "business (its words, who may, what it does to the data) or code (handlers, checks, files)", "business")
    .option("--by <name>", "who signs (default: git user.name)")
    .option("--note <text>", "why, or what was checked")
    .option("--remove", "take the signature back")
    .option("--list", "the ids that can be signed")
    .option("--developer", "with no id: both layers, with what changed as written in the code")
    .option("--json", "print as JSON")
    .action(async (id: string | undefined, o: { layer: string; by?: string; note?: string; remove?: boolean; list?: boolean; developer?: boolean; json?: boolean }) => {
      const { cfg, g, data } = await book();
      if (o.list) {
        const xs = signable(g, data.screens);
        if (o.json) return console.log(JSON.stringify(xs, null, 2));
        for (const x of xs) console.log(`  ${pc.dim(x.type.padEnd(13))} ${x.id}  ${x.title}`);
        return;
      }
      if (!id) {
        const rows = signoffRows(g, data.signoffs ?? {}, data.screens);
        if (o.json) return console.log(JSON.stringify(rows, null, 2));
        const again = rows.filter((r) => r.state !== "signed").length;
        console.log(pc.bold("Sign-offs"), pc.dim(`${rows.length} · ${again} to check again`));
        console.log(signoffsMarkdown(rows, o.developer ? "developer" : "business"));
        if (!rows.length) console.log(pc.dim("sign one: kbx signoff --list, then kbx signoff <id> --layer business|code"));
        return;
      }
      const by = o.by ?? ((await new Git(cfg.root).tryRun(["config", "user.name"]))?.trim() || undefined);
      const r = await recordSignoff(cfg.kbAbs, g, id, o.layer, { by, note: o.note, remove: o.remove, data: data.screens });
      if ("error" in r) throw new Error(r.error);
      console.log(r.removed ? `${pc.green("✓")} ${id}: ${o.layer} signature taken back` : `${pc.green("✓")} ${id}: signed at the ${o.layer} layer (${r.row?.title})`);
    });

  program
    .command("impact [target]")
    .description("what changing a file, function, API (\"DELETE /api/orders/:id\"), route, table or page touches: screens, parts, actions, workflow steps, features, rules, findings, tests, sign-offs")
    .option("--developer", "with ids (default: business words)")
    .option("--pr", "print the block for a pull-request description")
    .option("--diff [base]", "instead of a target: every file changed since the base branch (default: the default branch), as one impact")
    .option("--json", "print the result as JSON")
    .option("--graph", "the older view: every page that links to this page id, by hops")
    .option("-d, --depth <n>", "with --graph: max hops", "4")
    .action(async (target: string | undefined, o: { developer?: boolean; pr?: boolean; diff?: string | boolean; json?: boolean; graph?: boolean; depth: string }) => {
      if (!target && !o.diff) throw new Error("impact: give a target (a file, function, API, route, table or page id), or --diff");
      if (o.graph && target) {
        const idx = await reindex(await loadConfig());
        try {
          if (!idx.get(target)) throw new Error(`no node ${target}`);
          const rows = idx.impact(target, Number(o.depth));
          console.log(`Changing ${pc.bold(target)} affects ${rows.length} node(s):`);
          for (const r of rows) console.log(`  ${"  ".repeat(r.depth - 1)}${pc.dim(`[${r.depth}]`)} ${pc.dim((r.type ?? "?").padEnd(12))} ${r.id} ${r.title ?? pc.red("(missing)")}`);
        } finally {
          idx.close();
        }
        return;
      }
      const { cfg, g, data } = await book();
      const fs = findings(g, data.findings);
      const one = (t: string) => impactOf(g, t, { data: data.screens, findings: fs, signed: data.signoffs });
      let r: Impact;
      if (o.diff) {
        const git = new Git(cfg.repoAbs);
        const base = typeof o.diff === "string" ? o.diff : await git.defaultBranch().catch(() => "master");
        const from = (await git.tryRun(["merge-base", base, "HEAD"]))?.trim() || base;
        const files = ((await git.tryRun(["diff", "--name-only", from])) ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
        const hits = files.map(one).filter((x) => x.matched.length);
        r = mergeImpacts(hits, `the changes since ${base}`);
        if (!o.json && !o.pr) console.log(pc.dim(`${files.length} file(s) changed since ${base}; ${hits.length} found in the KB`));
      } else r = one(target!);
      if (o.json) return console.log(JSON.stringify(r, null, 2));
      if (o.pr) return console.log(prBlock(r));
      console.log(impactMarkdown(r, o.developer ? "developer" : "business"));
      if (!r.matched.length) process.exitCode = 1;
    });
}
