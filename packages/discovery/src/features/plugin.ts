import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeId, nodePath, slugify, stableHash, type EdgeType, type KbNode, type NodeDraft } from "@kbx/spec";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import { definePlugin } from "../plugin.js";
import { findByTitle } from "../titles.js";
import { jsonList } from "../intake/extract.js";
import { askMergeCritic, askMerges, pairsWithin, suggestMerges, type MergeCandidate, describeShape, endpointPatterns, judgeMerge, KIND_LABEL, NOT_A_FEATURE, shapeOf, SourceCache, type Shape } from "./refine.js";

export const FEATURES_PLUGIN_ID = "discovery.features";

/** Bump when the prompt changes: invalidates the cache. */
export const FEATURES_PROMPT_VERSION = "features-1";

/** Nodes that can implement a feature (spec §3: Endpoint/Component/Page → Feature). */
const MEMBER_TYPES = new Set(["Page", "Component", "Form", "Endpoint"]);
/** Shown to the model as context, never members. */
const CONTEXT_TYPES = new Set(["Entity", "Event", "Integration"]);
/** Parts that should end up in some feature (components are often shared and may stay out). */
const COVERAGE_TYPES = new Set(["Page", "Form", "Endpoint"]);

export interface FeaturesOptions {
  /** Max lines of code per page/component/form shown to the model. Default 40. */
  codeLines?: number;
  /** Max characters of facts per model call; bigger modules are split. Default 12000. */
  maxFacts?: number;
  /** Ask once more about the pages and endpoints no feature claimed. Default true. */
  coverage?: boolean;
  /** Label each feature's kind from its code, fold navigation/display into pages, and merge pieces of one goal. Default true. */
  refine?: boolean;
  /** Ask the critique model to judge each merge (default true when a critique route is set). */
  critic?: boolean;
}

export interface FeatureCandidate {
  title: string;
  description: string;
  members: string[];
  evidence: string[];
  /** Title of an existing feature this group implements, instead of a new one. */
  existing?: string;
}

const SYSTEM = `You look at the parts of an existing application (pages, components, forms, API endpoints) and name the user-facing features they implement.
A feature is something a user (or another system) can do with the product, e.g. "Export orders to CSV", "Cancel an order", "Change a user's role".

Rules:
- Use ONLY the facts given. Never invent screens, fields, rules or behaviour.
- members: ids (in square brackets in the facts) of the pages, components, forms and endpoints that implement the feature. Only ids from the facts.
- evidence: 1 to 3 short strings copied EXACTLY from the facts of those members (a route, a field name, a label, a function name) that show the feature exists.
- existing: if the group implements one of the "Existing features" listed, its exact title; otherwise "".
- Title: short, starts with a verb, plain language, no ids or URLs. description: 1-2 plain sentences a business reader understands.
- Skip pure infrastructure (health checks, metrics, static assets).
- Prefer a few meaningful features over one per endpoint. If nothing user-facing is visible, return no features.

Answer with JSON only:
{"features":[{"title":"…","description":"…","members":["PAGE-…","API-…"],"evidence":["…"],"existing":""}]}`;

/**
 * Brownfield feature proposals: a code-only KB has pages, components and endpoints but no Features.
 * Generator: a (local) model groups each module's parts into user-facing features.
 * Discriminator: deterministic checks against the KB; unknown ids are dropped, every feature must cite
 * evidence that appears verbatim in its members' facts, members must be connected in the graph, and
 * the title must use words found in those facts. Accepted features are `proposed` (the review queue);
 * the rest are listed on the module page with the reason.
 */
