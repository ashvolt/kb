import { createHash } from "node:crypto";
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";
import { summaryOf } from "./query.js";
import { accessOf, authOf, methodOf, rolesOf, validationOf } from "./findings.js";
import { actionOf, businessLabel, ownersOf, screenModel, screens, type Region, type ScreenData } from "./screen.js";

/**
 * Sign-off per layer (section 2 of the book structure): a business analyst or product owner signs what a thing
 * says to the business (its words, who may do it, what it does to the data, its statuses); a developer signs how
 * it is built (handlers, checks as written, data calls, files). Each sign-off keeps a hash of its own layer's facts
 * only, so a moved handler asks the developer again and not the business, and a reworded button asks the
 * business again and not the developer. Kept in kb/_signoffs/signoffs.json.
 */

export const SIGNOFF_DIR = "_signoffs";
export const SIGNOFF_FILE = "signoffs.json";
export const LAYERS = ["business", "code"] as const;
export type Layer = (typeof LAYERS)[number];

export interface Signature {
  by?: string;
  at: string;
  hash: string;
  note?: string;
  /** The facts signed, to say what changed when it is asked again. */
  facts: string[];
}
export type Signoffs = Record<string, Partial<Record<Layer, Signature>>>;

export interface SignoffRow {
  id: string;
  title: string;
  layer: Layer;
  by?: string;
  at: string;
  note?: string;
  /** signed: nothing in its layer changed; check again: its layer's facts changed; gone: the thing is no longer found. */
  state: "signed" | "check again" | "gone";
  /** For "check again": the facts that are new or no longer true. */
  changed: { added: string[]; removed: string[] };
  decide: "business analyst" | "developer";
}

const SIGNABLE = new Set(["Capability", "Feature", "BusinessRule", "Requirement", "Page", "Entity", "Endpoint", "Interaction", "Component", "Module"]);
const live = (n: KbNode) => n.fm.status !== "deprecated" && n.fm.status !== "stale";
/** A file without its lines: a handler that moves down the file is not a change. */
const file = (ref: string) => ref.replace(/#L\d+(-L?\d+)?$/, "");
const hashOf = (facts: string[]) => createHash("sha1").update(facts.join("\n")).digest("hex").slice(0, 16);
const PLACEHOLDER = /^_?Not summari[sz]ed yet/i;

interface Scope {
  title: string;
  nodes: KbNode[];
  regions: Region[];
}

const flat = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...flat(r.regions)]);

/** A region by its id (`PAGE-x#part`), with its screen's model. */
function regionOf(g: Graph, id: string, data?: ScreenData): Region | undefined {
  const page = id.split("#")[0]!;
  const m = screenModel(g, page, { data });
  return m ? flat(m.regions).find((r) => r.id === id) : undefined;
}

/** What a sign-off of this id covers: the thing, and the chain under it down to the data. */
function scopeOf(g: Graph, id: string, data?: ScreenData): Scope | undefined {
  const nodes = new Map<string, KbNode>();
  const regions: Region[] = [];
  const add = (n: KbNode | undefined) => n && live(n) && nodes.set(n.fm.id, n);
  let title: string;
  if (id.includes("#")) {
    const r = regionOf(g, id, data);
    if (!r) return undefined;
    title = `${r.name} on ${g.byId.get(id.split("#")[0]!)?.fm.title ?? id}`;
    regions.push(r);
    add(g.byId.get(r.component));
    for (const a of r.actions) add(g.byId.get(a.id));
  } else {
    const n = g.byId.get(id);
    if (!n || !live(n) || !SIGNABLE.has(n.fm.type)) return undefined;
    title = n.fm.title;
    add(n);
    const owners = ownersOf(g);
    const feats = n.fm.type === "Capability" ? g.in(n.fm.id, "realizes").filter((f) => f.fm.type === "Feature") : n.fm.type === "Feature" ? [n] : [];
    for (const f of feats) {
      add(f);
      for (const m of g.in(f.fm.id, "implements")) add(m);
      for (const x of g.in(f.fm.id, "part_of")) if (x.fm.type === "BusinessRule") add(x);
      for (const r of g.out(f.fm.id, "satisfies")) add(r);
      for (const a of g.select("Interaction")) {
        const o = owners.ofAction(a.fm.id);
        if (o.feature?.id === f.fm.id) add(a);
      }
    }
    if (n.fm.type === "Page") {
      const m = screenModel(g, n.fm.id, { data });
      for (const r of m ? flat(m.regions) : []) {
        regions.push(r);
        add(g.byId.get(r.component));
        for (const a of r.actions) add(g.byId.get(a.id));
      }
    }
    if (n.fm.type === "Module") for (const x of g.in(n.fm.id, "part_of")) add(x);
  }
  // down the chain: the actions' APIs, and the data the APIs change
  for (const x of [...nodes.values()]) if (x.fm.type === "Interaction" || x.fm.type === "Component") for (const e of g.out(x.fm.id, "calls")) add(e);
  for (const x of [...nodes.values()]) if (x.fm.type === "Endpoint") for (const e of [...g.out(x.fm.id, "writes"), ...g.out(x.fm.id, "reads")]) add(e);
  return { title, nodes: [...nodes.values()].sort((a, b) => a.fm.id.localeCompare(b.fm.id)), regions };
}

