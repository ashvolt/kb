import { makeId, nodePath, slugify, stableHash, type Edges, type KbNode, type NodeDraft, type NodeType } from "@kbx/spec";
import { definePlugin, pluginAssetPath } from "../plugin.js";

export const FIGMA_PLUGIN_ID = "discovery.figma";
const API = "https://api.figma.com/v1";

type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<any>; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string> }>;

export interface FigmaOptions {
  /** File key or URL (https://www.figma.com/design/<key>/…). One or several. */
  files: string | string[];
  /** Only these Figma pages (canvases), by name. Default: all except ones named like Components, Archive, Cover. */
  pages?: string[];
  /** Download a PNG of each screen into the KB. Default false. */
  images?: boolean;
  /** Image scale, 0.01–4. Default 0.5. */
  scale?: number;
  /** Environment variable holding the token. Default FIGMA_TOKEN. */
  tokenEnv?: string;
  /** For tests: replaces global fetch. */
  fetch?: Fetch;
  /** For tests: replaces process.env. */
  env?: Record<string, string | undefined>;
}

interface FNode {
  id: string;
  name: string;
  type: string;
  children?: FNode[];
  characters?: string;
  componentId?: string;
  transitionNodeID?: string | null;
  interactions?: { actions?: ({ type?: string; destinationId?: string | null; navigation?: string } | null)[] }[];
  absoluteBoundingBox?: { width: number; height: number };
  visible?: boolean;
}

interface FFile {
  name: string;
  lastModified: string;
  version: string;
  document: FNode;
  components?: Record<string, { name: string; description?: string; componentSetId?: string }>;
  componentSets?: Record<string, { name: string; description?: string }>;
}

const SKIP_CANVAS = /^\W*(components?|library|archive|cover|old|wip|playground|scratch)\b/i;

export function figmaKey(s: string): string {
  const m = s.match(/figma\.com\/(?:file|design|proto)\/([A-Za-z0-9]+)/);
  return m ? m[1]! : s.trim();
}

export const figmaNodeUrl = (key: string, nodeId: string) => `https://www.figma.com/design/${key}?node-id=${encodeURIComponent(nodeId.replace(/:/g, "-"))}`;

/**
 * Greenfield UX from Figma: screens (top-level frames) become proposed Pages, components become
 * Components, instances become `renders` links and prototype connections `navigates_to` links.
 * The text on each screen is kept, so later steps (features, interview, review) can use the
 * product's own words. Pages and components that already exist (from the code, or a person)
 * with the same name are linked to their design instead of duplicated.
 *
 * Read-only: one GET per file (plus image exports when `images` is on). Nothing from the KB is sent.
 */
