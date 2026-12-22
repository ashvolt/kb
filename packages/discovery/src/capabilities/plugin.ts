/**
 * Capabilities from features: an existing app's KB has features (found in its code) but nothing groups them
 * by business purpose. A model proposes the grouping; two independent sets of evidence judge it, like a
 * discriminator judges a generator:
 *
 *   - the code: features of one capability share data, APIs, screens or a module, or sit near each other
 *     in the graph;
 *   - the running app: recorded journeys (kbx record, e2e tests and their runs, traces) show which features
 *     people use together. The autopilot's walks are left out: they follow the module structure, not people.
 *
 * A second model (the critique route) then accepts or rejects each grouping with both sets of evidence in
 * front of it. Whatever was rejected goes back to the first model once, with the reasons. The model may also
 * point out features that are the same thing twice; a pair is reported only when their code overlaps.
 * Accepted capabilities are `proposed` (the review queue), with `realizes` links from their features.
 */
import { groundedVerdict } from "../critic.js";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeId, slugify, stableHash, type KbNode, type NodeDraft } from "@kbx/spec";
import { cacheId, type LlmProvider } from "@kbx/llm";
import { definePlugin } from "../plugin.js";
import { findByTitle } from "../titles.js";
import { jsonList } from "../intake/extract.js";
import { near, undirected } from "../features/plugin.js";

export const CAPABILITIES_PLUGIN_ID = "discovery.capabilities";
/** Bump when a prompt changes: invalidates the cache. */
export const CAPABILITIES_PROMPT_VERSION = "capabilities-1";

export interface CapabilitiesOptions {
  /** Ask the critique model to judge each grouping (default true when a critique route is set). */
  critic?: boolean;
  /** Ask again once about what was rejected (default true). */
  repair?: boolean;
  /** A capability whose features take part in more workflows than this is sent back to be split (default 9). */
  splitAbove?: number;
  /** Propose business areas (groups of capabilities) when there are at least this many capabilities (default 10; 0 turns it off). */
  areasFrom?: number;
}

export interface CapabilityCandidate {
  title: string;
  description: string;
  features: string[];
  /** Title of an existing capability (from intake or a person) these features belong to. */
  existing?: string;
}

export interface Footprint {
  id: string;
  title: string;
  summary: string;
  module?: string;
  pages: Set<string>;
  endpoints: Set<string>;
  entities: Set<string>;
  members: Set<string>;
  /** Recorded journeys (not the autopilot's) that show one of its screens or call one of its APIs. */
  journeys: Set<string>;
}

const SYSTEM = `You group the features of an existing application into business capabilities.
A capability is a lasting business ability that several features deliver together, e.g. "Document signing", "Billing", "Account management". An application has a few (usually 3 to 8), not one per feature.

Rules:
- Use only the feature ids given (in square brackets). Put each feature in at most one capability.
- Group by business purpose: features that work on the same things, appear on the same screens, or are used one after another in a journey belong together.
- Leave out pure infrastructure (health checks, redirects). A feature may stay out if it fits nowhere.
- existing: if the features belong to one of the "Existing capabilities", its exact title; otherwise "".
- Title: a short noun phrase a business reader uses ("Document signing"), no ids. description: 1-2 plain sentences.
- duplicates: pairs of feature ids that describe the same thing twice (e.g. "Sign up" and "Sign up for an account").

Answer with JSON only:
{"capabilities":[{"title":"…","description":"…","features":["FEAT-…"],"existing":""}],"duplicates":[["FEAT-…","FEAT-…"]]}`;

const CRITIC = `You review a proposed business capability of an existing application: a group of features someone says belong together.
You get the features, what each touches in the code, and how often they appear together in recorded user journeys.
Accept when the features serve one business purpose and the evidence supports it. Reject when the group mixes unrelated purposes, when the title does not describe the features, or when it is only a technical layer.
Answer with JSON only: {"verdict":"accept"|"reject","why":"one short sentence"}`;

const AREAS = `You group the business capabilities of an application into business areas.
A business area is a broad part of the business that several capabilities serve, e.g. "Sales", "Finance", "Customer service". An application with many capabilities has a few areas (usually 2 to 6), each with 2 or more capabilities.

Rules:
- Name capabilities by their ids (in square brackets), e.g. "CAP-billing". Put each capability in exactly one area where you can.
- existing: if the capabilities belong to one of the "Existing areas", its exact title; otherwise "".
- Title: a short noun phrase a business reader uses, different from every capability's title, no ids. description: 1 plain sentence.

Answer with JSON only:
{"areas":[{"title":"…","description":"…","capabilities":["CAP-…"],"existing":""}]}`;

