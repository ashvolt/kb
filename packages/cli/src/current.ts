/**
 * `kbx check --current`: is the KB true to the code as it is now? For CI, with no browser and no model.
 *
 * The steps that read code (static, services, modules) run again on a copy of the KB; the copy is then
 * compared with the KB. A fact that differs (a role, a field, a route, a state) fails the check, with
 * the page and what changed. Pages that only cite other lines, and code that changed since the pin
 * without changing a fact, are said, and fail only with --strict.
 */
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pc from "picocolors";
import { CODE_PLUGINS, loadPlugin, runDiscovery } from "@kbx/discovery";
import { describeChange, diffKb, type NodeChange } from "@kbx/planner";
import { driftOf, KbStore, pinLabel, readPin, type Drift } from "@kbx/spec";
import type { ResolvedConfig } from "./config.js";

export interface CurrentReport {
  /** Pages whose facts differ from what the code shows now. */
  facts: NodeChange[];
  /** Pages where only citations or generated text moved. */
  cited: NodeChange[];
  drift: Drift;
  /** The producers run again. */
  producers: string[];
  /** Steps that could not run (their facts were not checked). */
  failed: { id: string; message: string }[];
}

export async function checkCurrent(cfg: ResolvedConfig, log: (m: string) => void = () => {}): Promise<CurrentReport> {
  const store = new KbStore(cfg.kbAbs);
  const before = (await store.loadAll()).nodes;
  const drift = await driftOf(await readPin(cfg.kbAbs), before, cfg.repoAbs);
  const configured = await Promise.all(cfg.discovery.plugins.map((p) => loadPlugin(p, cfg.root)));
  const plugins = configured.filter((p) => CODE_PLUGINS.includes(p));
  if (!plugins.length) plugins.push(CODE_PLUGINS[0]!);
  const copy = await mkdtemp(path.join(tmpdir(), "kbx-current-"));
  const failed: CurrentReport["failed"] = [];
  try {
    // the composed documents are not read by the code steps: left out of the copy
    await cp(cfg.kbAbs, copy, { recursive: true, filter: (src) => path.relative(cfg.kbAbs, src).split(path.sep)[0] !== "_docs" });
    log(`reading the code again (${plugins.map((p) => p.id).join(", ")}) into a copy of the KB`);
    await runDiscovery({
      plugins,
      repo: cfg.repoAbs,
      kb: new KbStore(copy),
      workDir: cfg.workAbs,
      options: cfg.discovery.options as Record<string, Record<string, unknown>>,
      onError: (p, e) => failed.push({ id: p.id, message: e.message }),
    });
    const after = (await new KbStore(copy).loadAll()).nodes;
    const changes = diffKb(before, after).changes;
    return {
      facts: changes.filter((c) => !c.generatedOnly),
      cited: changes.filter((c) => c.generatedOnly),
      drift,
      producers: plugins.map((p) => p.id),
      failed,
    };
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}

/** Prints the report; returns the exit code (1: not current). */
export function printCurrent(r: CurrentReport, o: { strict?: boolean; pinned?: string } = {}): number {
  const as = o.pinned ? ` (facts as of ${o.pinned})` : "";
  for (const f of r.failed) console.log(`${pc.red("✗")} ${f.id} could not run: ${f.message}`);
  if (r.facts.length) {
    console.log(`${pc.red("✗")} ${r.facts.length} page(s) say something the code no longer shows${as}:`);
    for (const c of r.facts.slice(0, 40)) {
      console.log(`  ${pc.bold(c.id)} ${pc.dim(c.title)}`);
      for (const l of describeChange(c).slice(0, 6)) console.log(`    ${l}`);
    }
    if (r.facts.length > 40) console.log(pc.dim(`  … ${r.facts.length - 40} more`));
    console.log(pc.dim("  kbx map (or kbx discover) writes them from the code; a value a person wrote stays, listed as differing from the code"));
  }
  if (r.cited.length) console.log(`${r.facts.length ? "" : pc.yellow("! ")}${r.cited.length} page(s) cite other lines or show other generated text, with the same facts${pc.dim(": " + r.cited.slice(0, 5).map((c) => c.id).join(", ") + (r.cited.length > 5 ? ", …" : ""))}`);
  if (r.drift.noPin) console.log(pc.yellow("! no app pin yet (kb/_meta/pin.json): kbx map or kbx discover writes it"));
  else if (r.drift.changed.length || r.drift.missing.length)
    console.log(
      `${pc.yellow("!")} since the pin, ${r.drift.changed.length} cited file(s) changed and ${r.drift.missing.length} are gone${r.drift.pinned && r.drift.head && r.drift.pinned !== r.drift.head ? pc.dim(` (pin ${r.drift.pinned.slice(0, 10)}, now ${r.drift.head.slice(0, 10)})`) : ""}${pc.dim(": " + [...r.drift.changed, ...r.drift.missing].slice(0, 5).join(", "))}`,
    );
  const lag = r.drift.noPin || r.drift.changed.length > 0 || r.drift.missing.length > 0 || r.cited.length > 0;
  const bad = r.facts.length > 0 || r.failed.length > 0 || (!!o.strict && lag);
  if (!bad) console.log(`${pc.green("✓")} the KB is true to the code now${lag ? pc.dim(" (the pin lags: run kbx map to move it)") : as}`);
  return bad ? 1 : 0;
}

export const pinnedLabel = async (cfg: ResolvedConfig) => pinLabel(await readPin(cfg.kbAbs));
