import type { KbStore, NodeDraft } from "@kbx/spec";
import type { LlmRouter } from "@kbx/llm";

/**
 * A discovery plugin turns some input (code, a running app, a BRD, a meeting transcript…)
 * into KB node drafts. It never writes the KB itself: the runner reconciles its drafts
 * under the plugin's producer id (spec §5), so plugins cannot clobber each other or humans.
 */
export interface DiscoveryPlugin {
  /** Producer id, dotted, stable forever (it names the provenance ledger). e.g. "discovery.static" */
  readonly id: string;
  /** brownfield: reads an existing system (as-is). greenfield: reads intent (to-be / proposed). */
  readonly mode: "brownfield" | "greenfield";
  readonly description: string;
  discover(ctx: DiscoveryContext): Promise<DiscoveryResult>;
}

export interface DiscoveryContext {
  /** Absolute path of the repository / input root. */
  repo: string;
  /** Read access to the current KB (plugins may look up existing nodes to link to). */
  kb: KbStore;
  /** Scratch dir for caches and raw artefacts (not committed). */
  workDir: string;
  /** Plugin-specific options from kbx.config.json -> discovery.options[pluginId]. */
  options: Record<string, unknown>;
  /** LLM routes, for plugins that need a model (greenfield intake, enrichment). May be undefined. */
  llm?: LlmRouter;
  log: (msg: string) => void;
  progress?: (msg: string) => void;
}

export interface DiscoveryResult {
  drafts: NodeDraft[];
  warnings: string[];
  /** Free-form numbers for the CLI summary, e.g. { files: 15, endpoints: 12 } */
  stats?: Record<string, number | string>;
  /**
   * Binary artefacts for the KB (screenshots, exported diagrams). Written by the runner under
   * `_assets/<plugin id>/<path>` and only when the bytes changed, so reruns stay quiet in git.
   */
  assets?: { path: string; data: Uint8Array }[];
}

/** Plugin authors: `export default definePlugin({...})` for type checking. */
export function definePlugin(p: DiscoveryPlugin): DiscoveryPlugin {
  return p;
}

/** KB-relative path of a plugin asset, for links in generated blocks. */
export function pluginAssetPath(pluginId: string, rel: string): string {
  return `_assets/${pluginId}/${rel}`;
}