export const capabilitiesPlugin = definePlugin({
  id: CAPABILITIES_PLUGIN_ID,
  mode: "brownfield",
  description: "Features -> proposed business capabilities (LLM, judged by code and recorded-journey evidence and a critic model)",
  async discover(ctx) {
    const o = ctx.options as CapabilitiesOptions;
    const llm = ctx.llm?.for("generate");
    if (!llm) throw new Error(`${CAPABILITIES_PLUGIN_ID} needs a model: set llm.routes.generate in kbx.config.json (a local model is fine)`);
    const critic = o.critic === false ? undefined : ctx.llm?.for("critique");
    const { nodes } = await ctx.kb.loadAll();
    const live = nodes.filter((n) => n.fm.status !== "stale" && n.fm.status !== "deprecated");
    const byId = new Map(live.map((n) => [n.fm.id, n]));
    const all = new Map(nodes.map((n) => [n.fm.id, n]));
    const features = live.filter((n) => n.fm.type === "Feature").sort((a, b) => a.fm.id.localeCompare(b.fm.id));
    const warnings: string[] = [];
    if (features.length < 2) return { drafts: [] as NodeDraft[], warnings: ["fewer than 2 features: nothing to group (kbx discover -p features first)"], stats: { features: features.length } as Record<string, number> };

    const others = live.filter((n) => n.fm.type === "Capability" && n.fm.origin !== CAPABILITIES_PLUGIN_ID);
    const othersByTitle = new Map(others.map((c) => [slugify(c.fm.title), c]));
    const prints = new Map(features.map((f) => [f.fm.id, footprint(f, live, byId)]));
    const adjacency = undirected(live);
    const cacheDir = path.join(ctx.workDir, "proposals");

    const featureLines = features.map((f) => describe(prints.get(f.fm.id)!, prints, byId));
    const base = [
      others.length ? `Existing capabilities:\n${others.map((c) => `- ${c.fm.title}`).join("\n")}` : "Existing capabilities: none",
      `Features:\n${featureLines.join("\n")}`,
    ].join("\n\n");

    let calls = 0;
    ctx.progress?.("capabilities: proposing");
    calls++;
    const first = await ask(llm, SYSTEM, base, cacheDir);
    const accepted = new Map<string, { c: CapabilityCandidate; features: string[]; code: number; runtime?: number; critic?: string; target?: KbNode; big?: number }>();
    const splitAbove = o.splitAbove ?? 9;
    const rejectedAll: { title: string; why: string }[] = [];
    const taken = new Map<string, string>(); // feature -> capability id

    const consider = async (c: CapabilityCandidate, round: number) => {
      const reject = { push: (r: { title: string; why: string }) => void rejectedAll.push(round ? { ...r, title: r.title.startsWith(`${c.title}: `) ? `${c.title} (second try): ${r.title.slice(c.title.length + 2)}` : `${r.title} (second try)` } : r) };
      const target = (c.existing && findByTitle(othersByTitle, c.existing)) || findByTitle(othersByTitle, c.title);
      const id = target?.fm.id ?? makeId("Capability", c.title);
      if (!target && all.get(id)?.fm.status === "deprecated") return void reject.push({ title: c.title, why: "rejected before (deprecated in the KB)" });
      const free = { ...c, features: c.features.filter((f) => !taken.has(f) || taken.get(f) === id) };
      const verdict = judgeCapability(free, prints, adjacency, byId);
      if ("why" in verdict) return void reject.push({ title: c.title || "(untitled)", why: verdict.why });
      // too many workflows for one page: sent back once to be split (one a person approved is only marked)
      const flows = new Set(verdict.features.flatMap((x) => [...prints.get(x)!.journeys])).size;
      const reviewed = target || ["approved", "verified"].includes(String(all.get(id)?.fm.status));
      let big: number | undefined;
      if (flows > splitAbove && verdict.features.length > 1) {
        if (round === 0 && o.repair !== false && !reviewed) return void reject.push({ title: c.title, why: `too big: its features take part in ${flows} workflows (more than ${splitAbove}); split it into 2 to 4 capabilities, each with one business purpose` });
        big = flows;
      }
      let criticWhy: string | undefined;
      if (critic) {
        calls++;
        ctx.progress?.(`capabilities: critic on "${c.title}"`);
        const v = await askCritic(critic, c, verdict, prints, cacheDir, byId).catch((e: Error) => (warnings.push(`critic skipped for "${c.title}" (${e.message})`), undefined));
        if (v && v.verdict === "reject") return void reject.push({ title: c.title, why: `critic: ${v.why || "rejected"}` });
        criticWhy = v?.why;
      }
      const prev = accepted.get(id);
      const feats = [...new Set([...(prev?.features ?? []), ...verdict.features])].sort();
      accepted.set(id, { c: prev?.c ?? c, features: feats, code: verdict.code, runtime: verdict.runtime, critic: criticWhy ?? prev?.critic, target, ...(big ?? prev?.big ? { big: Math.max(big ?? 0, prev?.big ?? 0) } : {}) });
      for (const f of verdict.features) taken.set(f, id);
      for (const d of verdict.dropped) reject.push({ title: `${c.title}: ${byId.get(d)?.fm.title ?? d}`, why: "left out: shares no data, API, screen or module with the others and no recorded journey uses them together" });
    };
    // larger groups first: a feature named twice goes to the group with more evidence around it
    for (const c of [...first.capabilities].sort((a, b) => b.features.length - a.features.length || a.title.localeCompare(b.title))) await consider(c, 0);

    // repair round: what was rejected goes back once, with the reasons
    const firstRejected = rejectedAll.filter((r) => !r.title.includes(": ")).length;
    const loose = features.filter((f) => !taken.has(f.fm.id)).map((f) => f.fm.id);
    if (o.repair !== false && firstRejected && loose.length) {
      ctx.progress?.("capabilities: asking again about what was rejected");
      const again = [
        base,
        `Accepted so far:\n${[...accepted].map(([, a]) => `- ${a.c.title}: ${a.features.join(", ")}`).join("\n") || "none"}`,
        `Not accepted, with the reason:\n${rejectedAll.map((r) => `- ${r.title}: ${r.why}`).join("\n")}`,
        `Group only these features, which are in no capability yet (or add them to an accepted one with "existing" set to its title): ${loose.join(", ")}`,
      ].join("\n\n");
      calls++;
      const second = await ask(llm, SYSTEM, again, cacheDir).catch((e: Error) => (warnings.push(`second round skipped (${e.message})`), { capabilities: [], duplicates: [] }));
      const acceptedTitles = new Map([...accepted].map(([id, a]) => [slugify(a.c.title), all.get(id) ?? ({ fm: { id, title: a.c.title } } as KbNode)]));
      for (const c of second.capabilities) {
        const own = (c.existing && findByTitle(acceptedTitles, c.existing)) || findByTitle(acceptedTitles, c.title);
        await consider(own ? { ...c, title: own.fm.title, existing: undefined } : c, 1);
      }
      first.duplicates.push(...second.duplicates);
    }

    // the same rejection is said once
    // ... and not at all when a later round got the same capability accepted
    const acceptedNames = new Set([...accepted.values()].map((a) => slugify(a.target?.fm.title ?? a.c.title)));
    const rejected = [...new Map(rejectedAll.map((r) => [`${r.title}|${r.why}`, r])).values()].filter((r) => r.title.includes(": ") || !acceptedNames.has(slugify(r.title.replace(/ \(second try\)$/, ""))));
    // duplicates: the model's pairs and features with nearly the same title, reported only where the code overlaps
    const dupes = judgeDuplicates([...first.duplicates, ...similarTitles(features)], prints);

    const drafts: NodeDraft[] = [];
    // one draft per feature: its capability link and a duplicate note go together
    const featDrafts = new Map<string, NodeDraft>();
    const featDraft = (f: string) => {
      let d = featDrafts.get(f);
      if (!d) featDrafts.set(f, (d = { id: f, type: "Feature", title: byId.get(f)!.fm.title, fingerprint: "capabilities.feature" }));
      return d;
    };
    const product = live.find((n) => n.fm.type === "Product");
    for (const [id, a] of [...accepted].sort(([x], [y]) => x.localeCompare(y))) {
      for (const f of a.features) featDraft(f).edges = { realizes: [id] };
      if (a.target) continue; // an existing capability (intake, a person): only linked
      const keep = all.get(id);
      if (keep && (keep.fm.status === "approved" || keep.fm.status === "verified")) {
        drafts.push({ id, type: "Capability", title: keep.fm.title, fingerprint: "capabilities.reviewed", ...(a.big ? { blocks: { split: splitBlock(a.big, splitAbove) } } : {}) });
        continue;
      }
      drafts.push({
        id,
        type: "Capability",
        title: a.c.title,
        status: "proposed",
        confidence: Math.round((0.3 + 0.3 * a.code + 0.2 * (a.runtime ?? 0) + (a.critic !== undefined ? 0.1 : 0)) * 100) / 100,
        tags: ["inferred"],
        edges: product ? { part_of: [product.fm.id] } : {},
        blocks: {
          summary: { heading: "Summary", content: a.c.description || "_The model gave no description._" },
          inferred: { heading: "Why kbx proposes this", content: evidenceBlock(id, a, prints, byId) },
          ...(a.big ? { split: splitBlock(a.big, splitAbove) } : {}),
        },
        fingerprint: stableHash({ t: a.c.title, d: a.c.description, f: a.features }),
      });
    }
    // capabilities approved earlier stay claimed even when this run's answer differs
    for (const c of nodes)
      if (c.fm.type === "Capability" && c.fm.origin === CAPABILITIES_PLUGIN_ID && !accepted.has(c.fm.id) && (c.fm.status === "approved" || c.fm.status === "verified"))
        drafts.push({ id: c.fm.id, type: "Capability", title: c.fm.title, fingerprint: "capabilities.reviewed" });

    // business areas: when there are many capabilities, a model groups them; checked, and proposed for review
    const areasFrom = o.areasFrom ?? 10;
    const caps = new Map<string, { title: string; description: string; features: string[] }>();
    // capabilities from people and documents, and ours a person approved; ours not proposed again this run go stale
    for (const c of live) if (c.fm.type === "Capability" && (c.fm.origin !== CAPABILITIES_PLUGIN_ID || ["approved", "verified"].includes(c.fm.status))) caps.set(c.fm.id, { title: c.fm.title, description: summaryOf(c), features: nodes.filter((n) => (n.fm.edges.realizes ?? []).includes(c.fm.id)).map((n) => n.fm.title) });
    for (const [id, a] of accepted) caps.set(id, { title: a.target?.fm.title ?? a.c.title, description: a.c.description || caps.get(id)?.description || "", features: a.features.map((x) => byId.get(x)?.fm.title ?? x) });
    const areaOf = new Map<string, string>();
    if (areasFrom > 0 && caps.size >= areasFrom) {
      calls++;
      ctx.progress?.(`capabilities: grouping ${caps.size} capabilities into business areas`);
      const known = live.filter((n) => n.fm.type === "Area");
      const prompt = [
        known.length ? `Existing areas:\n${known.map((x) => `- ${x.fm.title}`).join("\n")}` : "Existing areas: none",
        `Capabilities:\n${[...caps].sort(([x], [y]) => x.localeCompare(y)).map(([id, c]) => `- [${id}] "${c.title}"${c.description ? `: ${c.description.slice(0, 200)}` : ""}${c.features.length ? ` (features: ${c.features.slice(0, 6).join(", ")})` : ""}`).join("\n")}`,
      ].join("\n\n");
      const answer = await askAreas(llm, prompt, cacheDir).catch((e: Error) => (warnings.push(`business areas skipped (${e.message})`), []));
      const { areas, why } = judgeAreas(answer, caps, new Map(known.map((x) => [slugify(x.fm.title), x])), all);
      if (why) warnings.push(`business areas not proposed: ${why}`);
      for (const ar of areas) {
        for (const c of ar.capabilities) areaOf.set(c, ar.id);
        if (ar.target) continue;
        const keep = all.get(ar.id);
        if (keep && (keep.fm.status === "approved" || keep.fm.status === "verified")) drafts.push({ id: ar.id, type: "Area", title: keep.fm.title, fingerprint: "capabilities.reviewed" });
        else
          drafts.push({
            id: ar.id,
            type: "Area",
            title: ar.title,
            status: "proposed",
            confidence: 0.5,
            tags: ["inferred"],
            edges: product ? { part_of: [product.fm.id] } : {},
            blocks: { summary: { heading: "Summary", content: ar.description || "_The model gave no description._" }, inferred: { heading: "Why kbx proposes this", content: `Proposed by a model because the application has ${caps.size} capabilities (${areasFrom} or more). Approve it if it is a real part of the business, rename it, or reject it. Its capabilities: ${ar.capabilities.map((c) => caps.get(c)!.title).join(", ")}.` } },
            fingerprint: stableHash({ t: ar.title, d: ar.description, c: ar.capabilities }),
          });
      }
    }
    // areas approved earlier stay
    for (const n of nodes)
      if (n.fm.type === "Area" && n.fm.origin === CAPABILITIES_PLUGIN_ID && !drafts.some((d) => d.id === n.fm.id) && (n.fm.status === "approved" || n.fm.status === "verified"))
        drafts.push({ id: n.fm.id, type: "Area", title: n.fm.title, fingerprint: "capabilities.reviewed" });
    for (const [c, ar] of areaOf) {
      const d = drafts.find((x) => x.id === c && x.type === "Capability");
      if (d) d.edges = { ...d.edges, part_of: [...new Set([...(d.edges?.part_of ?? []), ar])] };
      else drafts.push({ id: c, type: "Capability", title: caps.get(c)!.title, edges: { part_of: [ar] }, fingerprint: "capabilities.area" });
    }

    for (const [a, b] of dupes) {
      for (const [x, y] of [[a, b], [b, a]] as const)
        Object.assign(featDraft(x), {
          blocks: { duplicate: { heading: "Possible duplicate", content: `May describe the same thing as [${byId.get(y)!.fm.title}](${path.posix.relative(path.posix.dirname(byId.get(x)!.path), byId.get(y)!.path)}): their code overlaps (${overlap(prints.get(x)!, prints.get(y)!)}). Keep one: reject the other in the review queue, or edit the titles if both are real.` } },
        });
    }
    drafts.push(...[...featDrafts.values()].sort((x, y) => x.id.localeCompare(y.id)));

    // what was proposed, rejected and left out: on the product page
    if (product) {
      const lines: string[] = [];
      lines.push(accepted.size ? "Capabilities proposed from the features:" : "_No capability proposed._", "");
      for (const [id, a] of accepted) lines.push(`- **${a.target?.fm.title ?? a.c.title}** (${id}): ${a.features.map((f) => byId.get(f)?.fm.title ?? f).join(", ")}`);
      const left = features.filter((f) => !taken.has(f.fm.id));
      if (left.length) lines.push("", `**In no capability** (${left.length}): ${left.map((f) => f.fm.title).join(", ")}`);
      if (rejected.length) lines.push("", "**Not proposed** (the model suggested it, the evidence or the critic did not support it):", "", ...rejected.map((r) => `- ${r.title}: ${r.why}`));
      if (dupes.length) lines.push("", `**Possible duplicates**: ${dupes.map(([a, b]) => `${byId.get(a)!.fm.title} / ${byId.get(b)!.fm.title}`).join("; ")}`);
      drafts.push({ id: product.fm.id, type: "Product", title: product.fm.title, blocks: { "capability-proposals": { heading: "Proposed capabilities", content: lines.join("\n") } }, fingerprint: "capabilities.report" });
    }
    if (rejected.length) warnings.push(`${rejected.length} grouping(s) or feature(s) not proposed (listed on the product page)`);

    return {
      drafts,
      warnings,
      stats: { calls, features: features.length, proposed: [...accepted.values()].filter((a) => !a.target).length, grouped: taken.size, rejected: rejected.length, duplicates: dupes.length, areas: new Set(areaOf.values()).size, big: [...accepted.values()].filter((a) => a.big).length },
    };
  },
});

