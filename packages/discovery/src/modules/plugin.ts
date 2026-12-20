/**
 * Modules from areas. The static scan cuts the code into areas by URL ("login", "signup", "sessions",
 * "password-reset-tokens"): too many and too small to group documents by. This step groups the areas into
 * modules, the parts of the product that own their data and screens ("Authentication"):
 *
 *   1. The repo first: modules the code declares (NestJS or Angular modules, Django apps, folders under
 *      modules/, features/ or domains/) are used as they are when they hold most of the code. No model.
 *   2. Otherwise the code groups the areas by weighted ties (a feature spanning both, a call into the other's
 *      API, data one owns and the other uses, linked screens; data most areas use, like a User table, counts
 *      little), with average linkage so one link does not chain everything together. A model only names each
 *      group; a name its areas do not support falls back to the biggest area's name; a critic model may reject
 *      the group. Recorded sessions are reported as evidence (what is used together is a capability more than a
 *      module). Areas in a module a person approved are seeds: new areas tied to them join that module.
 *   3. Technical areas (error pages, health checks, test endpoints) go to one "Platform" module: they belong in
 *      the service's technical design, not in a business document.
 *
 * An area joins its module with a `part_of` edge; the area keeps its own page. When the module's name is an
 * area's own name ("Documents" for documents, signatures and dashboard), that area is the module. Modules a
 * person approved or wrote stay as they are; new areas may be added to them.
 */
import { groundedVerdict } from "../critic.js";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeId, nodePath, slugify, stableHash, type KbNode, type NodeDraft } from "@kbx/spec";
import { cacheId, type LlmProvider } from "@kbx/llm";
import { definePlugin } from "../plugin.js";
import { jsonList } from "../intake/extract.js";
import { near, undirected } from "../features/plugin.js";
import { endpointPatterns, mergeTie, NOT_A_FEATURE, shapeOf, SourceCache, type FeatureKind, type Shape } from "../features/refine.js";

export const MODULES_PLUGIN_ID = "discovery.modules";
/** Bump when a prompt changes: invalidates the cache. */
export const MODULES_PROMPT_VERSION = "modules-1";

export interface ModulesOptions {
  /** declared: only modules the code declares; grouped: always ask the model; auto (default): declared when the code has them. */
  mode?: "auto" | "declared" | "grouped";
  /** Ask the critique model to judge each grouping (default true when a critique route is set). */
  critic?: boolean;
}

export interface ModuleCandidate {
  /** The group's label in the prompt (G1, G2…). */
  group: string;
  title: string;
  description: string;
}

const MEMBER_TYPES = new Set(["Page", "Component", "Form", "Endpoint"]);
const TECH_ROUTE = /(^|\/)(health|healthz|readyz?|livez?|ping|metrics|test[-\w]*|debug|_error|error|errors|404|500|_app|_document)(\/|$)/i;

const NAMER = `You name the modules of an existing application.
Each group below is a set of code areas that the code ties together: they share APIs, data, screens or features.
Give each GROUP one name: the name a business reader uses for that whole part of the product ("Authentication" for login, signup, sessions and password reset; "Documents", "Billing", "Account settings"). A short noun phrase for what its areas do together, not the name of one area, no ids. description: 1-2 plain sentences.
Exactly one entry per group.

Answer with JSON only:
{"modules":[{"group":"G1","title":"…","description":"…"}]}`;

const CRITIC = `You review a proposed module of an existing application: areas of the code someone says belong to one part of the product.
You get the areas, what each owns in the code (screens, APIs, data, features), and what they share.
Accept when they serve one part of the product that one team could own. Reject when the group mixes unrelated parts (signing documents and paying for a plan), or when the title does not describe them.
Answer with JSON only: {"verdict":"accept"|"reject","why":"one short sentence"}`;

interface Area {
  node: KbNode;
  members: string[];
  files: string[];
  features: KbNode[];
  shape: Shape;
  technical: boolean;
}