export const featuresPlugin = definePlugin({
  id: FEATURES_PLUGIN_ID,
  mode: "brownfield",
  description: "Code-only KB -> proposed features with implements links (LLM + evidence, graph and wording checks)",
  async discover(ctx) {
    const o = ctx.options as FeaturesOptions;
    const llm = ctx.llm?.for("generate");
    if (!llm) throw new Error(`${FEATURES_PLUGIN_ID} needs a model: set llm.routes.generate in kbx.config.json (a local model is fine)`);
    const { nodes } = await ctx.kb.loadAll();
    const live = nodes.filter((n) => n.fm.status !== "stale" && n.fm.status !== "deprecated");
    const byId = new Map(live.map((n) => [n.fm.id, n]));
    const all = new Map(nodes.map((n) => [n.fm.id, n]));
    const features = nodes.filter((n) => n.fm.type === "Feature");
    // features from people or other producers (intake): the model may map code onto them. This plugin's own
    // proposals are left out, so the prompt (and the cached answer) stays the same from run to run.
    const others = features.filter((f) => f.fm.status !== "deprecated" && f.fm.origin !== FEATURES_PLUGIN_ID);
    const existingByTitle = new Map(others.map((f) => [slugify(f.fm.title), f]));
    const warnings: string[] = [];
    const failures: string[] = [];

    const facts = new Map<string, string>();
    for (const n of live) if (MEMBER_TYPES.has(n.fm.type) || CONTEXT_TYPES.has(n.fm.type)) facts.set(n.fm.id, await factsOf(n, byId, ctx.repo, o.codeLines ?? 40));

    // module -> its members (pages, endpoints…) and context (entities…). Components and forms often have no
    // module of their own: they join the module of the nearest page or endpoint they are connected to.
    const adjacency = undirected(live);
    const moduleOf = (n: KbNode) => (n.fm.edges.part_of ?? []).find((x) => byId.get(x)?.fm.type === "Module");
    const groups = new Map<string, KbNode[]>();
    for (const n of live) {
      if (!facts.has(n.fm.id)) continue;
      const mod = moduleOf(n) ?? nearestModule(n.fm.id, adjacency, byId, moduleOf) ?? "";
      groups.set(mod, [...(groups.get(mod) ?? []), n]);
    }

    const accepted = new Map<string, { c: FeatureCandidate; members: string[]; support: number; module: string }>();
    const links = new Map<string, Set<string>>(); // member -> feature ids
    const link = (member: string, feature: string) => links.set(member, new Set([...(links.get(member) ?? []), feature]));
    const rejectedByModule = new Map<string, { title: string; why: string }[]>();
    const acceptedByModule = new Map<string, string[]>();
    const acceptedByTitle = new Map<string, string>(); // this run's proposals: title slug -> id
    const claimed = new Set<string>(); // members some accepted candidate named
    let calls = 0;
    let candidates = 0;

    // Each module's calls run on their own (its second round depends only on its own first round), so
    // modules are split across `concurrency` model instances. Answers are applied afterwards in module
    // order: the features found do not depend on how many ran at once.
    const jobs = [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .filter(([, members]) => members.some((m) => MEMBER_TYPES.has(m.fm.type)))
      .map(([mod, members]) => ({ mod, batches: batches(members, facts, o.maxFacts ?? 12000) }));
    const totalBatches = jobs.reduce((n, j) => n + j.batches.length, 0);
    const jobsAtOnce = concurrencyOf(llm);
    let started = 0;
    let running = 0;
    const answers = await mapPool(jobs, jobsAtOnce, async ({ mod, batches: modBatches }) => {
      const modTitle = byId.get(mod)?.fm.title ?? "(no module)";
      const rounds: { out: FeatureCandidate[]; ids: Set<string> }[] = [];
      const found: string[] = []; // titles this module's answers would add, for its second rounds
      const preview = (c: FeatureCandidate, ids: Set<string>) => {
        const target = (c.existing && findByTitle(existingByTitle, c.existing)) || findByTitle(existingByTitle, c.title);
        const id = target?.fm.id ?? makeId("Feature", c.title);
        if (!target && all.get(id)?.fm.status === "deprecated") return undefined;
        const verdict = judge(c, ids, byId, facts, adjacency);
        if ("why" in verdict) return undefined;
        found.push(all.get(id)?.fm.title ?? c.title);
        return verdict.members;
      };
      for (const batch of modBatches) {
        started++;
        running++;
        ctx.progress?.(`features ${started}/${totalBatches}${jobsAtOnce > 1 ? ` (${running} running)` : ""} ${modTitle}`);
        try {
          const prompt = [
            `Module: ${modTitle}`,
            others.length ? `Existing features:\n${others.map((f) => `- ${f.fm.title}`).join("\n")}` : "Existing features: none",
            `Facts:\n\n${batch.map((n) => facts.get(n.fm.id)).join("\n\n")}`,
          ].join("\n\n");
          calls++;
          const out = await cached(llm, prompt, path.join(ctx.workDir, "proposals")).catch((e: Error) => (failures.push(`${modTitle}: ${e.message}`), [] as FeatureCandidate[]));
          const inBatch = new Set(batch.map((n) => n.fm.id));
          rounds.push({ out, ids: inBatch });
          const claimedHere = new Set<string>();
          for (const c of out) for (const m of preview(c, inBatch) ?? []) claimedHere.add(m);

          // coverage round: small models name a few features and leave most parts out. The parts no feature
          // claims go back once, with the features found so far, to be attached or to form new features.
          const open = batch.filter((n) => COVERAGE_TYPES.has(n.fm.type) && !claimedHere.has(n.fm.id));
          if (open.length && o.coverage !== false) {
            const known = [...new Set([...others.map((f) => f.fm.title), ...found])];
            const again = [
              `Module: ${modTitle}`,
              known.length ? `Existing features:\n${known.map((t) => `- ${t}`).join("\n")}` : "Existing features: none",
              `These parts are not in any feature yet. For each one, either add it to the existing feature it belongs to (set "existing" to that feature's exact title) or propose a new feature. Skip only infrastructure.`,
              `Facts:\n\n${open.map((n) => facts.get(n.fm.id)).join("\n\n")}`,
            ].join("\n\n");
            calls++;
            const more = await cached(llm, again, path.join(ctx.workDir, "proposals")).catch((e: Error) => (warnings.push(`${modTitle}: second round skipped (${e.message})`), [] as FeatureCandidate[])); // optional: the first round stands
            const openIds = new Set(open.map((n) => n.fm.id));
            rounds.push({ out: more, ids: openIds });
            for (const c of more) preview(c, openIds);
          }
        } finally {
          running--;
        }
      }
      return { mod, rounds };
    });
    for (const { mod, rounds } of answers) for (const r of rounds) for (const c of r.out) consider(c, r.ids, mod);

    function consider(c: FeatureCandidate, inBatch: Set<string>, mod: string) {
      candidates++;
      const rej = (why: string) => rejectedByModule.set(mod, [...(rejectedByModule.get(mod) ?? []), { title: c.title || "(untitled)", why }]);
      // models shorten or reword titles: "Place an order" for the existing "Place an order online"
      const target = (c.existing && findByTitle(existingByTitle, c.existing)) || findByTitle(existingByTitle, c.title);
      // or name a feature this run already proposed (coverage round)
      const own = target ? undefined : (c.existing && findByTitle(acceptedByTitle, c.existing)) || findByTitle(acceptedByTitle, c.title);
      const id = own ?? makeId("Feature", c.title);
      if (!target && !own && all.get(id)?.fm.status === "deprecated") return rej("rejected before (deprecated in the KB)");
      const verdict = judge(c, inBatch, byId, facts, adjacency);
      if ("why" in verdict) return rej(verdict.why);
      for (const m of verdict.members) claimed.add(m);
      if (target) {
        // the code implements a feature the KB already has (from intake or a human)
        for (const m of verdict.members) link(m, target.fm.id);
        acceptedByModule.set(mod, [...(acceptedByModule.get(mod) ?? []), target.fm.id]);
        return;
      }
      const prev = accepted.get(id);
      if (prev) {
        prev.members = [...new Set([...prev.members, ...verdict.members])].sort();
        return;
      }
      accepted.set(id, { c, members: verdict.members, support: verdict.support, module: mod });
      acceptedByTitle.set(slugify(c.title), id);
      acceptedByModule.set(mod, [...(acceptedByModule.get(mod) ?? []), id]);
    }

    if (failures.length)
      throw new Error(
        `${failures.length} model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):\n  ${failures.join("\n  ")}`,
      );

    // features approved earlier keep their links even if this run's model output differs
    for (const f of features) {
      if (f.fm.origin !== FEATURES_PLUGIN_ID || accepted.has(f.fm.id) || (f.fm.status !== "approved" && f.fm.status !== "verified")) continue;
      for (const n of live) if (MEMBER_TYPES.has(n.fm.type) && n.fm.edges.implements?.includes(f.fm.id)) link(n.fm.id, f.fm.id);
      accepted.set(f.fm.id, { c: { title: f.fm.title, description: "", members: [], evidence: [] }, members: [], support: 1, module: "" });
    }

    // refine: kinds from the code, merges proposed by a model and judged by the code and the recorded sessions
    const shapes = new Map<string, Shape>();
    const mergedInfo = new Map<string, { block: string; confidence: number }>();
    const notFeatures: { id: string; title: string; module: string; why: string }[] = [];
    const reviewed = (id: string) => ["approved", "verified"].includes(all.get(id)?.fm.status ?? "");
    if (o.refine !== false) {
      const src = new SourceCache(ctx.repo);
      const patterns = endpointPatterns(live);
      const shape = (id: string, title: string, description: string, module: string, members: string[]) => shapeOf({ id, title, description, module: module || undefined, members }, live, byId, src, patterns);
      for (const [id, a] of [...accepted].sort(([x], [y]) => x.localeCompare(y))) if (!reviewed(id)) shapes.set(id, await shape(id, a.c.title, a.c.description, a.module, a.members));
      if (shapes.size >= 2) {
        const critic = o.critic === false ? undefined : ctx.llm?.for("critique");
        const dir = path.join(ctx.workDir, "proposals");
        calls++;
        ctx.progress?.("features: looking for pieces of one goal");
        const suggested = suggestMerges(shapes, adjacency, near, byId);
        const answered = await askMerges(llm, [...shapes.values()].map((s) => describeShape(s, byId)), dir, suggested).catch((e: Error) => (warnings.push(`merges skipped (${e.message})`), [] as MergeCandidate[]));
        // the model's merges first; a code suggestion it left out is judged too, named after its feature with the
        // most parts (the model's wording for that feature when it gave one)
        const merges = answered.filter((m) => new Set(m.features).size >= 2);
        for (const g of suggested) {
          if (merges.some((m) => g.every((f) => m.features.includes(f)))) continue;
          const biggest = [...g].sort((x, y) => shapes.get(y)!.members.size - shapes.get(x)!.members.size || x.localeCompare(y))[0]!;
          const single = answered.find((m) => m.features.length === 1 && m.features[0] === biggest);
          merges.push({ title: single?.title ?? shapes.get(biggest)!.title, description: single?.description ?? accepted.get(biggest)?.c.description ?? "", features: g });
        }
        const used = new Set<string>();
        for (let m of merges) {
          // small models list every feature as its own "merge": nothing to judge
          if (new Set(m.features).size < 2) continue;
          let id = makeId("Feature", m.title);
          const mod = (why: string) => {
            const first = m.features.map((f) => shapes.get(f)).find(Boolean);
            rejectedByModule.set(first?.module ?? "", [...(rejectedByModule.get(first?.module ?? "") ?? []), { title: `merge "${m.title}"`, why }]);
          };
          if (all.get(id)?.fm.status === "deprecated") {
            mod("rejected before (deprecated in the KB)");
            continue;
          }
          const free = { ...m, features: m.features.filter((f) => !used.has(f) && shapes.has(f)) };
          // a big merge turned down can still hold a clear pair: it gets its own chance (judged and criticised too)
          const retryPairs = () => {
            if (free.features.length < 3) return;
            for (const pair of pairsWithin(free.features, shapes, adjacency, near, byId)) {
              if (merges.some((x) => x.features.length === 2 && pair.every((f) => x.features.includes(f)))) continue;
              const [lead] = [...pair].sort((x, y) => shapes.get(y)!.members.size - shapes.get(x)!.members.size || x.localeCompare(y));
              merges.push({ title: shapes.get(lead!)!.title, description: accepted.get(lead!)?.c.description ?? "", features: pair });
            }
          };
          let v = judgeMerge(free, shapes, adjacency, near, byId);
          if ("why" in v) {
            // a person approved this merge earlier: kept, but the new evidence is reported
            if (!reviewed(id) || free.features.length < 2) {
              mod(v.why);
              retryPairs();
              continue;
            }
            warnings.push(`approved feature "${all.get(id)!.fm.title}": the evidence now argues against it (${v.why}); review it`);
            v = { features: free.features.sort(), dropped: [], ties: [], sessions: { any: 0, together: 0 } };
          }
          if ("title" in v && v.title && !reviewed(id)) {
            warnings.push(`merge title "${m.title}" does not fit its pieces; named "${v.title}"`);
            m = { ...m, title: v.title };
            id = makeId("Feature", m.title);
          }
          let criticWhy: string | undefined;
          if (critic && !reviewed(id)) {
            calls++;
            ctx.progress?.(`features: critic on merge "${m.title}"`);
            const c = await askMergeCritic(critic, m, v, shapes, byId, dir).catch((e: Error) => (warnings.push(`critic skipped for merge "${m.title}" (${e.message})`), undefined));
            if (c?.verdict === "reject") {
              mod(`critic: ${c.why || "rejected"}`);
              retryPairs();
              continue;
            }
            criticWhy = c?.why;
          }
          const parts = v.features.map((f) => ({ f, a: accepted.get(f)!, s: shapes.get(f)! }));
          for (const { f } of parts) {
            used.add(f);
            accepted.delete(f);
            shapes.delete(f);
          }
          const members = [...new Set(parts.flatMap((p) => p.a.members))].sort();
          // the module of the part that does the work
          const lead = [...parts].sort((x, y) => Number(NOT_A_FEATURE.has(x.s.kind)) - Number(NOT_A_FEATURE.has(y.s.kind)) || y.s.endpoints.size - x.s.endpoints.size)[0]!;
          const pairs = (v.features.length * (v.features.length - 1)) / 2;
          const confidence = Math.round((0.3 + 0.3 * Math.min(1, v.ties.length / pairs) + 0.2 * (v.sessions.any ? v.sessions.together / v.sessions.any : 0) + (criticWhy !== undefined ? 0.1 : 0)) * 100) / 100;
          const block = [
            `One goal found in pieces: ${parts.map((p) => `"${p.a.c.title}"`).join(", ")}.`,
            "",
            `- **Code**: ${[...new Set(v.ties.flatMap((t) => t.split("; ")))].join("; ") || "approved by a person"}`,
            `- **Recorded sessions**: ${v.sessions.any ? `${v.sessions.together} of ${v.sessions.any} session(s) that used one part used another` : "none use these parts yet (record one with kbx record)"}`,
            ...(criticWhy !== undefined ? [`- **Critic model**: accepted${criticWhy ? ` (${criticWhy})` : ""}`] : []),
          ].join("\n");
          if (all.get(id) && (reviewed(id) || all.get(id)!.fm.origin !== FEATURES_PLUGIN_ID)) {
            // onto a feature a person reviewed or wrote: only linked
            for (const x of members) link(x, id);
            acceptedByModule.set(lead.a.module, [...(acceptedByModule.get(lead.a.module) ?? []), id]);
            if (!accepted.has(id) && reviewed(id)) accepted.set(id, { c: { title: all.get(id)!.fm.title, description: "", members: [], evidence: [] }, members: [], support: 1, module: "" });
            continue;
          }
          accepted.set(id, { c: { title: m.title, description: m.description, members, evidence: [...new Set(parts.flatMap((p) => p.a.c.evidence))] }, members, support: Math.max(...parts.map((p) => p.a.support)), module: lead.a.module });
          acceptedByModule.set(lead.a.module, [...(acceptedByModule.get(lead.a.module) ?? []), id]);
          shapes.set(id, await shape(id, m.title, m.description, lead.a.module, members));
          mergedInfo.set(id, { block, confidence });
        }
      }
      // navigation, display and technical parts are not features: they stay part of their page or service
      for (const [id, s] of [...shapes]) {
        if (!NOT_A_FEATURE.has(s.kind)) continue;
        notFeatures.push({ id, title: s.title, module: accepted.get(id)!.module, why: `${KIND_LABEL[s.kind]}: ${s.because}` });
        accepted.delete(id);
        shapes.delete(id);
      }
      for (const [mod, ids] of acceptedByModule) acceptedByModule.set(mod, ids.filter((x) => accepted.has(x) || (!!all.get(x) && (all.get(x)!.fm.origin !== FEATURES_PLUGIN_ID || reviewed(x)))));
    }

    // A feature lives in the module most of its parts declare. The batch's module (a part without one joins the
    // nearest module, and merges keep the lead's) only breaks ties: a settings screen that also opens the Stripe
    // portal must not take "Update user profile" to Stripe.
    for (const [id, a] of accepted) {
      if (!a.module || !a.members.length) continue;
      const home = homeModule(a.members.map((m) => byId.get(m)).filter((n): n is KbNode => !!n).map(moduleOf).filter((m): m is string => !!m), a.module);
      if (home === a.module) continue;
      acceptedByModule.set(a.module, (acceptedByModule.get(a.module) ?? []).filter((x) => x !== id));
      acceptedByModule.set(home, [...(acceptedByModule.get(home) ?? []), id]);
      a.module = home;
    }

    const drafts: NodeDraft[] = [];
    for (const [id, a] of [...accepted].sort(([x], [y]) => x.localeCompare(y))) {
      const keep = all.get(id);
      if (keep && (keep.fm.status === "approved" || keep.fm.status === "verified")) {
        // reviewed: no longer rewritten, only kept claimed (so it is never marked stale)
        drafts.push({ id, type: "Feature", title: keep.fm.title, fingerprint: "features.reviewed" });
        continue;
      }
      for (const m of a.members) link(m, id);
      const mod = byId.get(a.module);
      const s = shapes.get(id);
      const merged = mergedInfo.get(id);
      const kindLine = s ? `\n\nKind: **${s.kind}**, ${KIND_LABEL[s.kind]} (${s.because}).${s.navTitle ? " Its title only says it opens or shows something: rename it to what it does, or merge it into the feature it serves." : ""}` : "";
      drafts.push({
        id,
        type: "Feature",
        title: a.c.title,
        status: "proposed",
        confidence: merged?.confidence ?? Math.round((0.3 + 0.3 * a.support) * 100) / 100,
        tags: ["inferred"],
        ...(s ? { attrs: { kind: s.kind } } : {}),
        edges: mod ? { part_of: [mod.fm.id] } : {},
        blocks: {
          summary: { heading: "Summary", content: a.c.description || "_The model gave no description._" },
          inferred: { heading: "Why kbx proposes this", content: inferredBlock(id, a.members, a.c.evidence, byId) + kindLine },
          ...(merged ? { merged: { heading: "Merged from", content: merged.block } } : {}),
        },
        fingerprint: stableHash({ t: a.c.title, d: a.c.description, m: a.members, k: s?.kind, g: merged?.block }),
      });
    }

    // implements edges, contributed to the members' pages (owned by other producers)
    for (const [m, fs] of [...links].sort(([a], [b]) => a.localeCompare(b))) {
      const n = byId.get(m)!;
      // constant fingerprint: a new link must not turn a verified page into "changed"
      drafts.push({ id: m, type: n.fm.type, title: n.fm.title, edges: { implements: [...fs].sort() }, fingerprint: "features.link" });
    }

    // what was proposed or rejected, on each module page
    const notByModule = new Map<string, typeof notFeatures>();
    for (const x of notFeatures) notByModule.set(x.module, [...(notByModule.get(x.module) ?? []), x]);
    for (const mod of [...new Set([...acceptedByModule.keys(), ...rejectedByModule.keys(), ...notByModule.keys()])].sort()) {
      const n = byId.get(mod);
      if (!n) continue;
      const ok = [...new Set(acceptedByModule.get(mod) ?? [])].sort();
      const rej = rejectedByModule.get(mod) ?? [];
      const from = path.posix.dirname(n.path);
      const lines = ok.length
        ? [`Features found in this module's code:`, "", ...ok.map((id) => `- [${(all.get(id)?.fm.title ?? accepted.get(id)?.c.title ?? id).replace(/([[\]])/g, "\\$1")}](${path.posix.relative(from, all.get(id)?.path ?? nodePath("Feature", id))})`)]
        : ["_No user-facing features found in this module's code._"];
      const nots = notByModule.get(mod) ?? [];
      if (nots.length) lines.push("", "**Not features** (part of their page or of the service):", "", ...nots.map((r) => `- ${r.title}: ${r.why}`));
      if (rej.length) lines.push("", "**Not proposed** (the model suggested it, the checks did not support it):", "", ...rej.map((r) => `- ${r.title}: ${r.why}`));
      drafts.push({ id: mod, type: "Module", title: n.fm.title, blocks: { "feature-proposals": { heading: "Proposed features", content: lines.join("\n") } }, fingerprint: "features.report" });
      if (rej.length) warnings.push(`${mod}: ${rej.length} suggested feature(s) not proposed (listed on the module page)`);
    }

    const newOnes = drafts.filter((d) => d.status === "proposed").length;
    return { drafts, warnings, stats: { calls, candidates, proposed: newOnes, merged: mergedInfo.size, "not-features": notFeatures.length, links: links.size, rejected: [...rejectedByModule.values()].flat().length } };
  },
});

// ---------------------------------------------------------------------------- generator

async function cached(llm: LlmProvider, prompt: string, dir: string): Promise<FeatureCandidate[]> {
  const key = createHash("sha1").update(`${FEATURES_PROMPT_VERSION}\n${cacheId(llm)}\n${prompt}`).digest("hex").slice(0, 20);
  const file = path.join(dir, `${key}.json`);
  const hit = await readFile(file, "utf8").catch(() => undefined);
  if (hit) return JSON.parse(hit) as FeatureCandidate[];
  const parsed = parseFeatures(await llm.complete({ system: SYSTEM, prompt, maxTokens: 4000 }));
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(parsed, null, 2));
  return parsed;
}