// ---------------------------------------------------------------------------- evidence

/** What a feature touches in the code, and the recorded journeys that show it. */
export function footprint(f: KbNode, nodes: KbNode[], byId: Map<string, KbNode>): Footprint {
  const fp: Footprint = {
    id: f.fm.id,
    title: f.fm.title,
    summary: summaryOf(f),
    module: (f.fm.edges.part_of ?? []).find((x) => byId.get(x)?.fm.type === "Module"),
    pages: new Set(),
    endpoints: new Set(),
    entities: new Set(),
    members: new Set(),
    journeys: new Set(),
  };
  for (const n of nodes) {
    if (!(n.fm.edges.implements ?? []).includes(f.fm.id)) continue;
    fp.members.add(n.fm.id);
    if (n.fm.type === "Page") fp.pages.add(n.fm.id);
    if (n.fm.type === "Endpoint") fp.endpoints.add(n.fm.id);
    for (const e of n.fm.edges.calls ?? []) if (byId.get(e)?.fm.type === "Endpoint") fp.endpoints.add(e);
  }
  // pages that show an implementing component
  for (const n of nodes) if (n.fm.type === "Page" && (n.fm.edges.renders ?? []).some((c) => fp.members.has(c))) fp.pages.add(n.fm.id);
  // the parts (actions) of implementing components call APIs too
  for (const n of nodes) if (n.fm.type === "Interaction" && (n.fm.edges.part_of ?? []).some((c) => fp.members.has(c))) for (const e of n.fm.edges.calls ?? []) fp.endpoints.add(e);
  for (const e of fp.endpoints) for (const t of [...(byId.get(e)?.fm.edges.reads ?? []), ...(byId.get(e)?.fm.edges.writes ?? [])]) fp.entities.add(t);
  for (const n of nodes) {
    if (n.fm.type !== "UserFlow" || !isJourney(n)) continue;
    const touches = (n.fm.edges.navigates_to ?? []).some((p) => fp.pages.has(p)) || (n.fm.edges.calls ?? []).some((e) => fp.endpoints.has(e));
    if (touches) fp.journeys.add(n.fm.id);
  }
  return fp;
}