export const figmaPlugin = definePlugin({
  id: FIGMA_PLUGIN_ID,
  mode: "greenfield",
  description: "Figma designs -> proposed pages and components, renders and navigation links (read-only API)",
  async discover(ctx) {
    const o = ctx.options as unknown as FigmaOptions;
    const keys = (Array.isArray(o.files) ? o.files : o.files ? [o.files] : []).map(figmaKey).filter(Boolean);
    if (!keys.length) throw new Error(`${FIGMA_PLUGIN_ID}: set discovery.options.figma.files to a Figma file URL or key`);
    const envName = o.tokenEnv ?? "FIGMA_TOKEN";
    const token = (o.env ?? process.env)[envName];
    if (!token) throw new Error(`${FIGMA_PLUGIN_ID}: set ${envName} to a Figma personal access token (read-only file access is enough; kbx never stores it)`);
    const f: Fetch = o.fetch ?? (fetch as unknown as Fetch);
    const get = async (url: string) => {
      const r = await f(url, { headers: { "X-Figma-Token": token } });
      if (!r.ok) throw new Error(`Figma ${url.replace(API, "").replace(/\?.*/, "")} → ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return r.json();
    };

    const { nodes } = await ctx.kb.loadAll();
    const existing = new Map(nodes.map((n) => [n.fm.id, n]));
    const drafts = new Map<string, NodeDraft>();
    const assets: { path: string; data: Uint8Array }[] = [];
    const warnings: string[] = [];
    let screens = 0;
    let components = 0;

    for (const key of keys) {
      ctx.progress?.(`figma ${key}`);
      const file = (await get(`${API}/files/${key}`)) as FFile;
      const srcId = makeId("Source", `figma ${file.name}`);
      const canvases = (file.document.children ?? []).filter((c) => c.type === "CANVAS" && (o.pages ? o.pages.includes(c.name) : !SKIP_CANVAS.test(c.name)));

      // components: a component set (variants) is one component; a lone component is one too
      const compOf = new Map<string, string>(); // figma component id -> KB id
      const compDrafts = new Map<string, { name: string; description: string; figmaId: string }>();
      for (const [cid, c] of Object.entries(file.components ?? {})) {
        const set = c.componentSetId ? file.componentSets?.[c.componentSetId] : undefined;
        const name = cleanName(set?.name ?? c.name);
        const id = makeId("Component", name);
        compOf.set(cid, id);
        if (!compDrafts.has(id)) compDrafts.set(id, { name, description: (set?.description ?? c.description ?? "").trim(), figmaId: c.componentSetId ?? cid });
      }

      // screens: top-level frames of each canvas (and of sections on it)
      const frames: { node: FNode; canvas: string }[] = [];
      for (const c of canvases)
        for (const ch of c.children ?? []) {
          if (ch.visible === false) continue;
          if (ch.type === "FRAME") frames.push({ node: ch, canvas: c.name });
          else if (ch.type === "SECTION") for (const s of ch.children ?? []) if (s.type === "FRAME" && s.visible !== false) frames.push({ node: s, canvas: c.name });
        }
      const titles = new Map<string, number>();
      for (const fr of frames) titles.set(slugify(cleanName(fr.node.name)), (titles.get(slugify(cleanName(fr.node.name))) ?? 0) + 1);
      const pageOf = new Map<string, string>(); // frame id -> KB id
      for (const fr of frames) {
        const name = cleanName(fr.node.name);
        pageOf.set(fr.node.id, makeId("Page", titles.get(slugify(name))! > 1 ? `${name} ${fr.canvas}` : name));
      }

      const shots = new Map<string, string>(); // frame id -> asset path
      if (o.images && frames.length) {
        for (let i = 0; i < frames.length; i += 50) {
          const ids = frames.slice(i, i + 50).map((x) => x.node.id);
          const r = (await get(`${API}/images/${key}?ids=${encodeURIComponent(ids.join(","))}&format=png&scale=${o.scale ?? 0.5}`)) as { images?: Record<string, string | null> };
          for (const [fid, url] of Object.entries(r.images ?? {})) {
            if (!url) continue;
            // image URLs point at a storage host: never send the Figma token there
            const img = await f(url);
            if (!img.ok) {
              warnings.push(`figma: image for ${pageOf.get(fid)} → ${img.status}`);
              continue;
            }
            const rel = `${key}/${pageOf.get(fid)}.png`;
            assets.push({ path: rel, data: new Uint8Array(await img.arrayBuffer()) });
            shots.set(fid, pluginAssetPath(FIGMA_PLUGIN_ID, rel));
          }
        }
      }

      const titleOf = new Map<string, string>([...frames.map((x) => [pageOf.get(x.node.id)!, cleanName(x.node.name)] as const), ...[...compDrafts].map(([id, c]) => [id, c.name] as const)]);
      for (const [id, n] of existing) if (titleOf.has(id)) titleOf.set(id, n.fm.title);
      const src = { sourced_from: [srcId] } satisfies Edges;
      for (const fr of frames) {
        const id = pageOf.get(fr.node.id)!;
        const seen = walk(fr.node);
        const renders = [...new Set(seen.instances.map((c) => compOf.get(c)).filter((x): x is string => !!x))].sort();
        const nav = [...new Set(seen.targets.map((t) => pageOf.get(t)).filter((x): x is string => !!x && x !== id))].sort();
        const url = figmaNodeUrl(key, fr.node.id);
        const block = designBlock({ id, url, canvas: fr.canvas, box: fr.node.absoluteBoundingBox, text: seen.text, renders, nav, shot: shots.get(fr.node.id), titleOf, existing });
        put(drafts, existing, {
          id,
          type: "Page",
          title: cleanName(fr.node.name),
          status: "proposed",
          confidence: 0.8,
          tags: ["design"],
          attrs: { figma: url },
          edges: { ...src, ...(renders.length ? { renders } : {}), ...(nav.length ? { navigates_to: nav } : {}) },
          evidence: { sources: [url] },
          blocks: { design: { heading: "Design", content: block } },
          fingerprint: stableHash({ renders, nav, text: seen.text }),
        });
        screens++;
      }

      for (const [id, c] of [...compDrafts].sort(([a], [b]) => a.localeCompare(b))) {
        const url = figmaNodeUrl(key, c.figmaId);
        put(drafts, existing, {
          id,
          type: "Component",
          title: c.name,
          status: "proposed",
          confidence: 0.8,
          tags: ["design"],
          attrs: { figma: url },
          edges: { ...src },
          evidence: { sources: [url] },
          blocks: {
            ...(c.description ? { summary: { heading: "Summary", content: c.description } } : {}),
            design: { heading: "Design", content: `In Figma: [${c.name.replace(/([[\]])/g, "\\$1")}](${url})` },
          },
          fingerprint: stableHash({ d: c.description }),
        });
        components++;
      }

      drafts.set(srcId, {
        id: srcId,
        type: "Source",
        title: `Figma: ${file.name}`,
        status: "verified",
        confidence: 1,
        attrs: { kind: "figma", url: `https://www.figma.com/design/${key}`, version: file.version, lastModified: file.lastModified },
        evidence: { sources: [`https://www.figma.com/design/${key}`] },
        blocks: { summary: { heading: "Summary", content: `Figma file **${file.name}**: ${frames.length} screen(s) on ${canvases.map((c) => c.name).join(", ") || "no pages"}, ${compDrafts.size} component(s).` } },
        fingerprint: stableHash({ key, frames: frames.length, comps: compDrafts.size }),
      });
      if (!frames.length) warnings.push(`figma ${file.name}: no screens found (top-level frames on ${canvases.length} page(s)); set discovery.options.figma.pages`);
    }

    return { drafts: [...drafts.values()].sort((a, b) => a.id.localeCompare(b.id)), warnings, assets, stats: { files: keys.length, screens, components, images: assets.length } };
  },
});