/** Lenient: models wrap JSON in prose or fences. Malformed entries are dropped. */
export function parseFeatures(raw: string): FeatureCandidate[] {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  return jsonList(raw, "features")
    .filter((x) => x && typeof x === "object")
    .map((x) => x as Record<string, unknown>)
    .map((x) => ({ title: str(x.title), description: str(x.description), members: strs(x.members), evidence: strs(x.evidence), existing: str(x.existing) || undefined }))
    .filter((x) => x.title);
}

// ---------------------------------------------------------------------------- discriminator

const normText = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’“”"'`´]/g, "")
    .replace(/[^\p{L}\p{N}/:{}.-]+/gu, " ")
    .trim();

/** Words that say nothing about what a feature is. */
const VAGUE = new Set(["view", "views", "manage", "manages", "list", "lists", "show", "shows", "page", "pages", "data", "information", "details", "online", "user", "users", "system", "able", "allow", "allows", "with", "from", "into", "their", "them", "your", "this", "that", "have"]);

/** Words an endpoint's HTTP method stands for: "Create a user" is grounded by POST /users. */
const METHOD_VERBS: Record<string, string[]> = {
  POST: ["create", "creat", "add", "new", "register", "submit", "post", "place", "send", "follow", "favorite", "favourite", "upload", "log", "login", "sign"],
  PUT: ["update", "edit", "change", "modify", "replace", "set", "save"],
  PATCH: ["update", "edit", "change", "modify", "set", "save"],
  DELETE: ["delete", "remove", "cancel", "unfollow", "unfavorite", "unfavourite", "clear"],
  GET: ["get", "fetch", "read", "browse", "see", "find", "search", "load", "open", "download", "export"],
};