export const modulesPlugin = definePlugin({
  id: MODULES_PLUGIN_ID,
  mode: "brownfield",
  description: "Areas cut by URL -> modules (declared in the code, or grouped by a model and judged by the code and a critic)",
  async discover(ctx) {
    const o = ctx.options as ModulesOptions;
    const { nodes } = await ctx.kb.loadAll();
    const live = nodes.filter((n) => n.fm.status !== "stale" && n.fm.status !== "deprecated");
    const byId = new Map(live.map((n) => [n.fm.id, n]));
    const all = new Map(nodes.map((n) => [n.fm.id, n]));
    const warnings: string[] = [];
    const product = live.find((n) => n.fm.type === "Product");
    const reviewed = (n?: KbNode) => !!n && (n.fm.status === "approved" || n.fm.status === "verified" || n.fm.origin === "human");

    // modules a person approved or wrote (and the areas already in them) stay as they are
    const moduleNodes = live.filter((n) => n.fm.type === "Module");
    const parentOf = (n: KbNode) => (n.fm.edges.part_of ?? []).find((x) => byId.get(x)?.fm.type === "Module");
    // areas: what the static scan cut by URL. Modules: the rest (from documents, people, or this step);
    // this step's own proposals are made again each run, the others are kept as they are.
    const isArea = (m: KbNode) => m.fm.origin === "discovery.static";
    const kept = moduleNodes.filter((m) => !isArea(m) && (m.fm.origin !== MODULES_PLUGIN_ID || reviewed(m)));
    const keptIds = new Set(kept.map((m) => m.fm.id));
    // an area already in a kept module stays there (its link is kept claimed below)
    const fixedLinks = moduleNodes.filter((m) => isArea(m) && parentOf(m) && keptIds.has(parentOf(m)!)).map((m) => [m.fm.id, parentOf(m)!] as const);
    const areasNodes = moduleNodes.filter((m) => isArea(m));
    if (areasNodes.length < 2) return { drafts: [] as NodeDraft[], warnings: ["fewer than 2 areas: nothing to group"], stats: { areas: areasNodes.length } as Record<string, number> };

    // what each area owns
    const src = new SourceCache(ctx.repo);
    const patterns = endpointPatterns(live);
    const features = live.filter((n) => n.fm.type === "Feature");
    const areas = new Map<string, Area>();
    for (const m of areasNodes.sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
      const own = live.filter((n) => MEMBER_TYPES.has(n.fm.type) && (n.fm.edges.part_of ?? []).includes(m.fm.id)).map((n) => n.fm.id);
      // the components its screens render carry the code (pages are often thin wrappers), unless they have a module of their own
      const members = [...own];
      for (let depth = 0, frontier = own; depth < 2; depth++) {
        const next = frontier.flatMap((x) => byId.get(x)?.fm.edges.renders ?? []).filter((c) => byId.get(c)?.fm.type === "Component" && !parentOf(byId.get(c)!) && !members.includes(c));
        members.push(...new Set(next));
        frontier = [...new Set(next)];
      }
      // its features: those its own code implements (a feature filed under it by mistake does not count)
      const memberSet = new Set(members);
      const feats = features.filter((f) => live.some((n) => memberSet.has(n.fm.id) && (n.fm.edges.implements ?? []).includes(f.fm.id)));
      const shape = await shapeOf({ id: m.fm.id, title: m.fm.title, description: "", members }, live, byId, src, patterns);
      // the data it owns (entities filed under it) counts as written by it
      for (const e of live) if (e.fm.type === "Entity" && (e.fm.edges.part_of ?? []).includes(m.fm.id)) shape.writes.add(e.fm.id);
      const routes = [...shape.pages, ...members.filter((x) => byId.get(x)?.fm.type === "Endpoint")].map((x) => String(byId.get(x)?.fm.attrs.path ?? byId.get(x)?.fm.attrs.route ?? "")).filter(Boolean);
      const businessFeatures = feats.filter((f) => !NOT_A_FEATURE.has(f.fm.attrs.kind as FeatureKind));
      const technical = !businessFeatures.length && (TECH_ROUTE.test(`/${m.fm.attrs.resource ?? slugify(m.fm.title)}`) || (routes.length > 0 && routes.every((r) => TECH_ROUTE.test(r))));
      const files = [...new Set(members.flatMap((x) => (byId.get(x)?.fm.evidence.code ?? []).map((r) => r.replace(/#.*$/, ""))))];
      areas.set(m.fm.id, { node: m, members, files, features: feats, shape, technical });
    }

    const adjacency = undirected(live);
    // features whose parts sit in two areas tie those areas
    const spans = new Map<string, string>();
    for (const f of features) {
      const where = new Set<string>();
      for (const n of live) if ((n.fm.edges.implements ?? []).includes(f.fm.id)) for (const p of n.fm.edges.part_of ?? []) if (areas.has(p)) where.add(p);
      for (const p of f.fm.edges.part_of ?? []) if (areas.has(p)) where.add(p);
      const w = [...where].sort();
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) spans.set(`${w[i]}|${w[j]}`, `feature "${f.fm.title}" spans both`);
    }
    const tie = (a: string, b: string): string | undefined => spans.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? mergeTie(areas.get(a)!.shape, areas.get(b)!.shape, adjacency, near, byId);

    type Group = { id: string; title: string; description: string; areas: string[]; technical: boolean; ties: string[]; sessions: { any: number; together: number }; critic?: string; declared?: string; target?: KbNode; lead?: string };
    const groups: Group[] = [];
    const rejected: { title: string; why: string }[] = [];
    const taken = new Set<string>();
    let calls = 0;

    const business = [...areas.values()].filter((a) => !a.technical && !fixedLinks.some(([x]) => x === a.node.fm.id));
    const fixedAreas = [...areas.values()].filter((a) => fixedLinks.some(([x]) => x === a.node.fm.id));
    const technical = [...areas.values()].filter((a) => a.technical && !fixedLinks.some(([x]) => x === a.node.fm.id));

    // 1. modules the code declares
    let mode = o.mode ?? "auto";
    const declared = mode === "grouped" ? new Map<string, string>() : await declaredModules(ctx.repo);
    if (mode !== "grouped") {
      const assign = new Map<string, string[]>(); // declared dir -> areas
      let covered = 0;
      let total = 0;
      for (const a of business) {
        const counts = new Map<string, number>();
        for (const f of a.files) {
          total++;
          const dir = [...declared.keys()].filter((d) => f === d || f.startsWith(`${d}/`)).sort((x, y) => y.length - x.length)[0];
          if (dir) (covered++, counts.set(dir, (counts.get(dir) ?? 0) + 1));
        }
        const best = [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
        if (best && best[1] * 2 >= a.files.length) assign.set(best[0], [...(assign.get(best[0]) ?? []), a.node.fm.id]);
      }
      if (mode === "declared" || (total && covered / total >= 0.5)) {
        mode = "declared";
        for (const [dir, ids] of [...assign].sort(([x], [y]) => x.localeCompare(y))) {
          const title = declared.get(dir)!;
          groups.push({ id: "", title, description: "", areas: ids.sort(), technical: false, ties: [`declared in the code: ${dir}`], sessions: sessionsOf(ids, areas), declared: dir });
          for (const x of ids) taken.add(x);
        }
      } else mode = "grouped";
    }

    // 2. the code groups the areas (weighted ties), the model names each group, the critic judges it
    if (mode === "grouped" && business.length >= 2) {
      const llm = ctx.llm?.for("generate");
      if (!llm) throw new Error(`${MODULES_PLUGIN_ID} needs a model to name modules: set llm.routes.generate in kbx.config.json (a local model is fine), or use discovery.options.modules.mode "declared"`);
      const critic = o.critic === false ? undefined : ctx.llm?.for("critique");
      const dir = path.join(ctx.workDir, "proposals");
      const linked = (a: string, b: string) => {
        for (const x of areas.get(a)!.members) for (const y of areas.get(b)!.members) if (near(x, y, adjacency, 2)) return `linked parts ${byId.get(x)?.fm.title ?? x} / ${byId.get(y)?.fm.title ?? y}`;
        return undefined;
      };
      const weigh = tieWeights([...business, ...fixedAreas], areas, tie, byId, linked);
      const parentOfFixed = new Map(fixedLinks);
      if (process.env.KBX_DEBUG_MODULES) {
        const ids = [...business, ...fixedAreas].map((a) => a.node.fm.id);
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const x = weigh(ids[i]!, ids[j]!); if (x.w) ctx.log?.(`tie ${ids[i]} ${ids[j]} ${x.w} ${x.why.join(", ")}`); }
      }
      const clusters = clusterAreas([...business, ...fixedAreas].map((a) => a.node.fm.id), weigh, (x) => parentOfFixed.get(x), (x) => !areas.get(x)!.members.length);
      const fresh: string[][] = [];
      for (const c of clusters) {
        const parent = c.map((x) => parentOfFixed.get(x)).find(Boolean);
        const free = c.filter((x) => !parentOfFixed.has(x));
        if (parent) {
          // new areas join a module a person approved
          if (free.length) {
            groups.push({ id: parent, title: byId.get(parent)!.fm.title, description: "", areas: free.sort(), technical: false, ties: tiesWithin(c, weigh), sessions: sessionsOf(free, areas), target: byId.get(parent) });
            for (const x of free) taken.add(x);
          }
        } else fresh.push(c);
      }
      if (fresh.length) {
        const prompt = fresh.map((c, i) => [`Group G${i + 1}, areas: ${c.map((a) => byId.get(a)!.fm.title).join(", ")}`, ...c.map((a) => `  - ${describeArea(areas.get(a)!, [], () => undefined, byId)}`), `  shared in the code: ${tiesWithin(c, weigh).slice(0, 6).join("; ")}`].join("\n")).join("\n\n");
        calls++;
        ctx.progress?.("modules: naming the groups");
        const names = await ask(llm, NAMER, prompt, dir, "modn", parseModules).catch((e: Error) => (warnings.push(`naming skipped (${e.message})`), [] as ModuleCandidate[]));
        for (const [i, c] of fresh.entries()) {
          const areaTitles = new Set(c.map((a) => slugify(byId.get(a)!.fm.title)));
          const forGroup = names.filter((x) => x.group === `G${i + 1}`);
          const named = forGroup.find((x) => !areaTitles.has(slugify(x.title))) ?? forGroup[0] ?? (names.length === fresh.length ? names[i] : undefined);
          // a name its areas do not support falls back to the biggest area's own name
          const biggest = [...c].sort((x, y) => areas.get(y)!.members.length - areas.get(x)!.members.length || x.localeCompare(y))[0]!;
          const titleOk = named?.title && titleFits(named.title, c, areas, byId);
          if (named?.title && !titleOk) warnings.push(`module name "${named.title}" does not fit its areas; named after ${byId.get(biggest)!.fm.title}`);
          const title = titleOk ? named!.title : byId.get(biggest)!.fm.title;
          const id = makeId("Module", title);
          if (all.get(id)?.fm.status === "deprecated" && all.get(id)!.fm.origin === MODULES_PLUGIN_ID) {
            rejected.push({ title, why: "rejected before (deprecated in the KB)" });
            continue;
          }
          const ties = tiesWithin(c, weigh);
          let criticWhy: string | undefined;
          if (critic) {
            calls++;
            ctx.progress?.(`modules: critic on "${title}"`);
            const r = await askCritic(critic, { group: `G${i + 1}`, title, description: named?.description ?? "" }, c, ties, areas, byId, dir).catch((e: Error) => (warnings.push(`critic skipped for "${title}" (${e.message})`), undefined));
            if (r?.verdict === "reject") {
              rejected.push({ title: `${title} (${c.map((a) => byId.get(a)!.fm.title).join(", ")})`, why: `critic: ${r.why || "rejected"}` });
              continue;
            }
            criticWhy = r?.why;
          }
          groups.push({ id, title, description: named?.description ?? "", areas: [...c].sort(), technical: false, ties, sessions: sessionsOf(c, areas), critic: criticWhy });
          for (const x of c) taken.add(x);
        }
      }
    }

    // 3. technical areas: one platform module
    if (technical.length >= 1) {
      groups.push({ id: "", title: "Platform", description: "Technical parts of the application: error pages, health checks, test and support endpoints. Described in the service's technical design, not in a business document.", areas: technical.map((a) => a.node.fm.id).sort(), technical: true, ties: ["technical: error pages, health checks or test endpoints, and no user-facing feature"], sessions: { any: 0, together: 0 } });
      for (const a of technical) taken.add(a.node.fm.id);
    }

    // ids: a module named like one of its areas is that area
    for (const g of groups) {
      if (g.target) continue;
      const own = makeId("Module", g.title);
      if (g.areas.includes(own)) g.lead = own;
      // named like an area outside the group: a module of its own, not that area's page
      g.id = !g.lead && all.has(own) && all.get(own)!.fm.origin !== MODULES_PLUGIN_ID ? makeId("Module", `${g.title} module`) : own;
    }

    const drafts: NodeDraft[] = [];
    const confidence = (g: Group) => {
      const pairs = (g.areas.length * (g.areas.length - 1)) / 2 || 1;
      return g.declared ? 0.8 : g.technical ? 0.7 : Math.round((0.3 + 0.3 * Math.min(1, g.ties.length / pairs) + 0.2 * (g.sessions.any ? g.sessions.together / g.sessions.any : 0) + (g.critic !== undefined ? 0.1 : 0)) * 100) / 100;
    };
    for (const g of groups) {
      const block = evidenceBlock(g, areas, byId);
      if (g.lead || g.target) {
        // the module is an existing node (an area, or a module a person made): it gets the evidence and the links
        const n = byId.get(g.lead ?? g.target!.fm.id)!;
        drafts.push({ id: n.fm.id, type: "Module", title: n.fm.title, attrs: { areas: g.areas.length, ...(g.technical ? { technical: true } : {}) }, blocks: { grouping: { heading: "Areas in this module", content: block } }, fingerprint: "modules.lead" });
      } else {
        const keep = all.get(g.id);
        if (keep && reviewed(keep)) drafts.push({ id: g.id, type: "Module", title: keep.fm.title, fingerprint: "modules.reviewed" });
        else
          drafts.push({
            id: g.id,
            type: "Module",
            title: g.title,
            status: "proposed",
            confidence: confidence(g),
            tags: ["inferred", ...(g.technical ? ["technical"] : [])],
            attrs: { areas: g.areas.length, ...(g.technical ? { technical: true } : {}), ...(g.declared ? { declared: g.declared } : {}) },
            edges: product ? { part_of: [product.fm.id] } : {},
            blocks: {
              summary: { heading: "Summary", content: g.description || "_The model gave no description._" },
              grouping: { heading: "Areas in this module", content: block },
            },
            fingerprint: stableHash({ t: g.title, d: g.description, a: g.areas, x: g.ties }),
          });
      }
      for (const a of g.areas) {
        if (a === g.lead) continue;
        const n = byId.get(a)!;
        drafts.push({ id: a, type: "Module", title: n.fm.title, edges: { part_of: [g.lead ?? g.target?.fm.id ?? g.id] }, fingerprint: "modules.link" });
      }
    }
    for (const [a, parent] of fixedLinks) drafts.push({ id: a, type: "Module", title: byId.get(a)!.fm.title, edges: { part_of: [parent] }, fingerprint: "modules.link" });
    // modules approved earlier stay claimed even when this run's answer differs
    for (const m of nodes)
      if (m.fm.type === "Module" && m.fm.origin === MODULES_PLUGIN_ID && reviewed(m) && !drafts.some((d) => d.id === m.fm.id)) drafts.push({ id: m.fm.id, type: "Module", title: m.fm.title, fingerprint: "modules.reviewed" });

    // what was grouped, rejected and left alone: on the product page
    if (product) {
      const from = path.posix.dirname(product.path);
      const link = (id: string, title: string) => `[${title.replace(/([[\]])/g, "\\$1")}](${path.posix.relative(from, all.get(id)?.path ?? nodePath("Module", id))})`;
      const lines = [mode === "declared" ? "Modules declared in the code:" : "Modules grouped from the code's areas:", ""];
      for (const g of groups) lines.push(`- **${link(g.lead ?? g.target?.fm.id ?? g.id, g.title)}**${g.technical ? " (technical)" : ""}: ${g.areas.map((a) => byId.get(a)!.fm.title).join(", ")}`);
      const alone = [...areas.keys()].filter((a) => !taken.has(a) && !fixedLinks.some(([x]) => x === a));
      if (alone.length) lines.push("", `**Modules on their own** (${alone.length}): ${alone.map((a) => byId.get(a)!.fm.title).join(", ")}`);
      if (rejected.length) lines.push("", "**Not grouped** (the model suggested it, the code or the critic did not support it):", "", ...rejected.map((r) => `- ${r.title}: ${r.why}`));
      drafts.push({ id: product.fm.id, type: "Product", title: product.fm.title, blocks: { "module-proposals": { heading: "Modules", content: lines.join("\n") } }, fingerprint: "modules.report" });
    }
    if (rejected.length) warnings.push(`${rejected.length} grouping(s) not proposed (listed on the product page)`);

    return {
      drafts,
      warnings,
      stats: { calls, areas: areas.size, modules: groups.length, grouped: taken.size, alone: areas.size - taken.size - fixedLinks.length, technical: technical.length, rejected: rejected.length, declared: mode === "declared" ? 1 : 0 },
    };
  },
});

// ---------------------------------------------------------------------------- evidence

function sessionsOf(ids: string[], areas: Map<string, Area>): { any: number; together: number } {
  const any = new Set(ids.flatMap((i) => [...areas.get(i)!.shape.journeys]));
  const together = [...any].filter((j) => ids.filter((i) => areas.get(i)!.shape.journeys.has(j)).length >= 2).length;
  return { any: any.size, together };
}

function describeArea(a: Area, others: Area[], tie: (a: string, b: string) => string | undefined, byId: Map<string, KbNode>): string {
  const route = (id: string) => String(byId.get(id)?.fm.attrs.path ?? byId.get(id)?.fm.attrs.route ?? byId.get(id)?.fm.title ?? id);
  const eps = a.members.filter((m) => byId.get(m)?.fm.type === "Endpoint").map((e) => `${String(byId.get(e)?.fm.attrs.method ?? "").toUpperCase()} ${route(e)}`.trim());
  const data = [...new Set([...a.shape.writes, ...a.shape.reads])].map((e) => byId.get(e)?.fm.title ?? e);
  const parts = [
    a.shape.pages.size ? `screens ${[...a.shape.pages].map(route).slice(0, 6).join(", ")}` : "",
    eps.length ? `APIs ${eps.slice(0, 6).join(", ")}` : "",
    data.length ? `data ${data.slice(0, 6).join(", ")}` : "",
    a.features.length ? `features ${a.features.map((f) => f.fm.title).slice(0, 8).join(", ")}` : "",
  ].filter(Boolean);
  const ties = others.filter((b) => b !== a).map((b) => [b.node.fm.id, tie(a.node.fm.id, b.node.fm.id)] as const).filter(([, t]) => t).map(([b, t]) => `${t} with ${b}`);
  return `[${a.node.fm.id}] "${a.node.fm.title}" (${parts.join("; ") || "no screens or APIs"})${ties.length ? `; ties: ${ties.slice(0, 5).join("; ")}` : ""}`;
}

const VAGUE = new Set(["management", "manage", "general", "core", "system", "module", "modules", "service", "services", "features", "feature", "handling", "misc", "other", "application", "user", "users", "data", "settings"]);
const ACCESS_NAME = /\b(auth|login|logout|signin|signup|sign[- ]?(in|up|out)|register|password|session|sessions|token|tokens|verify|verification|oauth|sso|mfa|2fa|otp)\b/i;

type Weigh = (a: string, b: string) => { w: number; why: string[] };

/**
 * How strongly the code ties two areas: a feature spanning both or a call into the other's API (3), screens
 * that link or render each other (2), data one owns and the other uses (2; less when most areas use it, as a
 * User table is), data both write (1.5) or read (0.5), names that are both about access (1).
 */
export function tieWeights(
  list: { node: KbNode; members: string[]; shape: Shape }[],
  areas: Map<string, { node: KbNode; shape: Shape; members: string[] }>,
  tie: (a: string, b: string) => string | undefined,
  byId: Map<string, KbNode>,
  linked: (a: string, b: string) => string | undefined = () => undefined,
): Weigh {
  const owned = new Map<string, Set<string>>(); // area -> entities filed under it
  const ownEps = new Map<string, Set<string>>();
  for (const a of list) {
    owned.set(a.node.fm.id, new Set([...byId.values()].filter((e) => e.fm.type === "Entity" && (e.fm.edges.part_of ?? []).includes(a.node.fm.id)).map((e) => e.fm.id)));
    ownEps.set(a.node.fm.id, new Set(a.members.filter((m) => byId.get(m)?.fm.type === "Endpoint")));
  }
  const touch = new Map<string, number>();
  for (const a of list) for (const e of new Set([...a.shape.writes, ...a.shape.reads])) touch.set(e, (touch.get(e) ?? 0) + 1);
  const hub = (e: string) => ((touch.get(e) ?? 0) > Math.max(2, list.length / 3) ? 0.3 : 1);
  const name = (i: string) => byId.get(i)?.fm.title ?? i;
  const cache = new Map<string, { w: number; why: string[] }>();
  return (a, b) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const A = areas.get(a)!.shape;
    const B = areas.get(b)!.shape;
    const why: string[] = [];
    let w = 0;
    const t = tie(a, b);
    if (t?.startsWith("feature")) (w += 3, why.push(t));
    const calls = [...A.endpoints].filter((e) => ownEps.get(b)!.has(e)).concat([...B.endpoints].filter((e) => ownEps.get(a)!.has(e)));
    if (calls.length) (w += 3, why.push(`calls ${String(byId.get(calls[0]!)?.fm.attrs.path ?? calls[0])}`));
    else if (t?.startsWith("same API")) (w += 2, why.push(t));
    // a shared screen ties two areas; a link between their screens much less (a top navigation links everything)
    const link = t?.startsWith("linked parts") ? t : linked(a, b);
    if (t?.startsWith("same screen")) (w += 2, why.push(t));
    else if (link) (w += 1, why.push(link));
    let data = 0;
    let dataWhy = "";
    const useA = new Set([...A.writes, ...A.reads]);
    const useB = new Set([...B.writes, ...B.reads]);
    for (const e of new Set([...useA].filter((x) => useB.has(x)))) {
      const own = owned.get(a)!.has(e) || owned.get(b)!.has(e);
      const v = (own ? 2 : A.writes.has(e) && B.writes.has(e) ? 1.5 : 0.5) * hub(e);
      if (v > data) (data = v, (dataWhy = `${own ? "owns or uses" : "both use"} ${name(e)}`));
    }
    if (data) (w += data, why.push(dataWhy));
    if (ACCESS_NAME.test(name(a)) && ACCESS_NAME.test(name(b))) (w += 1, why.push("both about access"));
    const out = { w: Math.round(w * 10) / 10, why };
    cache.set(key, out);
    return out;
  };
}

/**
 * Areas joined by strong ties (2 or more), strongest first; a group stays small enough to be a module. An area
 * with no code of its own (only data) joins the group it is most tied to. Areas in different approved modules
 * are never joined.
 */
export function clusterAreas(ids: string[], weigh: Weigh, fixedParent: (id: string) => string | undefined = () => undefined, dataOnly: (id: string) => boolean = () => false): string[][] {
  const of = new Map(ids.map((i) => [i, i]));
  const find = (i: string): string => (of.get(i) === i ? i : find(of.get(i)!));
  const members = (r: string) => ids.filter((i) => find(i) === r);
  const max = Math.max(5, Math.ceil(ids.length / 2));
  const parentOf = (r: string) => members(r).map(fixedParent).find(Boolean);
  const edges: [string, string, number][] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) edges.push([ids[i]!, ids[j]!, weigh(ids[i]!, ids[j]!).w]);
  edges.sort((x, y) => y[2] - x[2] || x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
  void edges;
  // average linkage: two groups join when their areas are, on average, strongly tied (no chains through one link)
  for (;;) {
    const roots = [...new Set(ids.map(find))];
    let best: [string, string, number] | undefined;
    for (let i = 0; i < roots.length; i++)
      for (let j = i + 1; j < roots.length; j++) {
        const A = members(roots[i]!);
        const B = members(roots[j]!);
        if (A.length + B.length > max) continue;
        const pa = parentOf(roots[i]!);
        const pb = parentOf(roots[j]!);
        if (pa && pb && pa !== pb) continue;
        let sum = 0;
        for (const x of A) for (const y of B) sum += weigh(x, y).w;
        const avg = sum / (A.length * B.length);
        if (avg >= (A.length + B.length > 2 ? 1.6 : 2) && (!best || avg > best[2])) best = [roots[i]!, roots[j]!, avg];
      }
    if (!best) break;
    of.set(best[1], best[0]);
  }
  // areas with only data (no screens or APIs) join the group they are most tied to, by the sum of their ties
  for (const a of ids) {
    if (members(find(a)).length > 1 || !dataOnly(a)) continue;
    let best: [string, number] | undefined;
    for (const r of new Set(ids.map(find))) {
      if (r === find(a) || members(r).length < 2 || members(r).length >= max) continue;
      const sum = members(r).reduce((n, m) => n + weigh(a, m).w, 0);
      if (sum >= 2 && (!best || sum > best[1])) best = [r, sum];
    }
    if (best && !(fixedParent(a) && parentOf(best[0]) && fixedParent(a) !== parentOf(best[0]))) of.set(a, best[0]);
  }
  return [...new Set(ids.map(find))].map(members).filter((g) => g.length >= 2).sort((x, y) => y.length - x.length || x[0]!.localeCompare(y[0]!));
}

function tiesWithin(c: string[], weigh: Weigh): string[] {
  const out: string[] = [];
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) for (const w of weigh(c[i]!, c[j]!).why) out.push(w);
  return [...new Set(out)];
}

/** The module's name must say something its areas say (titles, features, data, routes). */
export function titleFits(title: string, ids: string[], areas: Map<string, { node: KbNode; features: KbNode[]; shape: Shape }>, byId: Map<string, KbNode>): boolean {
  const text = ids
    .flatMap((i) => [areas.get(i)!.node.fm.title, ...areas.get(i)!.features.map((f) => f.fm.title), ...[...areas.get(i)!.shape.writes, ...areas.get(i)!.shape.reads].map((e) => byId.get(e)?.fm.title ?? ""), ...[...areas.get(i)!.shape.pages].map((p) => String(byId.get(p)?.fm.attrs.route ?? ""))])
    .join(" ")
    .toLowerCase();
  const words = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !VAGUE.has(w));
  // "Authentication" is said by "auth", "Billing" by "bill": compare stems
  return !words.length || words.some((w) => text.includes(w.slice(0, Math.max(4, w.length - 4))) || (w.startsWith("auth") && ACCESS_NAME.test(text)));
}

function evidenceBlock(g: { title: string; areas: string[]; ties: string[]; sessions: { any: number; together: number }; critic?: string; declared?: string; technical: boolean; lead?: string }, areas: Map<string, Area>, byId: Map<string, KbNode>): string {
  const lines = [
    g.declared
      ? `Declared in the code (\`${g.declared}\`). Approve it, or rename it to the business's words.`
      : g.technical
        ? "Technical areas: they belong in the service's technical design, not in a business document."
        : "Grouped from the areas the code is cut into (by URL), by what their code shares; named by a model and checked by a critic. Approve it if it is a real part of the product, rename it, or reject it.",
    "",
    "| Area | Screens | APIs | Features |",
    "|---|---|---|---|",
    ...g.areas.map((a) => {
      const x = areas.get(a)!;
      const n = x.node;
      const eps = x.members.filter((m) => byId.get(m)?.fm.type === "Endpoint").length;
      return `| ${n.fm.title}${a === g.lead ? " (this page)" : ""} | ${x.shape.pages.size} | ${eps} | ${x.features.map((f) => f.fm.title).join(", ") || "-"} |`;
    }),
  ];
  if (!g.declared && !g.technical) {
    lines.push("", `- **Code**: ${g.ties.join("; ") || "joined to a module a person made"}`);
    lines.push(`- **Recorded sessions**: ${g.sessions.any ? `${g.sessions.together} of ${g.sessions.any} session(s) that used one area used another` : "none use these areas yet"}`);
    if (g.critic !== undefined) lines.push(`- **Critic model**: accepted${g.critic ? ` (${g.critic})` : ""}`);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------- the repo first

/** Modules the code declares: folder -> title. Repo-relative, forward slashes. */
export async function declaredModules(repo: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const title = (s: string) => s.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
  const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "target", ".git", ".next", "__pycache__", "venv", ".venv", "test", "tests", "__tests__", "e2e"]);
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const rel = path.relative(repo, dir).split(path.sep).join("/");
    const names = new Set(entries.map((e) => e.name));
    // Django app: apps.py with models.py or views.py
    if (rel && names.has("apps.py") && (names.has("models.py") || names.has("views.py"))) out.set(rel, title(path.basename(dir)));
    for (const e of entries) {
      if (e.isFile() && /\.module\.ts$/.test(e.name) && !/^(app|shared|common|core)\.module\.ts$/.test(e.name)) {
        const src = await readFile(path.join(dir, e.name), "utf8").catch(() => "");
        if (/@(Ng)?Module\s*\(/.test(src) && rel) out.set(rel, title(e.name.replace(/\.module\.ts$/, "")));
      }
    }
    // modules/<x>, features/<x>, domains/<x>: each sub-folder with code of its own
    if (/(^|\/)(modules|features|domains|bounded-contexts)$/.test(rel)) {
      const subs = entries.filter((e) => e.isDirectory() && !SKIP.has(e.name));
      if (subs.length >= 2) for (const s of subs) if (await hasCode(path.join(dir, s.name))) out.set(`${rel}/${s.name}`, title(s.name));
    }
    if (depth <= 0) return;
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && !SKIP.has(e.name)) await walk(path.join(dir, e.name), depth - 1);
  };
  await walk(repo, 6);
  return out;
}