/** A journey people (or tests) took: recordings, e2e tests and their runs, traces; not the autopilot's walks. */
function isJourney(n: KbNode): boolean {
  return n.fm.attrs.mode !== "auto" && n.fm.origin === "discovery.journeys";
}

function summaryOf(n: KbNode): string {
  const s = n.body.match(/<!-- kbx:auto:summary -->\n([\s\S]*?)<!-- \/kbx:auto:summary -->/)?.[1]?.trim() ?? "";
  return /^_Not summarised/.test(s) ? "" : s.replace(/\s+/g, " ").slice(0, 200);
}

/** Do two features belong together in the code? Shared data, API, screen or module, or near in the graph. */
export function codeTie(a: Footprint, b: Footprint, adjacency: Map<string, Set<string>>): string | undefined {
  const shared = (x: Set<string>, y: Set<string>) => [...x].filter((v) => y.has(v));
  const ent = shared(a.entities, b.entities);
  if (ent.length) return `data ${ent.slice(0, 2).join(", ")}`;
  const api = shared(a.endpoints, b.endpoints);
  if (api.length) return `API ${api.slice(0, 2).join(", ")}`;
  const pg = shared(a.pages, b.pages);
  if (pg.length) return `screen ${pg.slice(0, 2).join(", ")}`;
  if (a.module && a.module === b.module) return `module ${a.module}`;
  for (const x of a.members) for (const y of b.members) if (near(x, y, adjacency, 2)) return `linked parts ${x} – ${y}`;
  return undefined;
}

