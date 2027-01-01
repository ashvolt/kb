import { pathToFileURL } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makePin, reconcile, writePin, type KbStore, type ReconcileReport } from "@kbx/spec";
import type { LlmRouter } from "@kbx/llm";
import { pluginAssetPath, type DiscoveryPlugin, type DiscoveryResult } from "./plugin.js";
import { staticPlugin } from "./static/plugin.js";
import { runtimePlugin } from "./runtime/plugin.js";
import { intakePlugin } from "./intake/plugin.js";
import { figmaPlugin } from "./figma/plugin.js";
import { featuresPlugin } from "./features/plugin.js";
import { capabilitiesPlugin } from "./capabilities/plugin.js";
import { modulesPlugin } from "./modules/plugin.js";
import { servicesPlugin } from "./services/plugin.js";
import { journeysPlugin } from "./journeys/plugin.js";
import { docsPlugin } from "./docs/plugin.js";
import { glossaryPlugin } from "./glossary/plugin.js";
import { processPlugin } from "./process/plugin.js";
import { screensPlugin } from "./screens/plugin.js";

/** The plugins that read the code itself: after one of them ran, the app pin is written again. */
export const CODE_PLUGINS: DiscoveryPlugin[] = [staticPlugin, servicesPlugin, modulesPlugin];

/** Plugins shipped with @kbx/discovery, addressable by short name. */
export const BUILTIN_PLUGINS: Record<string, DiscoveryPlugin> = {
  static: staticPlugin,
  runtime: runtimePlugin,
  journeys: journeysPlugin,
  intake: intakePlugin,
  features: featuresPlugin,
  capabilities: capabilitiesPlugin,
  modules: modulesPlugin,
  services: servicesPlugin,
  figma: figmaPlugin,
  docs: docsPlugin,
  glossary: glossaryPlugin,
  process: processPlugin,
  screens: screensPlugin,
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
  /**
   * Called when a plugin fails; the others still run. The failed plugin reconciles nothing, so the
   * nodes it made before stay as they are (not stale). Without it, the first failure throws.
   */
  onError?: (plugin: DiscoveryPlugin, error: Error) => void;
}): Promise<DiscoveryRun[]> {
  const runs: DiscoveryRun[] = [];
  for (const plugin of opts.plugins) {
    const short = Object.entries(BUILTIN_PLUGINS).find(([, p]) => p === plugin)?.[0];
    let result: Awaited<ReturnType<DiscoveryPlugin["discover"]>>;
    try {
      result = await plugin.discover({
        repo: opts.repo,
        kb: opts.kb,
        workDir: path.join(opts.workDir, plugin.id),
        options: opts.options?.[plugin.id] ?? (short ? opts.options?.[short] : undefined) ?? {},
        llm: opts.llm,
        log: opts.log ?? (() => {}),
        progress: opts.progress,
      });
    } catch (e) {
      if (!opts.onError) throw e;
      opts.onError(plugin, e instanceof Error ? e : new Error(String(e)));
      continue;
    }
    await writeAssets(opts.kb, plugin.id, result.assets ?? []);
    opts.progress?.(`${plugin.id}: updating the KB (${result.drafts.length} pages)`);
    const report = await reconcile(opts.kb, plugin.id, result.drafts);
    runs.push({ plugin, result, report });
  }
  // the code was read: the pin says from which commit and which files (kb/_meta/pin.json)
  if (runs.some((r) => CODE_PLUGINS.includes(r.plugin))) await writePin(opts.kb.root, await makePin((await opts.kb.loadAll()).nodes, opts.repo));
  return runs;
}


async function writeAssets(kb: KbStore, pluginId: string, assets: { path: string; data: Uint8Array }[]) {
  for (const a of assets) {
    const norm = path.posix.normalize(a.path);
    if (norm.startsWith("..") || path.posix.isAbsolute(norm)) throw new Error(`${pluginId}: asset path escapes _assets: ${a.path}`);
    const abs = kb.abs(pluginAssetPath(pluginId, norm));
    const old = await readFile(abs).catch(() => undefined);
    if (old && Buffer.compare(old, Buffer.from(a.data)) === 0) continue;
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, a.data);
  }
}