async function hasCode(dir: string): Promise<boolean> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries.filter((e) => e.isFile() && /\.(ts|tsx|js|jsx|py|java|kt|cs|go|rb|php)$/.test(e.name)).length >= 2;
}

// ---------------------------------------------------------------------------- model

export function parseModules(raw: string): ModuleCandidate[] {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return jsonList(raw, "modules")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({ group: str(x.group).toUpperCase(), title: str(x.title), description: str(x.description) }))
    .filter((x) => x.title);
}

async function ask<T>(llm: LlmProvider, system: string, prompt: string, dir: string, prefix: string, parse: (raw: string) => T): Promise<T> {
  const key = createHash("sha1").update(`${MODULES_PROMPT_VERSION}\n${cacheId(llm)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `${prefix}-${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as T;
  const out = parse(await llm.complete({ system, prompt, maxTokens: 3000 }));
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(out, null, 2));
  return out;
}

function askCritic(llm: LlmProvider, c: ModuleCandidate, ids: string[], ties: string[], areas: Map<string, Area>, byId: Map<string, KbNode>, dir: string): Promise<{ verdict: string; why: string }> {
  const prompt = [
    `Proposed module: "${c.title}" - ${c.description}`,
    `Its areas:\n${ids.map((i) => `- ${describeArea(areas.get(i)!, [], () => undefined, byId)}`).join("\n")}`,
    `Shared in the code: ${ties.join("; ") || "nothing"}`,
  ].join("\n\n");
  return groundedVerdict(prompt, (p) => ask(llm, CRITIC, p, dir, "modc", (raw) => {
    const m = raw.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
    try {
      const j = JSON.parse(m?.[0] ?? "{}") as { verdict?: string; why?: string };
      return { verdict: /reject/i.test(String(j.verdict)) ? "reject" : "accept", why: String(j.why ?? "").slice(0, 200) };
    } catch {
      return { verdict: /"?verdict"?\s*:\s*"?reject/i.test(raw) ? "reject" : "accept", why: "" };
    }
  }));
}

/** The module a node belongs to at the top: an area's module, or the area itself when it stands alone. */
export function topModuleOf(n: KbNode, byId: Map<string, KbNode>): string | undefined {
  let mod = (n.fm.type === "Module" ? n.fm.id : undefined) ?? (n.fm.edges.part_of ?? []).find((x) => byId.get(x)?.fm.type === "Module");
  for (let i = 0; mod && i < 5; i++) {
    const up = (byId.get(mod)?.fm.edges.part_of ?? []).find((x) => byId.get(x)?.fm.type === "Module" && x !== mod);
    if (!up) break;
    mod = up;
  }
  return mod;
}
