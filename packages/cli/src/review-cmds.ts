import type { Command } from "commander";
import pc from "picocolors";
import { KbStore, type KbNode } from "@kbx/spec";
import { firstSentence, summaryOf } from "@kbx/docs";
import { loadConfig } from "./config.js";
import { REVIEW_ACTIONS, applyReview, openCrScope, reviewHint, reviewQueues, type ReviewAction } from "./review.js";

/** Prints where the review queue stands, if anything waits. For the end of commands that add or flag pages. */
export async function printReviewHint(store: KbStore) {
  const hint = reviewHint((await store.loadAll()).nodes);
  if (hint) console.log(pc.dim(hint));
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function registerReviewCommands(program: Command) {
  const review = program
    .command("review")
    .description("the review queue: proposed, changed, flagged and stale pages; approve, reject, verify, flag or deprecate them")
    .option("--drafts", "include unconfirmed drafts written by discovery")
    .option("-t, --type <type>", "only this node type (Feature, Page, …)")
    .action(async (o: { drafts?: boolean; type?: string }) => {
      const cfg = await loadConfig();
      const { nodes } = await new KbStore(cfg.kbAbs).loadAll();
      const inCr = openCrScope(nodes);
      const queues = reviewQueues(nodes, { drafts: o.drafts }).map((q) => ({ ...q, nodes: q.nodes.filter((n) => !o.type || n.fm.type === o.type) }));
      let total = 0;
      for (const q of queues) {
        if (!q.nodes.length) continue;
        total += q.nodes.length;
        console.log(`\n${pc.bold(q.title)} ${pc.dim(`(${q.nodes.length}) ${q.help}`)}`);
        const w = Math.min(48, Math.max(...q.nodes.map((n) => n.fm.id.length)));
        for (const n of q.nodes) console.log(`  ${n.fm.id.padEnd(w)} ${clip(n.fm.title, 40)}${pc.dim(note(n, inCr))}`);
        console.log(pc.dim(`  → ${q.actions.map((a) => `kbx review ${a} <ids…>`).join("  |  ")}`));
      }
      if (!total) {
        const drafts = o.drafts ? 0 : reviewQueues(nodes, { drafts: true }).find((q) => q.status === "draft")!.nodes.filter((n) => !o.type || n.fm.type === o.type).length;
        return console.log(pc.green("✓ nothing waiting for review") + (drafts ? pc.dim(` · ${drafts} unconfirmed draft(s) written by discovery: kbx review --drafts`) : ""));
      }
      console.log(pc.dim(`\n${total} waiting. Ids can be globs, e.g. kbx review approve 'FEAT-*'. kbx show <id> for details; kbx studio to read and edit.`));
    });

  for (const [action, a] of Object.entries(REVIEW_ACTIONS) as [ReviewAction, (typeof REVIEW_ACTIONS)[ReviewAction]][]) {
    review
      .command(`${action} <ids...>`)
      .description(`${a.help}: ${a.from.join(" / ")} → ${a.to}`)
      .option("-t, --type <type>", "only nodes of this type (with globs)")
      .action(async (ids: string[], o: { type?: string }) => {
        const cfg = await loadConfig();
        const store = new KbStore(cfg.kbAbs);
        const r = await applyReview(store, action, ids, { type: o.type });
        for (const d of r.done) console.log(`  ${pc.green("✓")} ${d.id} ${pc.dim(`${d.from} → ${d.to}`)}`);
        for (const s of r.skipped) console.log(`  ${pc.yellow("!")} ${s.id} ${pc.dim(s.reason)}`);
        if (!r.done.length && !r.skipped.length) console.log(pc.dim(`nothing matched that "${action}" applies to (${a.from.join(" / ")})`));
        if (r.skipped.length) process.exitCode = 1;
        if (r.done.length) {
          console.log(pc.dim(`${r.done.length} page(s) ${a.to}. Commit the KB to share the decision (kbx docs refreshes the composed documents).`));
          await printReviewHint(store);
        }
      });
  }
}

function note(n: KbNode, inCr: Map<string, string>): string {
  const bits: string[] = [n.fm.type];
  if (inCr.has(n.fm.id)) bits.push(`in ${inCr.get(n.fm.id)}`);
  else if (n.fm.origin && n.fm.origin !== "human") bits.push(n.fm.origin);
  // placeholders ("_Named in the interview; no description yet._") say nothing in a list
  let s = firstSentence(summaryOf(n).replace(/^_[^_]+_$/, ""));
  if (s.toLowerCase().startsWith(n.fm.title.toLowerCase().slice(0, 40))) s = ""; // says what the title says
  return `  ${bits.join(" · ")}${s ? ` — ${clip(s, 60)}` : ""}`;
}