export function journeyTie(a: Footprint, b: Footprint): number {
  return [...a.journeys].filter((j) => b.journeys.has(j)).length;
}

/** Hard-to-say-nothing words: a title made only of these is not grounded. */
const VAGUE = new Set(["management", "manage", "general", "core", "system", "features", "feature", "user", "users", "data", "handling", "services", "service", "operations", "misc", "other", "application"]);

export function judgeCapability(
  c: CapabilityCandidate,
  prints: Map<string, Footprint>,
  adjacency: Map<string, Set<string>>,
  byId: Map<string, KbNode>,
): { features: string[]; dropped: string[]; code: number; runtime?: number } | { why: string } {
  const feats = [...new Set(c.features)].filter((f) => prints.has(f));
  if (!feats.length) return { why: c.features.length ? `names no known feature (${c.features.slice(0, 3).join(", ")})` : "names no features" };
  // each feature must be tied to another one, in the code or in a recorded journey
  const tied = feats.length === 1 ? feats : feats.filter((f) => feats.some((g) => g !== f && (codeTie(prints.get(f)!, prints.get(g)!, adjacency) || journeyTie(prints.get(f)!, prints.get(g)!))));
  if (!tied.length) return { why: `its features share no data, API, screen or module, and no recorded journey uses them together (${feats.slice(0, 3).join(", ")})` };
  const dropped = feats.filter((f) => !tied.includes(f));
  // the title must say something its features say
  const text = tied.map((f) => `${prints.get(f)!.title} ${prints.get(f)!.summary} ${byId.get(prints.get(f)!.module ?? "")?.fm.title ?? ""}`).join(" ").toLowerCase();
  const words = c.title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 4 && !VAGUE.has(w));
  if (words.length && !words.some((w) => text.includes(w.slice(0, Math.max(4, w.length - 3))))) return { why: `the title's words do not appear in its features (${c.title})` };
  // how strongly the evidence ties the group together
  let pairs = 0;
  let codePairs = 0;
  let runPairs = 0;
  for (let i = 0; i < tied.length; i++)
    for (let j = i + 1; j < tied.length; j++) {
      pairs++;
      if (codeTie(prints.get(tied[i]!)!, prints.get(tied[j]!)!, adjacency)) codePairs++;
      if (journeyTie(prints.get(tied[i]!)!, prints.get(tied[j]!)!)) runPairs++;
    }
  const anyJourneys = tied.some((f) => prints.get(f)!.journeys.size);
  return { features: tied.sort(), dropped, code: pairs ? codePairs / pairs : 1, ...(anyJourneys ? { runtime: pairs ? runPairs / pairs : 1 } : {}) };
}