interface States {
  field: string;
  values: string[];
  transitions?: { to: string; from: string[]; by: string }[];
}

/** The facts of one layer, one line each, in a stable order. */
export function layerFacts(g: Graph, id: string, layer: Layer, data?: ScreenData): string[] | undefined {
  const s = scopeOf(g, id, data);
  if (!s) return undefined;
  const out: string[] = [];
  for (const n of s.nodes) {
    const t = n.fm.type;
    const a = n.fm.attrs as Record<string, unknown>;
    if (layer === "business") {
      if (t === "Interaction") {
        const v = actionOf(n, g);
        const roles = v.condition ? [...v.condition.matchAll(/["'`]([\w-]+)["'`]/g)].map((m) => m[1]) : [];
        out.push(`action ${businessLabel(v)}: ${v.kind}${v.condition ? `, shown on a condition${roles.length ? ` naming ${roles.join(", ")}` : ""}` : ""}${v.leadsTo.screenTitle ? `, opens ${v.leadsTo.screenTitle}` : ""}`);
      } else if (t === "Endpoint") {
        const ops = [...new Set(accessOf(n).map((d) => (/delete|destroy|remove/i.test(d.call ?? "") ? "removes" : d.op === "write" ? "changes" : "reads")))];
        const roles = rolesOf(n, g);
        // what the system does behind the actions that call it, in words: who may, what it does to the data, what it needs
        const callers = [...new Set(g.in(n.fm.id, "calls").filter((x) => x.fm.type === "Interaction").map((x) => businessLabel(actionOf(x, g))).filter(Boolean))].sort().join(", ");
        const who = roles.length ? `only ${roles.join(", ")}` : authOf(n).length ? "signed in" : "no check";
        const verb = ops.includes("removes") || methodOf(n) === "DELETE" ? "removes" : "changes";
        const effect = g.out(n.fm.id, "writes").map((e) => `${verb} ${e.fm.title}`).join(", ") || "changes nothing";
        const needs = validationOf(n).map((v) => `${v.field}${v.message ? ` (“${v.message}”)` : ""}`).join(", ") || "nothing";
        out.push(`system behind ${callers || "no action"}: ${who}; ${effect}; needs ${needs}`);
      } else if (t === "Entity") {
        for (const st of (Array.isArray(a.states) ? a.states : []) as States[]) out.push(`object ${n.fm.title} ${st.field}: ${st.values.join(", ")}`);
        out.push(`object ${n.fm.title}`);
      } else if (t !== "Component") {
        const sum = summaryOf(n);
        out.push(`${t} ${n.fm.title}${sum && !PLACEHOLDER.test(sum) ? `: ${sum.replace(/\s+/g, " ").trim()}` : ""}`);
      }
    } else {
      const files = [...new Set(n.fm.evidence.code.map(file))].sort();
      if (t === "Interaction") out.push(`${n.fm.id}: ${JSON.stringify({ chain: a.chain ?? a.handler ?? null, calls: n.fm.edges.calls ?? [], files })}`);
      else if (t === "Endpoint")
        out.push(`${n.fm.id}: ${JSON.stringify({ api: n.fm.title, auth: authOf(n), validation: validationOf(n), data: accessOf(n).map((d) => [d.entity, d.op, d.call, d.ref ? file(d.ref) : null]), chain: a.handlerChain ?? null, files })}`);
      else if (t === "Entity") out.push(`${n.fm.id}: ${JSON.stringify({ fields: a.fields ?? [], table: a.table ?? a.collection ?? null, states: a.states ?? [], files })}`);
      else if (t === "Component" || t === "Page") out.push(`${n.fm.id}: ${JSON.stringify({ route: a.route ?? null, renders: n.fm.edges.renders ?? [], files })}`);
    }
  }
  for (const r of s.regions) if (layer === "business") out.push(`part ${r.name}: ${r.owner.titles.join(", ") || r.owner.kind}`);
  return [...new Set(out)].sort();
}

function titleOf(g: Graph, id: string, data?: ScreenData): string | undefined {
  return scopeOf(g, id, data)?.title;
}

/** Every sign-off with its state: still true, to check again (its layer changed), or gone. */
export function signoffRows(g: Graph, signed: Signoffs, data?: ScreenData): SignoffRow[] {
  const rows: SignoffRow[] = [];
  for (const [id, layers] of Object.entries(signed)) {
    for (const layer of LAYERS) {
      const s = layers[layer];
      if (!s) continue;
      const facts = layerFacts(g, id, layer, data);
      const was = new Set(s.facts ?? []);
      const now = new Set(facts ?? []);
      const state = !facts ? "gone" : hashOf(facts) === s.hash ? "signed" : "check again";
      rows.push({
        id,
        title: titleOf(g, id, data) ?? id,
        layer,
        by: s.by,
        at: s.at,
        ...(s.note ? { note: s.note } : {}),
        state,
        changed: state === "check again" ? { added: [...now].filter((x) => !was.has(x)), removed: [...was].filter((x) => !now.has(x)) } : { added: [], removed: [] },
        decide: layer === "business" ? "business analyst" : "developer",
      });
    }
  }
  const order = { "check again": 0, gone: 1, signed: 2 };
  return rows.sort((a, b) => order[a.state] - order[b.state] || a.id.localeCompare(b.id) || a.layer.localeCompare(b.layer));
}

/** The sign-offs that cover any of these ids (an impact's features, screens, parts, actions...). */
export function signoffsTouching(g: Graph, signed: Signoffs, ids: Set<string>, data?: ScreenData): { id: string; layer: Layer; title: string }[] {
  const out: { id: string; layer: Layer; title: string }[] = [];
  for (const [id, layers] of Object.entries(signed)) {
    const s = scopeOf(g, id, data);
    if (!s) continue;
    const hit = ids.has(id) || s.nodes.some((n) => ids.has(n.fm.id)) || s.regions.some((r) => ids.has(r.id));
    if (!hit) continue;
    for (const layer of LAYERS) if (layers[layer]) out.push({ id, layer, title: s.title });
  }
  return out;
}

export function signoffsMarkdown(rows: SignoffRow[], view: "business" | "developer" = "business"): string {
  const mine = rows.filter((r) => view === "developer" || r.layer === "business");
  if (!mine.length) return "_Nothing signed yet._";
  const esc = (x: string) => x.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const state = (r: SignoffRow) => (r.state === "signed" ? "signed" : r.state === "gone" ? "no longer found" : `**check again**: ${[...r.changed.added.map((x) => `now ${x}`), ...r.changed.removed.map((x) => `was ${x}`)].slice(0, 4).map(view === "business" ? (x) => x : (x) => `\`${x}\``).join("; ")}`);
  const out = [`| What | ${view === "developer" ? "Layer | " : ""}Signed by | On | State | Reference |`, `|---|${view === "developer" ? "---|" : ""}---|---|---|---|`];
  for (const r of mine) out.push(`| ${esc(r.title)} | ${view === "developer" ? `${r.layer} | ` : ""}${esc(r.by ?? "")} | ${r.at.slice(0, 10)} | ${esc(state(r))} | ${r.id} |`);
  return out.join("\n");
}

/**
 * Sign a thing at one layer (or take the signature back with remove). The facts of that layer are kept with it,
 * so the sign-off is asked again only when they change. Returns the row as it now stands, or why it was refused.
 */
export async function recordSignoff(
  kbRoot: string,
  g: Graph,
  id: string,
  layer: string,
  o: { by?: string; note?: string; remove?: boolean; data?: ScreenData; now?: string } = {},
): Promise<{ row?: SignoffRow; removed?: boolean } | { error: string }> {
  const { readFile, writeFile, mkdir } = await import("node:fs/promises");
  const path = (await import("node:path")).default;
  if (!(LAYERS as readonly string[]).includes(layer)) return { error: "layer: business or code" };
  const L = layer as Layer;
  const facts = layerFacts(g, id, L, o.data);
  if (!facts && !o.remove) return { error: `nothing to sign as ${id}: a capability, feature, rule, requirement, screen, part of a screen (PAGE-x#part), object, API, action, component or module` };
  const dir = path.join(kbRoot, SIGNOFF_DIR);
  const f = path.join(dir, SIGNOFF_FILE);
  let all: Signoffs = {};
  try {
    all = JSON.parse(await readFile(f, "utf8")) as Signoffs;
  } catch {
    /* none yet */
  }
  if (o.remove) {
    if (all[id]) delete all[id][L];
    if (all[id] && !Object.keys(all[id]).length) delete all[id];
  } else {
    all[id] = { ...(all[id] ?? {}), [L]: { ...(o.by ? { by: o.by } : {}), at: o.now ?? new Date().toISOString(), hash: hashOf(facts!), ...(o.note?.trim() ? { note: o.note.trim() } : {}), facts: facts! } };
  }
  await mkdir(dir, { recursive: true });
  await writeFile(f, JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b))), null, 2) + "\n", "utf8");
  if (o.remove) return { removed: true };
  return { row: signoffRows(g, { [id]: all[id]! }, o.data).find((r) => r.layer === L) };
}

/** Every id a person can sign: the screens and their parts, features, capabilities, rules, objects. */
export function signable(g: Graph, data?: ScreenData): { id: string; title: string; type: string }[] {
  const out: { id: string; title: string; type: string }[] = [];
  for (const n of g.nodes.filter(live)) if (["Capability", "Feature", "BusinessRule", "Entity"].includes(n.fm.type)) out.push({ id: n.fm.id, title: n.fm.title, type: n.fm.type });
  for (const p of screens(g)) {
    if (p.fm.attrs.shell) continue;
    out.push({ id: p.fm.id, title: p.fm.title, type: "Page" });
    const m = screenModel(g, p.fm.id, { data });
    for (const r of m ? flat(m.regions) : []) out.push({ id: r.id, title: `${r.name} on ${m!.name}`, type: "Region" });
  }
  return out;
}
