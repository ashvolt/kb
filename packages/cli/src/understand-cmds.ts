/**
 * kbx understand (step 5): a model reads the code of each workflow of the approved capabilities and writes
 * claims that name their file and lines. kbx checks every quote against the code and keeps only those it finds.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { type Command } from "commander";
import pc from "picocolors";
import { KbStore } from "@kbx/spec";
import { understand, understandingMarkdown, type Understanding } from "@kbx/discovery";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { llmRouter } from "./llm.js";
import { printNext } from "./steps-cmds.js";

export const understandDir = (cfg: Pick<ResolvedConfig, "kbAbs">) => path.join(cfg.kbAbs, "_understand");

export async function readUnderstanding(cfg: Pick<ResolvedConfig, "kbAbs">): Promise<Understanding | undefined> {
  const file = path.join(understandDir(cfg), "understanding.json");
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(await readFile(file, "utf8")) as Understanding;
  } catch {
    return undefined;
  }
}

export function registerUnderstandCommand(program: Command) {
  program
    .command("understand [ids...]")
    .description("step 5: a model reads the code of each workflow of the approved capabilities; every claim names its file and lines, and is checked")
    .option("--proposed", "proposed capabilities too, not only approved ones")
    .option("--max-lines <n>", "lines of code shown per workflow (default 700; Kiro 1500; or discovery.options.understand.maxLines)")
    .option("--no-critic", "skip the second model that drops claims their lines do not support")
    .option("--json", "print the result as JSON")
    .action(async (ids: string[], o: { proposed?: boolean; maxLines?: string; critic: boolean; json?: boolean }) => {
      const cfg = await loadConfig();
      const router = llmRouter(cfg);
      const llm = router.for("code") ?? router.for("summarize");
      if (!llm) {
        console.error(pc.red("No model is set up for code (llm.routes.code or summarize). Run kbx connect, or kbx kiro init."));
        process.exitCode = 1;
        return;
      }
      const critic = o.critic ? router.for("critique") : undefined;
      const st = (cfg.discovery.options.static ?? {}) as { exclude?: string[] };
      const kbRel = path.relative(cfg.repoAbs, cfg.kbAbs).replace(/\\/g, "/");
      const workRel = path.relative(cfg.repoAbs, cfg.workAbs).replace(/\\/g, "/");
      const exclude = [...(st.exclude ?? []), ...[kbRel, workRel].filter((r) => r && !r.startsWith("..")).map((r) => `${r}/**`)];
      const previous = await readUnderstanding(cfg);
      // Kiro's models read much more at once: more of each workflow's code by default
      const own = (cfg.discovery.options.understand ?? {}) as { maxLines?: unknown };
      const maxLines = Math.max(50, Math.min(5000, Number(o.maxLines) || Number(own.maxLines) || (llm.service === "kiro" ? 1500 : 700)));
      const store = new KbStore(cfg.kbAbs);
      const r = await understand({
        store,
        repo: cfg.repoAbs,
        llm,
        critic,
        workDir: cfg.workAbs,
        only: ids,
        proposed: o.proposed,
        maxLines,
        exclude,
        previous,
        onProgress: o.json ? undefined : (title, i, n) => console.error(pc.dim(`  [${i}/${n}] ${title}`)),
      });
      const dir = understandDir(cfg);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "understanding.json"), JSON.stringify(r.understanding, null, 2) + "\n", "utf8");
      await writeFile(path.join(dir, "understanding.md"), understandingMarkdown(r.understanding), "utf8");
      if (o.json) return void console.log(JSON.stringify({ ...r, understanding: undefined, file: path.join(dir, "understanding.json"), workflows: r.asked.map((id) => r.understanding.workflows[id]).filter(Boolean) }, null, 2));

      for (const s of r.skipped) console.log(pc.dim(`  skipped ${s.title}: ${s.why}`));
      for (const w of r.warnings) console.log(pc.yellow(`  ! ${w}`));
      if (!r.asked.length) {
        console.log(r.skipped.length ? "No approved capability to read. Approve some first: kbx review approve 'CAP-*'" : "No capability yet. Run kbx group first.");
        return;
      }
      let kept = 0;
      let dropped = 0;
      for (const c of r.understanding.capabilities) {
        const ws = c.workflows.filter((id) => r.asked.includes(id));
        if (!ws.length) continue;
        console.log(`\n${pc.bold(c.title)}`);
        for (const id of ws) {
          const w = r.understanding.workflows[id];
          if (!w) continue;
          kept += w.claims.length;
          dropped += w.dropped.length;
          const asked = w.asked.length ? pc.dim(`, asked for ${w.asked.length} file(s), ${w.asked.filter((a) => a.sent).length} sent`) : "";
          console.log(`  ${w.title}: ${pc.green(String(w.claims.length))} claims checked, ${w.dropped.length} dropped ${pc.dim(`(${w.files.length} files, ${w.lines} lines shown)`)}${asked}`);
        }
      }
      console.log(`\n${kept} claims kept, ${dropped} dropped. ${pc.dim(path.relative(process.cwd(), path.join(dir, "understanding.md")) || ".")}`);
      console.log(pc.dim("Each workflow and capability page has a section \"How it works in the code\"."));
      await printNext();
    });
}