/**
 * Add a draft, or, when the node already exists and belongs to someone else (the code scan, a person),
 * contribute only links and the Design section: the design is attached, nothing they own is rewritten.
 */
function put(drafts: Map<string, NodeDraft>, existing: Map<string, KbNode>, d: NodeDraft) {
  const cur = existing.get(d.id);
  if (cur && cur.fm.origin !== FIGMA_PLUGIN_ID) {
    if (cur.fm.type !== d.type) return; // a different kind of node with the same id: leave it
    // constant fingerprint: a design update must not turn a verified page into "changed"
    drafts.set(d.id, { id: d.id, type: d.type, title: cur.fm.title, edges: d.edges, blocks: { design: d.blocks!.design! }, fingerprint: "figma.link" });
    return;
  }
  drafts.set(d.id, d);
}

function cleanName(s: string): string {
  // "Screens / Orders / List" → "Orders list"; "Button/Primary" handled by the set name
  const parts = s.split("/").map((p) => p.trim()).filter(Boolean);
  const name = parts.length > 1 && /^(screens?|pages?|flows?|web|mobile|desktop)$/i.test(parts[0]!) ? parts.slice(1).join(" ") : parts.join(" ");
  return name.replace(/\s+/g, " ").replace(/^\W+|\W+$/g, "") || s.trim() || "Untitled";
}

function walk(root: FNode): { text: string[]; instances: string[]; targets: string[] } {
  const text: string[] = [];
  const instances: string[] = [];
  const targets: string[] = [];
  const visit = (n: FNode) => {
    if (n.visible === false) return;
    if (n.type === "TEXT" && n.characters?.trim()) text.push(n.characters.replace(/\s+/g, " ").trim());
    if (n.type === "INSTANCE" && n.componentId) instances.push(n.componentId);
    if (n.transitionNodeID) targets.push(n.transitionNodeID);
    for (const i of n.interactions ?? []) for (const a of i.actions ?? []) if (a?.type === "NODE" && a.destinationId && (a.navigation ?? "NAVIGATE") === "NAVIGATE") targets.push(a.destinationId);
    for (const c of n.children ?? []) visit(c);
  };
  visit(root);
  return { text: [...new Set(text)].filter((t) => t.length <= 120).slice(0, 60), instances, targets };
}

function designBlock(o: {
  id: string;
  url: string;
  canvas: string;
  box?: { width: number; height: number };
  text: string[];
  renders: string[];
  nav: string[];
  shot?: string;
  titleOf: Map<string, string>;
  existing: Map<string, KbNode>;
}): string {
  const depth = (o.existing.get(o.id)?.path ?? nodePath("Page", o.id)).split("/").length - 1;
  const up = "../".repeat(depth);
  const title = (id: string) => o.titleOf.get(id) ?? o.existing.get(id)?.fm.title ?? id;
  const link = (type: NodeType, id: string) => `[${title(id).replace(/([[\]])/g, "\\$1")}](${up}${o.existing.get(id)?.path ?? nodePath(type, id)})`;
  const lines = [`In Figma: [${o.canvas}](${o.url})${o.box ? ` · ${Math.round(o.box.width)}×${Math.round(o.box.height)}` : ""}`];
  if (o.shot) lines.push("", `![${title(o.id).replace(/([[\]])/g, "")}](${up}${o.shot})`);
  if (o.renders.length) lines.push("", `**Components:** ${o.renders.map((c) => link("Component", c)).join(", ")}`);
  if (o.nav.length) lines.push("", `**Leads to:** ${o.nav.map((p) => link("Page", p)).join(", ")}`);
  if (o.text.length) lines.push("", "**Text on the screen**", "", ...o.text.map((t) => `- ${t}`));
  return lines.join("\n");
}
