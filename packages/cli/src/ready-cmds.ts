/**
 * kbx ready: is a feature complete enough to build from the KB alone? The checklist of @kbx/docs readiness, no
 * model. With --cr: the same checklist before the CR (the KB it was approved against) and now, and what fell.
 * --confirm-scope writes the proposed scope on the feature as the product owner's (attrs.includes).
 */
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore, driftOf, readPin } from "@kbx/spec";
import { Git, kbPathInRepo, loadKbAt } from "@kbx/flow";
import { Graph, findings, loadBookData, readiness, readinessAll, readinessFalls, readinessMarkdown, type Readiness } from "@kbx/docs";
import { loadConfig } from "./config.js";

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function printOne(r: Readiness) {
  const colour = r.score >= 12 && r.gate.grade === "pass" ? pc.green : r.score >= 7 ? pc.yellow : pc.red;
  console.log(`${pc.bold(r.id)} ${r.title}: ${colour(`${fmt(r.score)} of ${r.of}`)}${r.gate.grade === "pass" ? "" : pc.yellow(" (scope not confirmed)")}`);
  for (const it of [r.gate, ...r.items]) {
    const m = it.grade === "pass" ? pc.green("yes   ") : it.grade === "partial" ? pc.yellow("partly") : pc.red("no    ");
    console.log(`  ${String(it.n).padStart(2)} ${m} ${it.title}`);
    for (const x of it.missing.slice(0, 5)) console.log(`            ${pc.dim(x)}`);
    if (it.missing.length > 5) console.log(`            ${pc.dim(`… ${it.missing.length - 5} more`)}`);
  }
}

export function registerReadyCommand(program: Command) {
  program
    .command("ready")
    .description("is a feature complete enough to build from the KB alone (a change or a rebuild)? items 0 to 13, no model")
    .option("--feature <id>", "one feature (default: every feature)")
    .option("--cr <id>", "a change request: the checklist before it (as approved) and now, and what fell")
    .option("--rebuild", "for a rebuild: every finding in scope needs a rebuild decision (kbx findings set <id> --rebuild fix|keep|drop)")
    .option("--confirm-scope", "write the proposed scope on the feature as confirmed (needs --feature)")
    .option("--by <name>", "who confirms (default: git user.name)")
    .option("--min <n>", "with --ci: the least score that passes", "13")
    .option("--ci", "exit 1 when a feature scores under --min or its scope is not confirmed")
    .option("--json", "print as JSON")
    .option("--markdown", "print as Markdown tables")
    .action(async (o: { feature?: string; cr?: string; rebuild?: boolean; confirmScope?: boolean; by?: string; min: string; ci?: boolean; json?: boolean; markdown?: boolean }) => {
      const cfg = await loadConfig();
      const store = new KbStore(cfg.kbAbs);
      const { nodes } = await store.loadAll();
      const g = new Graph(nodes);
      const data = await loadBookData(cfg.kbAbs);
      const fs = findings(g, data.findings);
      const drift = await driftOf(await readPin(cfg.kbAbs), nodes, cfg.repoAbs);
      const opts = { findings: fs, drift, rebuild: !!o.rebuild };

      if (o.confirmScope) {
        if (!o.feature) throw new Error("--confirm-scope needs --feature <id>");
        const feat = g.byId.get(o.feature);
        if (!feat || feat.fm.type !== "Feature") throw new Error(`no feature ${o.feature}`);
        const r = readiness(g, feat, opts);
        const by = o.by ?? ((await new Git(cfg.root).tryRun(["config", "user.name"]))?.trim() || "unknown");
        const includes = r.scope.ids.filter((id) => id !== feat.fm.id);
        await store.write({ ...feat, fm: { ...feat.fm, attrs: { ...feat.fm.attrs, includes, includesConfirmed: true, includesBy: by } } });
        console.log(`${pc.green("✓")} ${feat.fm.id}: scope of ${includes.length} page(s) confirmed by ${by}`);
        console.log(pc.dim(`  ${r.scope.how}; edit attrs.includes on the feature to add or take away pages`));
        return;
      }

      if (o.cr) {
        const cr = g.byId.get(o.cr);
        if (!cr || cr.fm.type !== "CR") throw new Error(`no change request ${o.cr}`);
        const baseRev = typeof cr.fm.attrs.baseRev === "string" ? cr.fm.attrs.baseRev : undefined;
        const changed = cr.fm.edges.changes ?? [];
        const after = readinessAll(g, opts).filter((r) => r.scope.ids.some((id) => changed.includes(id)) || r.id === o.feature);
        let before: Readiness[] = [];
        if (baseRev) {
          const git = new Git(await new Git(cfg.root).root());
          const old = (await loadKbAt(git, baseRev, await kbPathInRepo(git, cfg.kbAbs))).nodes;
          const og = new Graph(old);
          before = readinessAll(og, { findings: findings(og, data.findings) });
        }
        const falls = readinessFalls(before, after, changed).filter((x) => !x.item.startsWith("13 "));
        if (o.json) return console.log(JSON.stringify({ cr: o.cr, baseRev, before: before.filter((b) => after.some((a) => a.id === b.id)), after, falls }, null, 2));
        console.log(pc.bold(`${o.cr}: features it touches`) + pc.dim(baseRev ? ` (before = as approved, ${baseRev.slice(0, 10)})` : " (not approved yet: no before)"));
        if (!after.length) console.log(pc.dim("  no feature's scope holds a page this change changes"));
        for (const a of after) {
          const b = before.find((x) => x.id === a.id);
          console.log(`  ${pc.bold(a.id)} ${a.title}: ${b ? `${fmt(b.score)} → ` : ""}${fmt(a.score)} of ${a.of}`);
        }
        for (const x of falls) console.log(`  ${x.own ? pc.red("stops accept") : pc.yellow("warns")} ${x.feature}: item ${x.item} ${x.before} → ${x.after}`);
        if (falls.some((x) => x.own)) process.exitCode = 1;
        return;
      }

      let list: Readiness[];
      if (o.feature) {
        const feat = g.byId.get(o.feature);
        if (!feat || feat.fm.type !== "Feature") throw new Error(`no feature ${o.feature}`);
        list = [readiness(g, feat, opts)];
      } else list = readinessAll(g, opts);
      if (o.json) return console.log(JSON.stringify(list, null, 2));
      if (o.markdown) return console.log(list.map(readinessMarkdown).join("\n\n"));
      if (!list.length) console.log(pc.dim("no features in the KB yet (kbx intake, or write one under kb/product/features)"));
      for (const r of list) {
        printOne(r);
        console.log("");
      }
      if (list.some((r) => r.gate.grade !== "pass")) console.log(pc.dim("confirm a feature's scope: kbx ready --feature <id> --confirm-scope"));
      if (o.ci) {
        const min = Number(o.min);
        if (list.some((r) => r.score < min || r.gate.grade !== "pass")) process.exitCode = 1;
      }
    });
}
