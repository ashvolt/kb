import { pathToFileURL } from "node:url";
import path from "node:path";
import { reconcile, type KbStore, type ReconcileReport } from "@kbx/spec";
import type { LlmRouter } from "@kbx/llm";
import type { DiscoveryPlugin, DiscoveryResult } from "./plugin.js";
import { staticPlugin } from "./static/plugin.js";

/** Plugins shipped with @kbx/discovery, addressable by short name. */
export const BUILTIN_PLUGINS: Record<string, DiscoveryPlugin> = {
  static: staticPlugin,
};

/**
 * Resolve a plugin by short name ("static"), npm package ("@acme/kbx-discovery-sap")
 * or local path ("./tools/my-plugin.js"). External modules must default-export a DiscoveryPlugin.
 */
export async function loadPlugin(spec: string, cwd = process.cwd()): Promise<DiscoveryPlugin> {
  const builtin = BUILTIN_PLUGINS[spec];
  if (builtin) return builtin;
  const target = spec.startsWith(".") || path.isAbsolute(spec) ? pathToFileURL(path.resolve(cwd, spec)).href : spec;
  const mod = (await import(target)) as { default?: DiscoveryPlugin };
  const p = mod.default;
  if (!p || typeof p.discover !== "function" || typeof p.id !== "string")
    throw new Error(`"${spec}" does not default-export a discovery plugin ({ id, mode, discover })`);
  return p;
}

export interface DiscoveryRun {
  plugin: DiscoveryPlugin;
  result: DiscoveryResult;
  report: ReconcileReport;
}

/** Run plugins in order; each one's drafts are reconciled under its own producer id. */
export async function runDiscovery(opts: {
  plugins: DiscoveryPlugin[];
  repo: string;
  kb: KbStore;
  workDir: string;
  options?: Record<string, Record<string, unknown>>;
  llm?: LlmRouter;
  log?: (msg: string) => void;
  progress?: (msg: string) => void;
}): Promise<DiscoveryRun[]> {
  const runs: DiscoveryRun[] = [];
  for (const plugin of opts.plugins) {
    const short = Object.entries(BUILTIN_PLUGINS).find(([, p]) => p === plugin)?.[0];
    const result = await plugin.discover({
      repo: opts.repo,
      kb: opts.kb,
      workDir: path.join(opts.workDir, plugin.id),
      options: opts.options?.[plugin.id] ?? (short ? opts.options?.[short] : undefined) ?? {},
      llm: opts.llm,
      log: opts.log ?? (() => {}),
      progress: opts.progress,
    });
    const report = await reconcile(opts.kb, plugin.id, result.drafts);
    runs.push({ plugin, result, report });
  }
  return runs;
}