const TITLE_NOISE = new Set(["a", "an", "the", "for", "to", "of", "on", "in", "and", "or", "with", "by", "user", "users", "new", "your", "my"]);
const titleWords = (t: string) =>
  new Set(
    t
      .toLowerCase()
      .replace(/'s\b/g, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w && !TITLE_NOISE.has(w))
      .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)),
  );

/** Feature pairs whose titles say nearly the same thing ("Sign a document" / "Sign documents"): candidates, not verdicts. */
export function similarTitles(features: { fm: { id: string; title: string } }[]): string[][] {
  const words = features.map((f) => [f.fm.id, titleWords(f.fm.title)] as const);
  const out: string[][] = [];
  for (let i = 0; i < words.length; i++)
    for (let j = i + 1; j < words.length; j++) {
      const [a, A] = words[i]!;
      const [b, B] = words[j]!;
      const inter = [...A].filter((w) => B.has(w)).length;
      const union = new Set([...A, ...B]).size;
      if (union && inter / union >= 0.6) out.push([a, b]);
    }
  return out;
}

/** Pairs the model says are the same feature twice, kept only when their code overlaps. */
export function judgeDuplicates(pairs: string[][], prints: Map<string, Footprint>): [string, string][] {
  const out = new Map<string, [string, string]>();
  for (const p of pairs) {
    const [a, b] = [p[0], p[1]];
    if (!a || !b || a === b || !prints.has(a) || !prints.has(b)) continue;
    const x = prints.get(a)!;
    const y = prints.get(b)!;
    const A = new Set([...x.members, ...x.endpoints]);
    const B = new Set([...y.members, ...y.endpoints]);
    const inter = [...A].filter((v) => B.has(v)).length;
    const union = new Set([...A, ...B]).size;
    if (!union || inter / union < 0.34) continue;
    const key = [a, b].sort().join("|");
    out.set(key, [a, b].sort() as [string, string]);
  }
  return [...out.values()].sort((m, n) => m[0].localeCompare(n[0]));
}

