/**
 * kbx findings: the findings register (exact comparisons of code with code) and the queue of what needs a
 * decision; kbx findings set: a person's decision or answer, asked again when the code under it changes.
 * kbx impact <target>: what changing a file, function, API, table or page touches, in the book's terms.
 */
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore } from "@kbx/spec";
import { Git } from "@kbx/flow";
import { Graph, decisionQueue, findings, findingsMarkdown, impactMarkdown, impactOf, loadBookData, prBlock, queueMarkdown, questions, recordDecision } from "@kbx/docs";
import { loadConfig, type ResolvedConfig } from "./config.js";

/** The KB index (kbx show, search): passed in by main.ts. */
type Index = { get(id: string): unknown; impact(id: string, depth?: number): { id: string; depth: number; type: string; title: string }[]; close(): void };

async function book() {
  const cfg = await loadConfig();
  const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
  const data = await loadBookData(cfg.kbAbs);
  return { cfg, g: new Graph(nodes), data };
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
    .option("--note <text>", "why")
    .option("--by <name>", "who decided (default: git user.name)")
    .action(async (id: string, o: { status?: string; answer?: string; note?: string; by?: string }) => {
      const { cfg, g, data } = await book();
      const by = o.by ?? ((await new Git(cfg.root).tryRun(["config", "user.name"]))?.trim() || undefined);
      const r = await recordDecision(cfg.kbAbs, g, id, { status: o.status, answer: o.answer, note: o.note, by }, { data: data.screens, decisions: data.findings });
      if ("error" in r) throw new Error(r.error);
      if (r.finding) console.log(`${pc.green("✓")} ${id}: ${r.finding.status}`);
      else if (r.question) console.log(`${pc.green("✓")} ${id}: ${r.question.open ? "open" : "answered"}`);
    });

  program
    .command("impact <target>")
    .description("what changing a file, function, API (\"DELETE /api/orders/:id\"), route, table or page touches: screens, parts, actions, workflow steps, features, rules, findings, tests, sign-offs")
    .option("--developer", "with ids (default: business words)")
    .option("--pr", "print the block for a pull-request description")
    .option("--json", "print the result as JSON")
    .option("--graph", "the older view: every page that links to this page id, by hops")
    .option("-d, --depth <n>", "with --graph: max hops", "4")
    .action(async (target: string, o: { developer?: boolean; pr?: boolean; json?: boolean; graph?: boolean; depth: string }) => {
      if (o.graph) {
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
      const { g, data } = await book();
      const r = impactOf(g, target, { data: data.screens, findings: findings(g, data.findings) });
      if (o.json) return console.log(JSON.stringify(r, null, 2));
      if (o.pr) return console.log(prBlock(r));
      console.log(impactMarkdown(r, o.developer ? "developer" : "business"));
      if (!r.matched.length) process.exitCode = 1;
    });
}
