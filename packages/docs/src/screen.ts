/**
 * The screen model (book structure, docs/book-structure.md section 6): each screen as the parts (regions) it is
 * built from, what each part is (a card, tabs, a table, a stepper...), the actions in each part, what each action
 * does and where it leads, the conditions it shows under, and the ways into the screen. Drawn from the KB alone,
 * with no model: screens and their components come from the code scan, the menu and header from the crawl.
 *
 * A region is a component the screen renders; the screen's own component is the first region. Regions nest as
 * the components do. Owners (which capability a region belongs to) come later; this is the structure.
 */
import type { KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";

/** The families of patterns, as in the book structure. */
export type PatternFamily = "container" | "sequence" | "collection" | "action";

export interface Pattern {
  key: string;
  family: PatternFamily;
  /** In plain words, for readers. */
  label: string;
}

interface PatternRule extends Pattern {
  /** Matches the component's own name or a component it uses. */
  names?: RegExp;
  /** Plain tags (`table`, `input:file`) or accessibility roles (`role:tablist`). */
  tags?: string[];
}

/** What a part of a screen can be. The first rules win when two say the same thing. */
const PATTERNS: PatternRule[] = [
  { key: "stepper", family: "sequence", label: "steps (stepper)", names: /(Stepper|Steps|Wizard|StepIndicator)$/ },
  { key: "tabs", family: "container", label: "tabs", names: /^(Tabs|TabList|TabPanel|TabsList|TabView|TabGroup)$/, tags: ["role:tablist", "role:tab", "role:tabpanel"] },
  { key: "dialog", family: "container", label: "dialog", names: /(Dialog|Modal|AlertDialog|ConfirmDialog|Confirm)$/, tags: ["dialog", "role:dialog", "role:alertdialog"] },
  { key: "drawer", family: "container", label: "side panel", names: /(Drawer|Sheet|SidePanel|Offcanvas)$/ },
  { key: "popover", family: "container", label: "popover", names: /(Popover|HoverCard|Popper)$/ },
  { key: "menu", family: "container", label: "menu", names: /(Menu|Dropdown|DropdownMenu|ContextMenu|MenuButton)$/, tags: ["role:menu", "role:menubar"] },
  { key: "accordion", family: "container", label: "sections that open", names: /(Accordion|Collapse|Collapsible|Disclosure|Expander)$/, tags: ["details"] },
  { key: "command", family: "container", label: "command search", names: /(CommandPalette|CommandDialog|Spotlight|Cmdk)$/ },
  { key: "toast", family: "container", label: "message (toast, banner)", names: /(Toast|Toaster|Snackbar|Banner|Alert|Notification)$/, tags: ["role:alert", "role:status"] },
  { key: "embedded", family: "container", label: "embedded app", names: /(MicroFrontend|RemoteApp|Iframe)$/, tags: ["iframe"] },
  { key: "view-switch", family: "container", label: "view switcher", names: /(ToggleButtonGroup|SegmentedControl|Segmented|ViewSwitch|ViewToggle)$/ },
  { key: "master-detail", family: "container", label: "list and detail side by side", names: /(SplitView|MasterDetail|SplitPane|Split)$/ },
  { key: "nav", family: "container", label: "navigation", names: /(Nav|Navbar|NavBar|Sidebar|SideNav|Breadcrumbs?|Header|TopBar|AppBar)$/, tags: ["nav", "role:navigation"] },
  { key: "card", family: "container", label: "card", names: /(Card|Panel|Widget|Tile|Paper)$/, tags: ["section", "role:region"] },
  { key: "form", family: "sequence", label: "form", names: /(Form|FormProvider)$/, tags: ["form", "role:form"] },
  { key: "board", family: "collection", label: "board (drag between columns)", names: /(Kanban|Board|DndContext|DragDropContext|Droppable|SortableContext)$/ },
  { key: "calendar", family: "collection", label: "calendar", names: /(Calendar|Scheduler|FullCalendar|BigCalendar)$/ },
  { key: "tree", family: "collection", label: "tree", names: /(Tree|TreeView|TreeItem)$/, tags: ["role:tree"] },
  { key: "chart", family: "collection", label: "chart", names: /(Chart|LineChart|BarChart|PieChart|AreaChart|Sparkline|Graph)$/, tags: ["canvas"] },
  { key: "table", family: "collection", label: "table", names: /(Table|DataGrid|DataTable|Grid|AgGridReact)$/, tags: ["table", "role:grid", "role:table"] },
  { key: "list", family: "collection", label: "list", names: /(List|ListView|VirtualList|Virtuoso)$/, tags: ["role:list", "role:listbox"] },
  { key: "feed", family: "collection", label: "live or endless list", names: /(InfiniteScroll|Feed|Timeline)$/, tags: ["role:feed"] },
  { key: "gallery", family: "collection", label: "gallery", names: /(Gallery|Carousel|Slider)$/ },
  { key: "map", family: "collection", label: "map", names: /(Map|MapContainer|GoogleMap|MapView)$/ },
  { key: "search", family: "collection", label: "search", names: /(Search|SearchBar|SearchInput|Autocomplete|Combobox)$/, tags: ["input:search", "role:search", "role:combobox"] },
  { key: "upload", family: "action", label: "upload", names: /(Dropzone|Upload|FileUpload|FileInput)$/, tags: ["input:file"] },
];

/** The patterns a component shows: from its name, the library components it uses, its tags and roles. */
export function patternsOf(c: KbNode, g: Graph): Pattern[] {
  const ui = (c.fm.attrs.ui ?? {}) as { tags?: string[]; roles?: string[] };
  // its own name and the library components it uses (<Tabs>, <Card>); the repository's components it renders are
  // parts of their own, so they never decide what this one is
  void g;
  const uses = [c.fm.title, ...((c.fm.attrs.uses as string[] | undefined) ?? [])];
  const tags = [...(ui.tags ?? []), ...(ui.roles ?? []).map((r) => `role:${r}`)];
  const out: Pattern[] = [];
  for (const p of PATTERNS) {
    const byName = p.names && uses.some((u) => p.names!.test(u));
    const byTag = p.tags?.some((t) => tags.includes(t));
    if (byName || byTag) out.push({ key: p.key, family: p.family, label: p.label });
  }
  return out;
}

export type ActionKind = "link" | "row link" | "button" | "row button" | "submit" | "choice" | "field" | "toggle" | "upload" | "download" | "opens dialog" | "drag";

export interface ScreenAction {
  id: string;
  /** The label fixed in the code ("Cancel order"), or what names it. */
  label: string;
  kind: ActionKind;
  /** Where it leads: another screen, a dialog, a download. */
  leadsTo: { screen?: string; screenTitle?: string; dialog?: string; api?: string[] };
  /** Shown only when this holds, as written in the code. */
  condition?: string;
  /** Code line. */
  code?: string;
}

export interface Region {
  /** `PAGE-x#component-slug`. */
  id: string;
  name: string;
  /** The component it is. */
  component: string;
  patterns: Pattern[];
  actions: ScreenAction[];
  regions: Region[];
  /** Other screens that show the same component. */
  alsoOn: string[];
  /** APIs it reads when it shows (its own calls). */
  reads: string[];
  code?: string;
}

export interface WayIn {
  kind: "menu" | "start screen" | "link" | "action";
  /** The screen and action, in words ("Cancel order on Order detail"). */
  from: string;
  fromId?: string;
}

export interface ScreenModel {
  screen: string;
  title: string;
  route?: string;
  /** Opened with an id in its route (a detail screen): reached from a list or a link, not the menu. */
  needsId: boolean;
  waysIn: WayIn[];
  regions: Region[];
  /** Roles that open it, from the crawl (`guarded_by`). */
  roles: string[];
  /** Every condition its actions show under, once. */
  conditions: string[];
  /** The menu and header: the screens it leads to. */
  leadsTo?: { id: string; title: string }[];
}

const slug = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** "OrderTable" -> "Order table". */
export const humanName = (name: string) => {
  const s = name.replace(/(Component|Container|View|Section)$/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : name;
};

const DOWNLOAD = /\b(export|download|csv|pdf|xlsx?|print)\b/i;

function actionOf(a: KbNode, g: Graph): ScreenAction {
  const at = a.fm.attrs as {
    element?: { tag?: string; label?: string; control?: string };
    event?: string;
    handler?: string;
    condition?: string;
    inList?: boolean;
    reactions?: { kind: string; text: string }[];
  };
  const tag = at.element?.tag ?? "";
  const label = at.element?.label ?? at.element?.control ?? at.handler ?? tag;
  const to = g.out(a.fm.id, "navigates_to")[0];
  const apis = g.out(a.fm.id, "calls");
  const dialog = at.reactions?.find((r) => /dialog|modal|open/i.test(r.kind))?.text;
  let kind: ActionKind;
  if ((tag === "a" || /Link$/.test(tag)) && to) kind = at.inList ? "row link" : "link";
  else if (tag === "select" || label.startsWith("Choice:")) kind = "choice";
  else if (at.event === "input" || at.event === "change") kind = /checkbox|radio|switch|toggle/i.test(`${tag} ${at.element?.control ?? ""}`) ? "toggle" : "field";
  else if (at.event === "submit") kind = "submit";
  else if (/^drag|^drop/.test(at.event ?? "")) kind = "drag";
  else if (dialog) kind = "opens dialog";
  else if (DOWNLOAD.test(`${label} ${at.handler ?? ""}`)) kind = "download";
  else kind = at.inList ? "row button" : "button";
  return {
    id: a.fm.id,
    label,
    kind,
    leadsTo: {
      ...(to ? { screen: to.fm.id, screenTitle: to.fm.title } : {}),
      ...(dialog ? { dialog } : {}),
      ...(apis.length ? { api: apis.map((e) => e.fm.title) } : {}),
    },
    ...(at.condition ? { condition: at.condition } : {}),
    ...(a.fm.evidence.code[0] ? { code: a.fm.evidence.code[0] } : {}),
  };
}

/** The components a screen is drawn by: the ones its page renders (the screen's own component first). */
function rootsOf(page: KbNode, g: Graph): KbNode[] {
  return g.out(page.fm.id, "renders").filter((c) => c.fm.type === "Component");
}

/** The screen model of one screen (a Page). Undefined for anything else. */
export function screenModel(g: Graph, pageId: string, opts: { maxDepth?: number } = {}): ScreenModel | undefined {
  const page = g.byId.get(pageId);
  if (!page || page.fm.type !== "Page") return undefined;
  const maxDepth = opts.maxDepth ?? 4;
  const pagesOf = (c: KbNode) => {
    // the screens a component appears on: pages that render it, directly or through other components
    const seen = new Set<string>();
    const out = new Set<string>();
    const up = (id: string, depth: number) => {
      if (seen.has(id) || depth > 6) return;
      seen.add(id);
      for (const p of g.in(id, "renders")) {
        if (p.fm.type === "Page") out.add(p.fm.id);
        else up(p.fm.id, depth + 1);
      }
    };
    up(c.fm.id, 0);
    return out;
  };
  const actionsIn = (c: KbNode) =>
    g
      .in(c.fm.id, "part_of")
      .filter((a) => a.fm.type === "Interaction" && a.fm.status !== "deprecated")
      // in the order of the code; actions with no code line (seen only in the running app) after them
      .sort((a, b) => {
        const ca = a.fm.evidence.code[0];
        const cb = b.fm.evidence.code[0];
        return ca && cb ? ca.localeCompare(cb, undefined, { numeric: true }) : ca ? -1 : cb ? 1 : a.fm.id.localeCompare(b.fm.id);
      })
      .map((a) => actionOf(a, g));
  const regionOf = (c: KbNode, depth: number, path: Set<string>, root: boolean): Region => {
    const ui = (c.fm.attrs.ui ?? {}) as { headings?: string[] };
    const headings = ui.headings ?? [];
    // the screen's own component is named by the screen; a part by its first heading, or its component's name
    const name = root ? page.fm.title : (headings[0] ?? humanName(c.fm.title));
    const children = depth < maxDepth ? g.out(c.fm.id, "renders").filter((x) => x.fm.type === "Component" && !path.has(x.fm.id)) : [];
    const next = new Set([...path, c.fm.id]);
    return {
      id: `${page.fm.id}#${slug(c.fm.title)}`,
      name,
      component: c.fm.id,
      patterns: patternsOf(c, g),
      actions: actionsIn(c),
      regions: children.map((x) => regionOf(x, depth + 1, next, false)),
      alsoOn: [...pagesOf(c)].filter((p) => p !== page.fm.id).sort(),
      reads: g.out(c.fm.id, "calls").filter((e) => e.fm.type === "Endpoint").map((e) => e.fm.title),
      ...(c.fm.evidence.code[0] ? { code: c.fm.evidence.code[0] } : {}),
    };
  };
  const regions = rootsOf(page, g).map((c) => regionOf(c, 0, new Set([c.fm.id]), true));

  // ways in: the menu, the start screen, links on other screens, actions that open it
  const waysIn: WayIn[] = [];
  const route = typeof page.fm.attrs.route === "string" ? page.fm.attrs.route : undefined;
  if (route === "/") waysIn.push({ kind: "start screen", from: "the first screen" });
  for (const p of g.in(page.fm.id, "navigates_to")) {
    if (p.fm.type === "Page" && p.fm.attrs.shell) waysIn.push({ kind: "menu", from: "the menu", fromId: p.fm.id });
    else if (p.fm.type === "Page") waysIn.push({ kind: "link", from: p.fm.title, fromId: p.fm.id });
    else if (p.fm.type === "Interaction") {
      const host = [...pageHostsOf(p, g)];
      const label = ((p.fm.attrs.element as { label?: string } | undefined)?.label ?? p.fm.title).replace(/^link to .*/, "a row");
      waysIn.push({ kind: "action", from: `${label}${host.length ? ` on ${host.map((h) => g.byId.get(h)?.fm.title ?? h).join(", ")}` : ""}`, fromId: p.fm.id });
    }
  }
  // a screen that links to it through one of its actions needs no second, plain link line
  const viaAction = new Set(waysIn.filter((w) => w.kind === "action").flatMap((w) => [...pageHostsOf(g.byId.get(w.fromId!)!, g)]));
  for (let i = waysIn.length - 1; i >= 0; i--) if (waysIn[i]!.kind === "link" && viaAction.has(waysIn[i]!.fromId!)) waysIn.splice(i, 1);
  const all = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...all(r.regions)]);
  const conditions = [...new Set(all(regions).flatMap((r) => r.actions.map((a) => a.condition).filter((c): c is string => !!c)))];
  return {
    screen: page.fm.id,
    title: page.fm.title,
    ...(route ? { route } : {}),
    needsId: !!route && /:[a-z]/i.test(route),
    waysIn: uniqBy(waysIn, (w) => `${w.kind}|${w.from}`),
    regions,
    roles: g.out(page.fm.id, "guarded_by").map((r) => r.fm.title),
    conditions,
    ...(page.fm.attrs.shell ? { leadsTo: g.out(page.fm.id, "navigates_to").map((p) => ({ id: p.fm.id, title: p.fm.title })) } : {}),
  };
}