function overlap(a: Footprint, b: Footprint): string {
  const A = new Set([...a.members, ...a.endpoints]);
  return [...new Set([...b.members, ...b.endpoints])].filter((v) => A.has(v)).slice(0, 3).join(", ");
}

/** One line per feature for the model: what it touches, and what it is used together with. */
function describe(fp: Footprint, prints: Map<string, Footprint>, byId: Map<string, KbNode>): string {
  const t = (ids: Set<string>) => [...ids].map((i) => byId.get(i)?.fm.title ?? i).slice(0, 4).join(", ");
  const together = [...prints.values()].filter((o) => o.id !== fp.id && journeyTie(fp, o)).map((o) => o.id);
  const parts = [`[${fp.id}] "${fp.title}"`];
  if (fp.summary) parts.push(fp.summary);
  if (fp.module) parts.push(`module: ${byId.get(fp.module)?.fm.title ?? fp.module}`);
  if (fp.pages.size) parts.push(`screens: ${t(fp.pages)}`);
  if (fp.entities.size) parts.push(`data: ${t(fp.entities)}`);
  if (together.length) parts.push(`used together with ${together.slice(0, 5).join(", ")} in recorded journeys`);
  return `- ${parts.join(" · ")}`;
}

function evidenceBlock(id: string, a: { features: string[]; code: number; runtime?: number; critic?: string }, prints: Map<string, Footprint>, byId: Map<string, KbNode>): string {
  const from = path.posix.dirname(`business/capabilities/${id}.md`);
  const link = (i: string) => `[${(byId.get(i)?.fm.title ?? i).replace(/([[\]])/g, "\\$1")}](${path.posix.relative(from, byId.get(i)?.path ?? i)})`;
  const lines = [
    "Inferred by a model from the features found in the code, and checked against two sets of evidence. Approve it if it is a real business capability, rename it to the business's words, or reject it.",
    "",
    `- **Code**: ${Math.round(a.code * 100)}% of its feature pairs share data, APIs, screens or a module.`,
    `- **Recorded journeys**: ${a.runtime === undefined ? "none recorded for these features yet (kbx record)" : `${Math.round(a.runtime * 100)}% of its feature pairs appear together in a journey.`}`,
  ];
  if (a.critic !== undefined) lines.push(`- **Critic model**: accepted${a.critic ? ` (${a.critic})` : ""}.`);
  lines.push("", "| Feature | Data | Journeys |", "|---|---|---|");
  for (const f of a.features) {
    const fp = prints.get(f)!;
    lines.push(`| ${link(f)} | ${[...fp.entities].map((e) => byId.get(e)?.fm.title ?? e).slice(0, 3).join(", ")} | ${[...fp.journeys].map(link).slice(0, 3).join(", ")} |`);
  }
  return lines.join("\n");
}

function splitBlock(flows: number, above: number): { heading: string; content: string } {
  return {
    heading: "Could be split",
    content: `Its features take part in ${flows} recorded or tested workflows, more than ${above}: one page for it is long to read. Consider splitting it into 2 to 4 capabilities with one business purpose each: reject it in the review queue and run \`kbx group\` again, or move features to other capabilities by hand.`,
  };
}

export interface AreaCandidate {
  title: string;
  description: string;
  capabilities: string[];
  existing?: string;
}

/** The model's areas, checked: known capability ids, each in one area, 2 or more per area, titles not a capability's, at least 2 areas. */
export function judgeAreas(
  answer: AreaCandidate[],
  caps: Map<string, { title: string }>,
  known: Map<string, KbNode>,
  all: Map<string, KbNode>,
): { areas: { id: string; title: string; description: string; capabilities: string[]; target?: KbNode }[]; why?: string } {
  const taken = new Set<string>();
  const capTitles = new Set([...caps.values()].map((c) => slugify(c.title)));
  // a model may name capabilities by title instead of id
  const byTitle = new Map([...caps].map(([id, c]) => [slugify(c.title), id]));
  const idOf = (x: string) => (caps.has(x) ? x : byTitle.get(slugify(x.replace(/^\[|\]$/g, ""))));
  const out: { id: string; title: string; description: string; capabilities: string[]; target?: KbNode }[] = [];
  for (const a of answer) {
    const target = (a.existing && findByTitle(known, a.existing)) || findByTitle(known, a.title);
    const title = target?.fm.title ?? a.title;
    if (!title || (!target && capTitles.has(slugify(title)))) continue;
    const id = target?.fm.id ?? makeId("Area", title);
    if (!target && all.get(id)?.fm.status === "deprecated") continue;
    const mine = [...new Set(a.capabilities.map(idOf).filter((c): c is string => !!c))].filter((c) => !taken.has(c));
    if (mine.length < 2) continue;
    mine.forEach((c) => taken.add(c));
    const same = out.find((x) => x.id === id);
    if (same) same.capabilities.push(...mine);
    else out.push({ id, title, description: a.description, capabilities: mine.sort(), ...(target ? { target } : {}) });
  }
  if (out.length < 2) return { areas: [], why: out.length ? "only one area had 2 or more known capabilities" : "no area had 2 or more known capabilities" };
  return { areas: out.sort((x, y) => x.id.localeCompare(y.id)) };
}