export function judge(
  c: FeatureCandidate,
  allowed: Set<string>,
  byId: Map<string, KbNode>,
  facts: Map<string, string>,
  adjacency: Map<string, Set<string>>,
): { members: string[]; support: number } | { why: string } {
  const members = [...new Set(c.members)].filter((m) => allowed.has(m) && MEMBER_TYPES.has(byId.get(m)?.fm.type ?? ""));
  if (!members.length) return { why: c.members.length ? `cites no page, component, form or endpoint of this module (${c.members.slice(0, 3).join(", ")})` : "cites no members" };

  // members must hang together: each one within 3 hops of another member
  const connected = members.length === 1 ? members : members.filter((m) => members.some((x) => x !== m && near(m, x, adjacency, 3)));
  if (!connected.length) return { why: `its parts are not connected in the graph (${members.join(", ")})` };

  const text = normText(connected.map((m) => facts.get(m) ?? "").join("\n"));
  const ev = c.evidence.filter((e) => normText(e).length >= 3);
  const grounded = ev.filter((e) => text.includes(normText(e)));
  if (!grounded.length) return { why: ev.length ? `evidence not found in its parts' code or facts (${ev.slice(0, 2).map((e) => `"${e}"`).join(", ")})` : "no evidence given" };

  const words = normText(c.title)
    .split(" ")
    .filter((w) => w.length >= 4 && !VAGUE.has(w));
  const verbs = new Set(connected.flatMap((m) => METHOD_VERBS[String(byId.get(m)?.fm.attrs.method ?? "").toUpperCase()] ?? []));
  const said = (w: string) => text.includes(w.slice(0, Math.max(4, w.length - 2))) || [...verbs].some((v) => w.startsWith(v));
  if (words.length && !words.some(said)) return { why: `the title's words do not appear in its parts' code or facts` };

  return { members: connected.sort(), support: grounded.length / ev.length };
}