/** The screens an action is on: its component's pages. */
function pageHostsOf(a: KbNode, g: Graph): Set<string> {
  const out = new Set<string>();
  const seen = new Set<string>();
  const up = (id: string, depth: number) => {
    if (seen.has(id) || depth > 6) return;
    seen.add(id);
    for (const p of g.in(id, "renders")) {
      if (p.fm.type === "Page") out.add(p.fm.id);
      else up(p.fm.id, depth + 1);
    }
  };
  for (const c of g.out(a.fm.id, "part_of").filter((x) => x.fm.type === "Component")) up(c.fm.id, 0);
  return out;
}

function uniqBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}

/** Every screen of the app (pages with a route, and the menu and header), in route order. */
export function screens(g: Graph): KbNode[] {
  return g.nodes
    .filter((n) => n.fm.type === "Page" && n.fm.status !== "deprecated" && (typeof n.fm.attrs.route === "string" || n.fm.attrs.shell))
    .sort((a, b) => (a.fm.attrs.shell ? -1 : b.fm.attrs.shell ? 1 : String(a.fm.attrs.route).localeCompare(String(b.fm.attrs.route))));
}

/**
 * The screen model as markdown: ways in, then each region (nested), its patterns and actions. Developer view adds
 * the component and code lines; the business view leaves out routes, code and APIs.
 */
