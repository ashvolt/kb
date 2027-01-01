/**
 * Diagrams drawn from the KB (Mermaid): capability map, use cases, screen flow, sequence, states and
 * deployment. Each is built from links and attributes discovery recorded, never written by a model.
 * `within` limits a diagram to a node's scope (a module, a feature) where the diagram allows it.
 */
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";

export interface Figure {
  /** A line shown above the diagram (which entity field a state diagram is for). */
  caption?: string;
  body: string;
}

export const mid = (id: string) => id.replace(/[^A-Za-z0-9_]/g, "_");
/** Text safe inside a quoted Mermaid label. */
export const label = (s: string) => s.replace(/"/g, "'").replace(/[<>]/g, "");
/** Text safe in a sequence or state message (no `;`, `#` or line breaks). */
const msg = (s: string) => s.replace(/[;#\n]/g, " ").replace(/\s+/g, " ").trim();

const inScope = (g: Graph, within?: string) => (within ? g.scope(within) : undefined);

/**
 * Whether a diagram shows more than boxes standing alone: a flowchart needs a link, a sequence a message, a
 * state diagram a move, an ER diagram a field or a relation. One that does not is left out: its boxes say
 * nothing a list does not, and a page of unlinked or empty boxes looks broken.
 */
export function drawable(body: string): boolean {
  const lines = body.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("%%"));
  const kind = lines[0]?.split(/\s/)[0] ?? "";
  const rest = lines.slice(1);
  if (!rest.length) return false;
  if (kind === "flowchart" || kind === "graph") return rest.some((l) => /(--+>|---|-\.+-?>|==+>|--\s*\|)/.test(l));
  if (kind === "sequenceDiagram") return rest.some((l) => /-[-]?(>>|>|x|\))/.test(l));
  if (kind.startsWith("stateDiagram")) return rest.some((l) => /-->/.test(l));
  if (kind === "erDiagram") return rest.some((l) => /\|\||\}o|o\{|\|\{|\}\||o\||\|o/.test(l)) || /\{\s*\n\s*\S+\s+\S+/.test(body);
  return true;
}

/** A diagram with more boxes than this is cut into an overview and one diagram per part. */
export const MAX_BOXES = 15;

export interface Cut {
  title: string;
  ids: string[];
}

/**
 * Cuts boxes into parts of at most `max`: by the key given (their module), then a part still too big by what
 * links them (pieces with no link between them), packed together up to `max`, then alphabetically.
 */
export function cutBoxes(ids: string[], keyOf: (id: string) => string | undefined, links: [string, string][], max = MAX_BOXES): Cut[] {
  const byKey = new Map<string, string[]>();
  for (const id of [...ids].sort()) {
    const k = keyOf(id) ?? "Other";
    byKey.set(k, [...(byKey.get(k) ?? []), id]);
  }
  // keys that say nothing (nearly one box each): cut by links alone
  const groups = byKey.size > Math.max(2, ids.length / 2) ? new Map([["", [...ids].sort()]]) : byKey;
  const out: Cut[] = [];
  for (const [k, members] of [...groups].sort(([a], [b]) => (a === "Other" ? 1 : b === "Other" ? -1 : a.localeCompare(b)))) {
    if (members.length <= max) {
      out.push({ title: k, ids: members });
      continue;
    }
    // connected pieces within the group
    const inGroup = new Set(members);
    const next = new Map<string, string[]>(members.map((m) => [m, []]));
    for (const [a, b] of links) if (inGroup.has(a) && inGroup.has(b)) (next.get(a)!.push(b), next.get(b)!.push(a));
    const seen = new Set<string>();
    const pieces: string[][] = [];
    for (const m of members) {
      if (seen.has(m)) continue;
      const piece: string[] = [];
      const todo = [m];
      seen.add(m);
      while (todo.length) {
        const x = todo.pop()!;
        piece.push(x);
        for (const y of next.get(x)!) if (!seen.has(y)) (seen.add(y), todo.push(y));
      }
      pieces.push(piece.sort());
    }
    const bins: string[][] = [];
    for (const p of pieces.sort((a, b) => b.length - a.length || a[0]!.localeCompare(b[0]!))) {
      if (p.length > max) {
        for (let i = 0; i < p.length; i += max) bins.push(p.slice(i, i + max));
        continue;
      }
      const bin = bins.find((b) => b.length + p.length <= max);
      if (bin) bin.push(...p);
      else bins.push([...p]);
    }
    bins.forEach((b, i) => out.push({ title: [k, bins.length > 1 ? `part ${i + 1} of ${bins.length}` : ""].filter(Boolean).join(", "), ids: b.sort() }));
  }
  return out;
}

/** The module a node is in (its own, else the module of what holds it). */
export function moduleTitle(g: Graph, id: string): string | undefined {
  const own = (x: string) => g.out(x, "part_of").find((m) => m.fm.type === "Module");
  const m = own(id) ?? [...g.in(id, "renders"), ...g.in(id, "reads"), ...g.in(id, "writes")].map((n) => own(n.fm.id)).find(Boolean);
  return m?.fm.title;
}
const capabilityOf = (g: Graph, f: KbNode) => [...g.out(f.fm.id, "realizes"), ...g.out(f.fm.id, "part_of")].find((c) => c.fm.type === "Capability");

/** Product BRD: the product, its capabilities and the features in each. */
export function capabilityMap(g: Graph): Figure[] {
  const product = g.select("Product")[0];
  const caps = g.select("Capability");
  const feats = g.select("Feature");
  if (!caps.length && !feats.length) return [];
  const lines = ["flowchart LR"];
  const root = product ? mid(product.fm.id) : "product";
  lines.push(`  ${root}(["<b>${label(product?.fm.title ?? "Product")}</b>"])`);
  const groups: [string, string, KbNode[]][] = caps.map((c) => [mid(c.fm.id), c.fm.title, feats.filter((f) => capabilityOf(g, f)?.fm.id === c.fm.id)]);
  const loose = feats.filter((f) => !capabilityOf(g, f));
  if (loose.length) groups.push(["no_capability", "Not in a capability yet", loose]);
  if (caps.length + feats.length > MAX_BOXES && caps.length) {
    // the overview: the product, its areas and capabilities, with how many features each has; then one diagram each
    const overview = ["flowchart LR", `  ${root}(["<b>${label(product?.fm.title ?? "Product")}</b>"])`];
    const areas = g.select("Area");
    const areaOf = (c: string) => g.out(c, "part_of").find((a) => a.fm.type === "Area");
    for (const a of areas) overview.push(`  ${mid(a.fm.id)}[["${label(a.fm.title)}"]]`, `  ${root} --> ${mid(a.fm.id)}`);
    for (const [id, title, fs] of groups) {
      const a = groups.length && id !== "no_capability" ? areaOf(caps.find((c) => mid(c.fm.id) === id)!.fm.id) : undefined;
      overview.push(`  ${id}["${label(title)}<br/><small>${fs.length} feature${fs.length === 1 ? "" : "s"}</small>"]`, `  ${a ? mid(a.fm.id) : root} --> ${id}`);
    }
    const figs: Figure[] = [{ caption: "**Overview**", body: overview.join("\n") }];
    for (const [id, title, fs] of groups) {
      if (!fs.length) continue;
      for (const part of cutBoxes(fs.map((f) => f.fm.id), () => title, [])) {
        const body = ["flowchart LR", `  ${id}(["<b>${label(title)}</b>"])`, ...part.ids.map((f) => `  ${id} --> ${mid(f)}["${label(g.byId.get(f)!.fm.title)}"]`)];
        figs.push({ caption: `**${part.title}**`, body: body.join("\n") });
      }
    }
    return figs;
  }
  for (const [id, title, fs] of groups) {
    lines.push(`  subgraph ${id}["${label(title)}"]`, "    direction TB");
    for (const f of fs) lines.push(`    ${mid(f.fm.id)}["${label(f.fm.title)}"]`);
    if (!fs.length) lines.push(`    ${id}_none["no features yet"]`);
    lines.push("  end", `  ${root} --> ${id}`);
  }
  return [{ body: lines.join("\n") }];
}

/** The roles that use a feature: the roles and personas that perform its recorded flows. */
function rolesOf(g: Graph, f: KbNode): KbNode[] {
  const flows = g.in(f.fm.id, "part_of").filter((n) => n.fm.type === "UserFlow");
  const roles = [...g.out(f.fm.id, "performs"), ...flows.flatMap((fl) => g.in(fl.fm.id, "performs"))].filter((r) => r.fm.type === "Role" || r.fm.type === "Persona");
  return [...new Map(roles.map((r) => [r.fm.id, r])).values()];
}

/** Use cases: who uses which features of a capability, module or the whole product. */
export function useCases(g: Graph, within?: string): Figure[] {
  const scope = inScope(g, within);
  const feats = g.select("Feature").filter((f) => !scope || scope.has(f.fm.id));
  if (!feats.length) return [];
  const system = within ? g.byId.get(within)! : g.select("Product")[0];
  if (feats.length > MAX_BOXES) {
    const parts = cutBoxes(feats.map((f) => f.fm.id), (id) => capabilityOf(g, g.byId.get(id)!)?.fm.title ?? "Not in a capability yet", []);
    return parts.flatMap((p) => useCaseFigure(g, p.ids.map((id) => g.byId.get(id)!), p.title).map((f) => ({ ...f, caption: `**${p.title}**` })));
  }
  return useCaseFigure(g, feats, system?.fm.title ?? "System");
}

function useCaseFigure(g: Graph, feats: KbNode[], systemTitle: string): Figure[] {
  const lines = ["flowchart LR"];
  const actors = new Map<string, string>();
  const links: string[] = [];
  for (const f of feats) {
    const roles = rolesOf(g, f);
    if (!roles.length) {
      actors.set("actor_user", "User");
      links.push(`  actor_user --- ${mid(f.fm.id)}`);
    }
    for (const r of roles) {
      actors.set(mid(r.fm.id), r.fm.title);
      links.push(`  ${mid(r.fm.id)} --- ${mid(f.fm.id)}`);
    }
  }
  for (const [id, t] of [...actors].sort()) lines.push(`  ${id}(("${label(t)}"))`);
  lines.push(`  subgraph system["${label(systemTitle)}"]`);
  for (const f of feats) lines.push(`    ${mid(f.fm.id)}(["${label(f.fm.title)}"])`);
  lines.push("  end", ...links);
  return [{ body: lines.join("\n") }];
}

/** Steps of a recorded flow: the screens visited, with what was clicked to get from one to the next. */
interface Step {
  kind?: string;
  text?: string;
  page?: string;
  endpoint?: string;
}
const stepsOf = (fl: KbNode) => (Array.isArray(fl.fm.attrs.steps) ? (fl.fm.attrs.steps as Step[]) : []);
const clicked = (s: string | undefined) => (s ? s.replace(/^click\s+/i, "").replace(/[“”"]/g, "").trim() : "");

/** Screen flow: the screens of a feature or module and how people move between them (links, recorded journeys). */
export function screenFlow(g: Graph, within?: string): Figure[] {
  const scope = inScope(g, within);
  // its screens, and the screens that show its components (a feature built as a component on a page)
  const comps = scope ? g.select("Component").filter((c) => scope.has(c.fm.id)) : [];
  const pages = g.select("Page").filter((p) => !scope || scope.has(p.fm.id) || (p.fm.edges.renders ?? []).some((c) => comps.some((x) => x.fm.id === c)));
  if (!pages.length) return [];
  const ids = new Set(pages.map((p) => p.fm.id));
  const edges = new Map<string, Set<string>>(); // "from to" -> labels
  const add = (a: string, b: string, l = "") => {
    if (a === b || g.byId.get(a)?.fm.type !== "Page" || g.byId.get(b)?.fm.type !== "Page") return; // not a screen in the KB any more
    const k = `${a} ${b}`;
    const s = edges.get(k) ?? new Set<string>();
    if (l) s.add(l);
    edges.set(k, s);
  };
  for (const p of pages) for (const t of p.fm.edges.navigates_to ?? []) if (g.byId.get(t)?.fm.type === "Page") add(p.fm.id, t);
  // every recorded journey that visits one of these screens, whichever feature it was recorded for
  const flows = g.select("UserFlow").filter((fl) => stepsOf(fl).some((st) => st.page && ids.has(st.page)));
  for (const fl of flows) {
    let last: string | undefined;
    let click = "";
    for (const s of stepsOf(fl)) {
      if (s.kind === "click") click = clicked(s.text);
      if (!s.page) continue;
      if (last && last !== s.page && (ids.has(last) || ids.has(s.page))) add(last, s.page, click);
      last = s.page;
      click = "";
    }
  }
  // a screen outside the scope that leads in or out is drawn too, marked as such
  const shown = new Set(ids);
  for (const k of edges.keys()) for (const x of k.split(" ")) shown.add(x);
  if (shown.size > MAX_BOXES) {
    const links = [...edges.keys()].map((k) => k.split(" ") as [string, string]);
    const parts = cutBoxes([...ids], (id) => moduleTitle(g, id), links);
    const partOf = new Map(parts.flatMap((p, i) => p.ids.map((id) => [id, i] as const)));
    // the overview: one box per part, and how many moves lead from one to another
    const overview = ["flowchart LR", ...parts.map((p, i) => `  part_${i}["${label(p.title || "Screens")}<br/><small>${p.ids.length} screens</small>"]`)];
    const between = new Map<string, number>();
    for (const [a, b] of links) {
      const x = partOf.get(a);
      const y = partOf.get(b);
      if (x !== undefined && y !== undefined && x !== y) between.set(`${x} ${y}`, (between.get(`${x} ${y}`) ?? 0) + 1);
    }
    for (const [k, n] of [...between].sort()) {
      const [x, y] = k.split(" ");
      overview.push(`  part_${x} -->|"${n}"| part_${y}`);
    }
    return [
      { caption: "**Overview**: each part is drawn below", body: overview.join("\n") },
      ...parts.map((p) => ({ caption: `**${p.title || "Screens"}**`, body: screenFigure(g, new Set(p.ids), new Map([...edges].filter(([k]) => k.split(" ").some((x) => p.ids.includes(x))))) })),
    ];
  }
  return [{ body: screenFigure(g, ids, edges) }];
}

/** The screens given, with the moves between them; a screen outside them that leads in or out is drawn dashed. */
function screenFigure(g: Graph, ids: Set<string>, edges: Map<string, Set<string>>): string {
  const shown = new Set(ids);
  for (const k of edges.keys()) for (const x of k.split(" ")) shown.add(x);
  const lines = ["flowchart LR"];
  for (const id of [...shown].sort()) {
    const p = g.byId.get(id);
    if (!p) continue;
    const route = typeof p.fm.attrs.route === "string" ? `<br/><small>${label(p.fm.attrs.route)}</small>` : "";
    lines.push(`  ${mid(id)}["${label(p.fm.title)}${route}"]${ids.has(id) ? "" : ":::outside"}`);
  }
  for (const [k, ls] of [...edges].sort()) {
    const [a, b] = k.split(" ") as [string, string];
    const l = [...ls].slice(0, 2).map(label).join(" / ");
    lines.push(`  ${mid(a)} -->${l ? `|"${l}"|` : ""} ${mid(b)}`);
  }
  if (shown.size > ids.size) lines.push("  classDef outside stroke-dasharray: 4 3,color:#777");
  return lines.join("\n");
}

interface FieldStates {
  field: string;
  values: string[];
  initial?: string;
  transitions: { to: string; from: string[]; by: string; assumed?: boolean }[];
}
const statesOf = (e: KbNode) => (Array.isArray(e.fm.attrs.states) ? (e.fm.attrs.states as FieldStates[]) : []);

/** What a screen or API changes in an entity's states, as "status → COMPLETED". */
function movesBy(g: Graph, by: string, entity: KbNode): string[] {
  return statesOf(entity).flatMap((f) => [...new Set(f.transitions.filter((t) => t.by === by).map((t) => t.to))].map((to) => `${f.field} → ${to}`));
}

/** Sequence: who calls what when a feature is used: the user, its screens, its APIs, the data and outside services. */
export function sequence(g: Graph, within?: string): Figure[] {
  const scope = inScope(g, within);
  const has = (n: KbNode) => !scope || scope.has(n.fm.id);
  const apis = g.select("Endpoint").filter(has);
  if (!apis.length) return [];
  const apiIds = new Set(apis.map((a) => a.fm.id));
  const screens = g.select({ type: ["Page", "Component"] }).filter((s) => has(s) && (s.fm.edges.calls ?? []).some((c) => apiIds.has(c)));
  // small enough for one diagram: up to 4 screens and 8 APIs
  if (screens.length <= 4 && apis.length <= 8) return [{ body: sequenceFigure(g, screens, apis) }];
  // else screens packed together, up to 4 screens and 8 APIs a diagram (a screen with more has its own), and the APIs no screen calls
  const figs: Figure[] = [];
  const called = new Set<string>();
  const bins: { screens: KbNode[]; apis: Set<string> }[] = [];
  for (const s of screens) {
    const mine = apis.filter((a) => (s.fm.edges.calls ?? []).includes(a.fm.id)).map((a) => a.fm.id);
    mine.forEach((a) => called.add(a));
    const bin = bins.find((b) => b.screens.length < 4 && new Set([...b.apis, ...mine]).size <= 8);
    if (bin) (bin.screens.push(s), mine.forEach((a) => bin.apis.add(a)));
    else bins.push({ screens: [s], apis: new Set(mine) });
  }
  for (const b of bins) {
    const mine = apis.filter((a) => b.apis.has(a.fm.id));
    const name = b.screens.map((s) => s.fm.title).join(", ");
    for (let i = 0; i < mine.length; i += 8) figs.push({ caption: `**${name}**${mine.length > 8 ? ` (part ${i / 8 + 1})` : ""}`, body: sequenceFigure(g, b.screens, mine.slice(i, i + 8)) });
  }
  const rest = apis.filter((a) => !called.has(a.fm.id));
  for (let i = 0; i < rest.length; i += 8) figs.push({ caption: `**APIs no screen in the KB calls**${rest.length > 8 ? ` (part ${i / 8 + 1})` : ""}`, body: sequenceFigure(g, [], rest.slice(i, i + 8)) });
  return figs;
}

function sequenceFigure(g: Graph, screens: KbNode[], apis: KbNode[]): string {
  const lines = ["sequenceDiagram", "  actor U as User"];
  for (const s of screens) lines.push(`  participant ${mid(s.fm.id)} as ${msg(s.fm.title)}`);
  const orphan = apis.filter((a) => !screens.some((s) => (s.fm.edges.calls ?? []).includes(a.fm.id)));
  if (orphan.length) lines.push("  participant client as Client");
  for (const a of apis) lines.push(`  participant ${mid(a.fm.id)} as ${msg(String(a.fm.attrs.path ?? a.fm.title))}`);
  const data = apis.some((a) => (a.fm.edges.reads ?? []).length || (a.fm.edges.writes ?? []).length);
  if (data) lines.push("  participant db as Database");
  const outside = [...new Map(apis.flatMap((a) => g.out(a.fm.id, "calls")).filter((i) => i.fm.type === "Integration").map((i) => [i.fm.id, i])).values()];
  for (const i of outside) lines.push(`  participant ${mid(i.fm.id)} as ${msg(i.fm.title)}`);
  const call = (from: string, a: KbNode) => {
    const method = String(a.fm.attrs.method ?? "").replace("ANY", "");
    lines.push(`  ${from}->>+${mid(a.fm.id)}: ${msg(`${method} ${a.fm.attrs.path ?? a.fm.title}`)}`);
    const reads = g.out(a.fm.id, "reads").map((e) => e.fm.title);
    const writes = g.out(a.fm.id, "writes");
    if (reads.length) lines.push(`  ${mid(a.fm.id)}->>db: ${msg(`read ${reads.join(", ")}`)}`);
    if (writes.length) lines.push(`  ${mid(a.fm.id)}->>db: ${msg(`write ${writes.map((e) => { const m = movesBy(g, a.fm.id, e); return m.length ? `${e.fm.title} (${m.join(", ")})` : e.fm.title; }).join(", ")}`)}`);
    for (const i of g.out(a.fm.id, "calls").filter((x) => x.fm.type === "Integration")) lines.push(`  ${mid(a.fm.id)}->>${mid(i.fm.id)}: call`);
    lines.push(`  ${mid(a.fm.id)}-->>-${from}: response`);
  };
  for (const s of screens) {
    lines.push(`  U->>${mid(s.fm.id)}: ${s.fm.type === "Page" ? "open" : "use"}`);
    for (const c of s.fm.edges.calls ?? []) {
      const a = apis.find((x) => x.fm.id === c);
      if (a) call(mid(s.fm.id), a);
    }
  }
  if (orphan.length) lines.push("  U->>client: request");
  for (const a of orphan) call("client", a);
  return lines.join("\n");
}

/**
 * States: for each entity field with fixed values (Document.status), its states and the screens and APIs
 * that move it. Within a scope, only fields the scope's screens and APIs move (or its entities have).
 */
export function states(g: Graph, within?: string): Figure[] {
  const scope = inScope(g, within);
  const out: Figure[] = [];
  for (const e of g.select("Entity")) {
    for (const f of statesOf(e)) {
      const moved = f.transitions.some((t) => !scope || scope.has(t.by));
      if (scope && !moved) continue;
      const lines = ["stateDiagram-v2"];
      if (f.initial) lines.push(`  [*] --> ${mid(f.initial)}`);
      const shown = new Set<string>(f.initial ? [f.initial] : []);
      const edges = new Map<string, { by: Set<string>; assumed: boolean }>();
      for (const t of f.transitions)
        for (const from of [t.from ?? []].flat()) {
          const k = `${from} ${t.to}`;
          const e = edges.get(k) ?? { by: new Set<string>(), assumed: true };
          e.by.add(g.byId.get(t.by)?.fm.title ?? t.by);
          e.assumed &&= !!t.assumed;
          edges.set(k, e);
        }
      for (const v of f.values) if (!shown.has(v)) lines.push(`  ${mid(v)}`);
      for (const [k, e] of [...edges].sort()) {
        const [a, b] = k.split(" ") as [string, string];
        lines.push(`  ${mid(a)} --> ${mid(b)}: ${msg([...e.by].slice(0, 3).join(", ") + (e.assumed ? " (assumed)" : ""))}`);
      }
      out.push({ caption: `**${e.fm.title}.${f.field}**`, body: lines.join("\n") });
    }
  }
  return out;
}

const PACKAGING = /^(docker|dockerfile|docker compose|docker-compose|compose)\b/i;
const SERVED = new Set(["fullstack", "web", "api", "app"]);

/** Deployment: where each runnable service is deployed, what it bundles, the data stores and outside services it uses. */
export function deployment(g: Graph): Figure[] {
  const services = g.select("Service");
  if (!services.length) return [];
  const runnable = services.filter((s) => !["library", "database"].includes(String(s.fm.attrs.role)));
  if (!runnable.length) return [];
  const list = (s: KbNode, k: string) => (Array.isArray(s.fm.attrs[k]) ? (s.fm.attrs[k] as unknown[]).map(String) : []);
  const lines = ["flowchart LR"];
  if (runnable.some((s) => SERVED.has(String(s.fm.attrs.role)))) lines.push('  users(("Users"))');
  const targets = new Map<string, KbNode[]>();
  for (const s of runnable) {
    const platforms = list(s, "deploy").filter((d) => !PACKAGING.test(d));
    for (const p of platforms.length ? platforms : ["Deployment not declared"]) targets.set(p, [...(targets.get(p) ?? []), s]);
  }
  const stores = new Set<string>();
  const outside = new Set<string>();
  let t = 0;
  for (const [target, ss] of [...targets].sort()) {
    lines.push(`  subgraph target_${t++}["${label(target)}"]`);
    for (const s of ss) {
      const run = [s.fm.attrs.framework, s.fm.attrs.runtime].filter(Boolean).join(" on ");
      const ports = list(s, "ports");
      const image = list(s, "deploy").filter((d) => PACKAGING.test(d));
      const bundles = g.out(s.fm.id, "depends_on").filter((d) => d.fm.attrs.role === "library" || d.fm.attrs.role === "database").map((d) => d.fm.title);
      const rows = [
        `<b>${label(s.fm.title)}</b> (${label(String(s.fm.attrs.role ?? "app"))})`,
        label([run, ports.length ? `port ${ports.join(", ")}` : ""].filter(Boolean).join(" · ")),
        image.length ? label(`image: ${image.join(", ")}`) : "",
        bundles.length ? label(`bundles: ${bundles.join(", ")}`) : "",
      ].filter(Boolean);
      lines.push(`    ${mid(s.fm.id)}["${rows.join("<br/>")}"]`);
    }
    lines.push("  end");
  }
  for (const s of runnable) {
    if (SERVED.has(String(s.fm.attrs.role))) lines.push(`  users --> ${mid(s.fm.id)}`);
    for (const d of g.out(s.fm.id, "depends_on").filter((x) => runnable.includes(x))) lines.push(`  ${mid(s.fm.id)} --> ${mid(d.fm.id)}`);
    for (const d of list(s, "dataStores")) (stores.add(d), lines.push(`  ${mid(s.fm.id)} --> store_${mid(d)}`));
    for (const i of list(s, "integrations")) (outside.add(i), lines.push(`  ${mid(s.fm.id)} -.-> ext_${mid(i)}`));
  }
  for (const d of [...stores].sort()) lines.push(`  store_${mid(d)}[("${label(d)}")]`);
  for (const i of [...outside].sort()) lines.push(`  ext_${mid(i)}(["${label(i)}"])`);
  return [{ body: [...new Set(lines)].join("\n") }];
}