export function undirected(nodes: KbNode[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  const add = (a: string, b: string) => adj.set(a, new Set([...(adj.get(a) ?? []), b]));
  for (const n of nodes)
    for (const [rel, ids] of Object.entries(n.fm.edges) as [EdgeType, string[]][]) {
      if (rel === "part_of" || rel === "implements") continue; // shared module or feature is not a functional link
      for (const id of ids) {
        add(n.fm.id, id);
        add(id, n.fm.id);
      }
    }
  // parts defined in the same code file belong together (a controller's endpoints have no edges between them)
  const byFile = new Map<string, string[]>();
  for (const n of nodes) {
    if (!MEMBER_TYPES.has(n.fm.type)) continue;
    for (const ref of new Set(n.fm.evidence.code.map((r) => r.replace(/#.*$/, "")))) byFile.set(ref, [...(byFile.get(ref) ?? []), n.fm.id]);
  }
  for (const ids of byFile.values()) {
    if (ids.length < 2 || ids.length > 40) continue; // a huge file (generated routes) says little
    for (const a of ids) for (const b of ids) if (a !== b) add(a, b);
  }
  // a page and the page one route segment below it go together (/auth/reset and /auth/reset/:token); the root is everyone's parent, so it is left out
  const byRoute = new Map<string, string>();
  for (const n of nodes) if (n.fm.type === "Page" && typeof n.fm.attrs.route === "string") byRoute.set(n.fm.attrs.route.replace(/\/+$/, ""), n.fm.id);
  for (const [route, id] of byRoute) {
    const parent = route.replace(/\/[^/]+$/, "");
    const p = parent && byRoute.get(parent);
    if (p && p !== id) (add(id, p), add(p, id));
  }
  return adj;
}

/** The module most of a feature's parts declare; `fallback` wins a tie it is in, and stands when none declares one. */
export function homeModule(declared: string[], fallback: string): string {
  const count = new Map<string, number>();
  for (const m of declared) count.set(m, (count.get(m) ?? 0) + 1);
  if (!count.size) return fallback;
  const top = Math.max(...count.values());
  const best = [...count].filter(([, n]) => n === top).map(([m]) => m).sort();
  return best.includes(fallback) ? fallback : best[0]!;
}

function nearestModule(id: string, adj: Map<string, Set<string>>, byId: Map<string, KbNode>, moduleOf: (n: KbNode) => string | undefined): string | undefined {
  let frontier = [id];
  const seen = new Set([id]);
  for (let d = 0; d < 3 && frontier.length; d++) {
    const next: string[] = [];
    for (const x of frontier) for (const y of adj.get(x) ?? []) if (!seen.has(y)) (seen.add(y), next.push(y));
    const mods = [...new Set(next.map((y) => byId.get(y)).filter((n): n is KbNode => !!n).map(moduleOf).filter((m): m is string => !!m))].sort();
    if (mods.length) return mods[0];
    frontier = next;
  }
  return undefined;
}

export function near(a: string, b: string, adj: Map<string, Set<string>>, depth: number): boolean {
  let frontier = new Set([a]);
  const seen = new Set([a]);
  for (let d = 0; d < depth; d++) {
    const next = new Set<string>();
    for (const x of frontier)
      for (const y of adj.get(x) ?? []) {
        if (y === b) return true;
        if (!seen.has(y)) {
          seen.add(y);
          next.add(y);
        }
      }
    frontier = next;
  }
  return false;
}

// ---------------------------------------------------------------------------- facts

/** What the model (and the discriminator) know about a node: title, attributes, links, a little code. */
async function factsOf(n: KbNode, byId: Map<string, KbNode>, repo: string, codeLines: number): Promise<string> {
  const lines = [`[${n.fm.id}] ${n.fm.type} "${n.fm.title}"`];
  for (const [k, v] of Object.entries(n.fm.attrs)) {
    if (v === undefined || v === "" || k === "state") continue;
    lines.push(`  ${k}: ${typeof v === "string" ? v : JSON.stringify(v).slice(0, 400)}`);
  }
  for (const [rel, ids] of Object.entries(n.fm.edges) as [EdgeType, string[]][]) {
    if (rel === "part_of" || rel === "implements") continue;
    lines.push(`  ${rel}: ${ids.map((id) => `${id}${byId.get(id) ? ` (${byId.get(id)!.fm.title})` : ""}`).join(", ")}`);
  }
  // No page summary: it is model-written (enrich), so it would ground the checks in a model's words, and a
  // rerun after enrich would change every prompt, missing the cache and proposing a different set.
  if (codeLines > 0 && (n.fm.type === "Page" || n.fm.type === "Component" || n.fm.type === "Form")) {
    // a page found through a route declaration points at the router: its component carries the code
    const code = await excerpt(repo, n.fm.evidence.code[0], codeLines);
    if (code) lines.push(`  code:\n${code.replace(/^/gm, "    ")}`);
  }
  return lines.join("\n");
}

async function excerpt(repo: string, ref: string | undefined, max: number): Promise<string | undefined> {
  const m = ref?.match(/^(.*?)(?:#L(\d+)(?:-L(\d+))?)?$/);
  if (!m) return undefined;
  const abs = path.resolve(repo, m[1]!);
  if (path.relative(repo, abs).startsWith("..")) return undefined;
  const src = await readFile(abs, "utf8").catch(() => undefined);
  if (!src) return undefined;
  const all = src.split(/\r?\n/);
  if (m[2] && (!m[3] || Number(m[3]) - Number(m[2]) < 2)) return undefined; // a single line (a route) says little
  const from = m[2] ? Number(m[2]) - 1 : 0;
  return all.slice(from, from + max).join("\n");
}

function batches(nodes: KbNode[], facts: Map<string, string>, max: number): KbNode[][] {
  const sorted = [...nodes].sort((a, b) => a.fm.id.localeCompare(b.fm.id));
  const out: KbNode[][] = [];
  let cur: KbNode[] = [];
  let size = 0;
  for (const n of sorted) {
    const len = facts.get(n.fm.id)!.length;
    if (cur.length && size + len > max) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(n);
    size += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

function inferredBlock(id: string, members: string[], evidence: string[], byId: Map<string, KbNode>): string {
  const from = path.posix.dirname(nodePath("Feature", id));
  const lines = [
    "Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.",
    "",
    "Implemented by:",
    "",
    ...members.map((m) => {
      const n = byId.get(m)!;
      return `- ${n.fm.type} [${n.fm.title.replace(/([[\]])/g, "\\$1")}](${path.posix.relative(from, n.path)})`;
    }),
  ];
  if (evidence.length) lines.push("", `Evidence: ${evidence.map((e) => `\`${e.replace(/`/g, "")}\``).join(", ")}`);
  return lines.join("\n");
}