export function screenMarkdown(m: ScreenModel, opts: { view?: "business" | "developer"; link?: (id: string) => string } = {}): string {
  const dev = opts.view === "developer";
  const link = opts.link ?? ((id: string) => id);
  const out: string[] = [];
  if (m.leadsTo) {
    out.push(`On most screens. **Leads to:** ${m.leadsTo.map((p) => link(p.id)).join(", ") || "nothing found"}.`);
    return out.join("\n");
  }
  const ways = m.waysIn.map((w) => (w.kind === "menu" ? "the menu" : w.kind === "start screen" ? "it is the first screen" : w.from));
  out.push(`**Ways in:** ${ways.length ? ways.join("; ") : m.needsId ? "from a list or a link (it needs an id); no link to it was found" : "none found in the code"}.`);
  if (dev && m.route) out.push(`**Route:** \`${m.route}\``);
  if (m.roles.length) out.push(`**Opened by:** ${m.roles.join(", ")}.`);
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const region = (r: Region, depth: number) => {
    const head = `${"#".repeat(Math.min(3 + depth, 6))} ${r.name}`;
    out.push("", head, "");
    const bits = [r.patterns.length ? `Built as: ${r.patterns.map((p) => p.label).join(", ")}.` : "", r.alsoOn.length ? `Also on: ${r.alsoOn.map(link).join(", ")}.` : ""].filter(Boolean);
    if (dev) bits.push(`Component: ${link(r.component)}${r.code ? ` (\`${r.code}\`)` : ""}.`, r.reads.length ? `Reads: ${r.reads.map((x) => `\`${x}\``).join(", ")}.` : "");
    if (bits.filter(Boolean).length) out.push(bits.filter(Boolean).join(" "));
    if (r.actions.length) {
      out.push("", dev ? "| Action | Kind | Leads to | Shown when | Code |" : "| Action | Kind | Leads to | Shown when |", dev ? "|---|---|---|---|---|" : "|---|---|---|---|");
      for (const a of r.actions) {
        const leads = [a.leadsTo.screenTitle ? `screen ${a.leadsTo.screenTitle}` : "", a.leadsTo.dialog ? `dialog ${a.leadsTo.dialog}` : "", dev && a.leadsTo.api ? a.leadsTo.api.map((x) => `\`${x}\``).join(", ") : !dev && a.leadsTo.api && !a.leadsTo.screenTitle ? "the system" : ""].filter(Boolean).join("; ");
        const cells = [esc(a.label), a.kind, esc(leads || "—"), a.condition ? (dev ? `\`${esc(a.condition)}\`` : "on a condition") : "always"];
        if (dev) cells.push(a.code ? `\`${a.code}\`` : "");
        out.push(`| ${cells.join(" | ")} |`);
      }
    }
    for (const c of r.regions) region(c, depth + 1);
  };
  for (const r of m.regions) region(r, 0);
  if (!m.regions.length) out.push("", "_No component of this screen was found in the code (it was seen only in the running app)._");
  return out.join("\n");
}