async function askAreas(llm: LlmProvider, prompt: string, dir: string): Promise<AreaCandidate[]> {
  const key = createHash("sha1").update(`${CAPABILITIES_PROMPT_VERSION}\n${cacheId(llm)}\n${AREAS}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `area-${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as AreaCandidate[];
  const raw = await llm.complete({ system: AREAS, prompt, maxTokens: 2000 });
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out = jsonList(raw, "areas")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({ title: str(x.title), description: str(x.description), capabilities: Array.isArray(x.capabilities) ? x.capabilities.map(str).filter(Boolean) : [], ...(str(x.existing) ? { existing: str(x.existing) } : {}) }))
    .filter((x) => x.title);
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(out, null, 2));
  return out;
}

// ---------------------------------------------------------------------------- models

async function ask(llm: LlmProvider, system: string, prompt: string, dir: string): Promise<{ capabilities: CapabilityCandidate[]; duplicates: string[][] }> {
  const key = createHash("sha1").update(`${CAPABILITIES_PROMPT_VERSION}\n${cacheId(llm)}\n${system}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `cap-${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as { capabilities: CapabilityCandidate[]; duplicates: string[][] };
  const raw = await llm.complete({ system, prompt, maxTokens: 3000 });
  const out = parseCapabilities(raw);
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(out, null, 2));
  return out;
}

export function parseCapabilities(raw: string): { capabilities: CapabilityCandidate[]; duplicates: string[][] } {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  const capabilities = jsonList(raw, "capabilities")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({ title: str(x.title), description: str(x.description), features: strs(x.features), existing: str(x.existing) || undefined }))
    .filter((x) => x.title);
  const duplicates = jsonList(raw, "duplicates")
    .map(strs)
    .filter((p) => p.length === 2);
  return { capabilities, duplicates };
}

async function askCritic(
  llm: LlmProvider,
  c: CapabilityCandidate,
  v: { features: string[]; code: number; runtime?: number },
  prints: Map<string, Footprint>,
  dir: string,
  byId: Map<string, KbNode>,
): Promise<{ verdict: string; why: string }> {
  const lines = v.features.map((f) => {
    const fp = prints.get(f)!;
    return `- "${fp.title}"${fp.summary ? `: ${fp.summary}` : ""} (data: ${[...fp.entities].map((e) => byId.get(e)?.fm.title ?? e).join(", ") || "none"}; ${fp.journeys.size ? "in recorded journeys" : "in no recorded journey yet"})`;
  });
  const prompt = [
    `Proposed capability: "${c.title}"${c.description ? ` — ${c.description}` : ""}`,
    `Features:\n${lines.join("\n")}`,
    `Code evidence: ${Math.round(v.code * 100)}% of feature pairs share data, APIs, screens or a module.`,
    // in bands, not percentages: one more recorded journey must not re-ask the critic (and move the verdict)
    `Runtime evidence: ${v.runtime === undefined ? "no recorded journeys for these features" : v.runtime === 0 ? "recorded journeys never use these features together" : v.runtime < 0.5 ? "recorded journeys use some of these features together" : "recorded journeys use most of these features together"}.`,
  ].join("\n\n");
  return groundedVerdict(prompt, (p) => askCriticOnce(llm, p, dir));
}

async function askCriticOnce(llm: LlmProvider, prompt: string, dir: string): Promise<{ verdict: string; why: string }> {
  const key = createHash("sha1").update(`${CAPABILITIES_PROMPT_VERSION}\n${cacheId(llm)}\ncritic\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `capc-${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as { verdict: string; why: string };
  const raw = await llm.complete({ system: CRITIC, prompt, maxTokens: 300 });
  const m = raw.replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
  let out = { verdict: "accept", why: "" };
  try {
    const j = JSON.parse(m?.[0] ?? "{}") as { verdict?: string; why?: string };
    out = { verdict: /reject/i.test(String(j.verdict)) ? "reject" : "accept", why: String(j.why ?? "").slice(0, 200) };
  } catch {
    out = { verdict: /"?verdict"?\s*:\s*"?reject/i.test(raw) ? "reject" : "accept", why: "" };
  }
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(out));
  return out;
}
