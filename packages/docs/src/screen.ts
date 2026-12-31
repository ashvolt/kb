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

/** Where screens keep their names in business words and people's changes: kb/_screens/. */
export const SCREEN_DIR = "_screens";

/** Names a model gave (kb/_screens/names.json), by screen: the screen's own (key "screen") and each part's. */
export type ScreenNames = Record<string, { hash?: string; names: Record<string, string> }>;

/** What people changed on a screen (kb/_screens/<PAGE>.json). Always wins over the code and the model. */
export interface ScreenEdits {
  /** New names, by part id, or "screen" for the screen's own. */
  rename?: Record<string, string>;
  /** The owner a person set for a part: a capability id, a feature id, or "navigation". */
  owner?: Record<string, string>;
  /** Parts a person confirmed are right (name, owner and where they start and end). */
  confirmed?: Record<string, { by?: string; at?: string }>;
}

export interface ScreenData {
  names: ScreenNames;
  edits: Record<string, ScreenEdits>;
}

/** Who a part belongs to. */
export interface Owner {
  /** capability: one capability; feature: one feature, no capability yet; shared: several (an owner per action);
   * navigation: the menu, header and other ways around; unknown: nothing in the code says. */
  kind: "capability" | "feature" | "shared" | "navigation" | "unknown";
  ids: string[];
  titles: string[];
  /** code: worked out from the code (action, API, feature, capability); person: set in the studio. */
  source: "code" | "person";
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
  /** Times recordings (and walks) did it, and times tests did. */
  seen: number;
  tested: number;
  /** The feature it belongs to, and that feature's capability (from the code). */
  feature?: { id: string; title: string };
  capability?: { id: string; title: string };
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
  /** Times its actions were done in recordings, and in tests. */
  seen: number;
  tested: number;
  /** How the running app showed it when people used it: "dialog Send document", "tab Signers" (the app's words, masked). */
  seenAs: string[];
  owner: Owner;
  /** Where the name comes from: the code (heading or component), the model, or a person. */
  named: "code" | "model" | "person";
  confirmed?: { by?: string; at?: string };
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
  /** In business words (the model's or a person's); the title when none. */
  name: string;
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
  /** What recordings and tests showed on this screen. */
  runs: ScreenRuns;
  /** Its parts belong to more than one capability (a dashboard): each part says whose it is. */
  hub: boolean;
  /** The capabilities (or features, when there is no capability yet) its parts belong to. */
  owners: { id: string; title: string }[];
}

export interface ScreenRuns {
  /** Recordings and walks that used this screen, and tests. */
  recordings: number;
  tests: number;
  /** Actions people did here that the code scan did not find, by where on the screen. */
  recordedOnly: { label: string; kind: string; where: string; times: number }[];
  /** Tabs and stepper steps in the order people went through them. */
  tabs: string[];
  steps: string[];
  /** The ways people went through this screen: the actions in order, the most common first (the start of variants). */
  paths: { actions: string[]; runs: number }[];
}

interface RunStep {
  kind: string;
  text: string;
  page?: string;
  interaction?: string;
  unmatched?: true;
  within?: { kind: string; name?: string }[];
}

const RUN_SOURCES = new Set(["recording", "trace", "har"]);
const TEST_SOURCES = new Set(["playwright", "cypress"]);
const ACTION_STEP = /^(click|dblclick|submit|fill|select|check|press)$/;
const whereOf = (w: { kind: string; name?: string }[] | undefined) =>
  (w ?? []).filter((x) => x.kind !== "header" || x.name).map((x) => (x.name ? `${WITHIN_WORD[x.kind] ?? x.kind} ${x.name}` : (WITHIN_WORD[x.kind] ?? x.kind))).join(" › ");
const WITHIN_WORD: Record<string, string> = { dialog: "dialog", tab: "tab", step: "step", form: "form", nav: "menu", header: "header", side: "side panel", part: "part" };
const quotedOf = (t: string) => t.match(/“([^”]*)”/)?.[1];

/** What the recordings and tests of the KB showed on one screen. */
function runsOn(g: Graph, pageId: string, actionIds: Set<string>) {
  const seen = new Map<string, number>();
  const tested = new Map<string, number>();
  const seenAs = new Map<string, Set<string>>();
  const recordedOnly = new Map<string, { label: string; kind: string; where: string; times: number }>();
  const tabs: string[] = [];
  const steps: string[] = [];
  const paths = new Map<string, { actions: string[]; runs: number }>();
  let recordings = 0;
  let tests = 0;
  for (const fl of g.select("UserFlow")) {
    const src = String(fl.fm.attrs.source ?? "");
    const isRun = RUN_SOURCES.has(src);
    const isTest = TEST_SOURCES.has(src);
    if (!isRun && !isTest) continue;
    const all = (Array.isArray(fl.fm.attrs.steps) ? fl.fm.attrs.steps : []) as RunStep[];
    const here = all.filter((s) => ACTION_STEP.test(s.kind) && (s.page === pageId || (s.interaction && actionIds.has(s.interaction))));
    if (!here.length) continue;
    if (isRun) recordings++;
    else tests++;
    const count = isRun ? seen : tested;
    const path: string[] = [];
    for (const s of here) {
      const label = quotedOf(s.text) ?? s.text;
      if (s.interaction && actionIds.has(s.interaction)) {
        count.set(s.interaction, (count.get(s.interaction) ?? 0) + 1);
        const w = whereOf(s.within);
        if (w) seenAs.set(s.interaction, (seenAs.get(s.interaction) ?? new Set()).add(w));
      } else if (isRun && (s.unmatched || !s.interaction)) {
        const where = whereOf(s.within) || "the screen";
        const key = `${where}|${label}`;
        const had = recordedOnly.get(key);
        if (had) had.times++;
        else recordedOnly.set(key, { label, kind: s.kind, where, times: 1 });
      }
      for (const w of s.within ?? []) {
        if (w.kind === "tab" && w.name && !tabs.includes(w.name)) tabs.push(w.name);
        if (w.kind === "step" && w.name && !steps.includes(w.name)) steps.push(w.name);
      }
      if (path[path.length - 1] !== label) path.push(label);
    }
    if (isRun && path.length) {
      const key = path.join(" > ");
      const had = paths.get(key);
      if (had) had.runs++;
      else paths.set(key, { actions: path, runs: 1 });
    }
  }
  return {
    seen,
    tested,
    seenAs,
    runs: {
      recordings,
      tests,
      recordedOnly: [...recordedOnly.values()].sort((a, b) => b.times - a.times),
      tabs,
      steps,
      paths: [...paths.values()].sort((a, b) => b.runs - a.runs).slice(0, 5),
    } satisfies ScreenRuns,
  };
}

const slug = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** "OrderTable" -> "Order table". */
export const humanName = (name: string) => {
  const s = name.replace(/(Component|Container|View|Section)$/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : name;
};

const ownerWords = (o: Owner) =>
  o.kind === "capability" || o.kind === "feature"
    ? `Belongs to ${o.titles[0]}${o.source === "person" ? " (set by a person)" : ""}.`
    : o.kind === "shared"
      ? `Shared by ${o.titles.join(", ")}: each action says whose.`
      : o.kind === "navigation"
        ? "Navigation (the way around, no capability)."
        : "Owner not known yet.";

const seenWords = (a: { seen: number; tested: number }) =>
  [a.seen ? `${a.seen} ${a.seen === 1 ? "time" : "times"}` : "", a.tested ? `tested ${a.tested}` : ""].filter(Boolean).join(", ") || "not yet";

const DOWNLOAD = /\b(export|download|csv|pdf|xlsx?|print)\b/i;

/** An action's label for a business reader: a link the code names by its route ("link to /orders/:id") is named by where it leads. */
/**
 * A step people took, in business words: a code selector (`#status`, `[name=email]`) becomes the words of
 * its name, a link to a route becomes "open a screen", and a step with no readable name (a masked value, a
 * bare number) says so.
 */
export function plainStep(label: string): string {
  const words = (sel: string) => {
    const last = sel.trim().split(/[\s>+~]+/).pop() ?? sel;
    const named = last.match(/\[(?:name|aria-label|placeholder|data-testid|data-test|title)\s*[*^$]?=\s*["']?([^"'\]]+)/)?.[1];
    const raw = named ?? last.replace(/^[#.]/, "").split(/[#.:[(]/)[0] ?? "";
    return raw.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase().trim() || "an unnamed field";
  };
  const s = label
    .replace(/`([^`]+)`/g, (_m, sel: string) => words(sel))
    .replace(/\blink to \/\S*/g, "open a screen")
    .replace(/\s+/g, " ")
    .trim();
  return /[a-z]{2}/i.test(s) ? s : "an item with no name on screen";
}

export const businessLabel = (a: ScreenAction) => (/^link to \//.test(a.label) ? (a.leadsTo.screenTitle ? `Open ${a.leadsTo.screenTitle}` : "A link") : a.label);

export function actionOf(a: KbNode, g: Graph): ScreenAction {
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
    seen: 0,
    tested: 0,
  };
}

/** The components a screen is drawn by: the ones its page renders (the screen's own component first). */
function rootsOf(page: KbNode, g: Graph): KbNode[] {
  return g.out(page.fm.id, "renders").filter((c) => c.fm.type === "Component");
}

/** The screen model of one screen (a Page). Undefined for anything else. */
export function screenModel(g: Graph, pageId: string, opts: { maxDepth?: number; data?: ScreenData } = {}): ScreenModel | undefined {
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
      seen: 0,
      tested: 0,
      seenAs: [],
      owner: { kind: "unknown", ids: [], titles: [], source: "code" },
      named: "code",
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
  // what recordings and tests did here: counts on each action and part, and how the app showed each part
  const r = runsOn(g, page.fm.id, new Set(all(regions).flatMap((x) => x.actions.map((a) => a.id))));
  for (const reg of all(regions)) {
    const as = new Set<string>();
    for (const a of reg.actions) {
      a.seen = r.seen.get(a.id) ?? 0;
      a.tested = r.tested.get(a.id) ?? 0;
      reg.seen += a.seen;
      reg.tested += a.tested;
      for (const w of r.seenAs.get(a.id) ?? []) as.add(w);
    }
    reg.seenAs = [...as];
  }
  // owners: each action's feature and capability, then each part from its actions, what it reads and its parts
  const own = ownersOf(g);
  for (const reg of all(regions))
    for (const a of reg.actions) {
      const o = own.ofAction(a.id);
      if (o.feature) a.feature = o.feature;
      if (o.capability) a.capability = o.capability;
    }
  const edits = opts.data?.edits[page.fm.id] ?? {};
  const named = opts.data?.names[page.fm.id]?.names ?? {};
  const decide = (reg: Region): { caps: Map<string, string>; feats: Map<string, string> } => {
    const caps = new Map<string, string>();
    const feats = new Map<string, string>();
    for (const a of reg.actions) {
      if (a.capability) caps.set(a.capability.id, a.capability.title);
      if (a.feature) feats.set(a.feature.id, a.feature.title);
    }
    const comp = g.byId.get(reg.component);
    for (const e of comp ? g.out(comp.fm.id, "calls") : []) {
      const o = own.ofNode(e.fm.id);
      if (o.capability) caps.set(o.capability.id, o.capability.title);
      if (o.feature) feats.set(o.feature.id, o.feature.title);
    }
    if (comp) {
      const o = own.ofNode(comp.fm.id);
      if (o.capability) caps.set(o.capability.id, o.capability.title);
      if (o.feature) feats.set(o.feature.id, o.feature.title);
    }
    for (const c of reg.regions) {
      const k = decide(c);
      for (const [id, t] of k.caps) caps.set(id, t);
      for (const [id, t] of k.feats) feats.set(id, t);
    }
    const set = edits.owner?.[reg.id];
    if (set) {
      const n = set === "navigation" ? undefined : g.byId.get(set);
      reg.owner = set === "navigation" ? { kind: "navigation", ids: [], titles: [], source: "person" } : { kind: n?.fm.type === "Capability" ? "capability" : "feature", ids: [set], titles: [n?.fm.title ?? set], source: "person" };
    } else if (caps.size === 1) reg.owner = { kind: "capability", ids: [...caps.keys()], titles: [...caps.values()], source: "code" };
    else if (caps.size > 1) reg.owner = { kind: "shared", ids: [...caps.keys()], titles: [...caps.values()], source: "code" };
    else if (feats.size === 1) reg.owner = { kind: "feature", ids: [...feats.keys()], titles: [...feats.values()], source: "code" };
    else if (feats.size > 1) reg.owner = { kind: "shared", ids: [...feats.keys()], titles: [...feats.values()], source: "code" };
    else if (reg.patterns.some((p) => p.key === "nav") || page.fm.attrs.shell) reg.owner = { kind: "navigation", ids: [], titles: [], source: "code" };
    // names: a person's, then the model's, then the code's
    if (edits.rename?.[reg.id]) (reg.name = edits.rename[reg.id]!), (reg.named = "person");
    else if (named[reg.id]) (reg.name = named[reg.id]!), (reg.named = "model");
    if (edits.confirmed?.[reg.id]) reg.confirmed = edits.confirmed[reg.id];
    return { caps, feats };
  };
  const top = regions.map(decide);
  const capsAll = new Map<string, string>();
  const featsAll = new Map<string, string>();
  for (const k of top) {
    for (const [id, t] of k.caps) capsAll.set(id, t);
    for (const [id, t] of k.feats) featsAll.set(id, t);
  }
  // a hub: its parts (the screen's own component's parts) belong to more than one capability or feature
  const partOwners = new Set(regions.flatMap((r) => r.regions).flatMap((r) => (r.owner.kind === "capability" || r.owner.kind === "feature" ? r.owner.ids : r.owner.kind === "shared" ? r.owner.ids : [])));
  const hub = partOwners.size > 1;
  const owners = capsAll.size ? [...capsAll].map(([id, title]) => ({ id, title })) : [...featsAll].map(([id, title]) => ({ id, title }));
  const name = edits.rename?.screen ?? named.screen ?? page.fm.title;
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
    runs: r.runs,
    name,
    hub,
    owners,
  };
}

/**
 * Whose each action and code page is: the feature it implements (the API it calls, its component, or the screen
 * it opens), and the capability that feature realizes. The first that says wins, in that order: the API is the
 * most precise (one screen's component can serve several features).
 */
export function ownersOf(g: Graph) {
  const featureOf = (id: string): KbNode | undefined => g.out(id, "implements").find((f) => f.fm.type === "Feature" && f.fm.status !== "deprecated");
  const capOf = (f: KbNode | undefined) => (f ? g.out(f.fm.id, "realizes").find((c) => c.fm.type === "Capability" && c.fm.status !== "deprecated") : undefined);
  const pair = (f: KbNode | undefined) => {
    const c = capOf(f);
    return { ...(f ? { feature: { id: f.fm.id, title: f.fm.title } } : {}), ...(c ? { capability: { id: c.fm.id, title: c.fm.title } } : {}) };
  };
  return {
    ofNode: (id: string) => pair(featureOf(id)),
    ofAction: (id: string) => {
      const a = g.byId.get(id);
      if (!a) return {};
      const direct = featureOf(id);
      if (direct) return pair(direct);
      for (const e of g.out(id, "calls")) {
        const f = featureOf(e.fm.id);
        if (f) return pair(f);
      }
      for (const c of g.out(id, "part_of").filter((x) => x.fm.type === "Component")) {
        const f = featureOf(c.fm.id);
        if (f) return pair(f);
      }
      for (const p of g.out(id, "navigates_to")) {
        const f = featureOf(p.fm.id);
        if (f) return pair(f);
      }
      return {};
    },
  };
}

/** The screens an action is on: its component's pages. */
export function pageHostsOf(a: KbNode, g: Graph): Set<string> {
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
  const flat = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...flat(r.regions)]);
  // no part with a known owner: said once for the screen, not on every part
  const known = flat(m.regions).some((r) => r.owner.kind !== "unknown");
  if (!known && m.regions.length) out.push("**Belongs to:** not known yet. No feature in the KB is tied to this screen's code: group the code into features first.");
  else if (!m.hub && m.owners.length) out.push(`**Belongs to:** ${m.owners.map((o) => o.title).join(", ")}.`);
  if (m.hub) out.push(`**A hub:** its parts belong to ${m.owners.map((o) => o.title).join(", ")}; each part says whose it is.`);
  const ways = m.waysIn.map((w) => (w.kind === "menu" ? "the menu" : w.kind === "start screen" ? "it is the first screen" : w.from));
  out.push(`**Ways in:** ${ways.length ? ways.join("; ") : m.needsId ? "from a list or a link (it needs an id); no link to it was found" : "none found in the code"}.`);
  if (dev && m.route) out.push(`**Route:** \`${m.route}\``);
  if (m.roles.length) out.push(`**Opened by:** ${m.roles.join(", ")}.`);
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const region = (r: Region, depth: number) => {
    const head = `${"#".repeat(Math.min(3 + depth, 6))} ${r.name}`;
    out.push("", head);
    const bits = [r.patterns.length ? `Built as: ${r.patterns.map((p) => p.label).join(", ")}.` : "", r.alsoOn.length ? `Also on: ${r.alsoOn.map(link).join(", ")}.` : ""].filter(Boolean);
    if (known) bits.unshift(ownerWords(r.owner));
    if (r.seenAs.length) bits.push(`In the running app: ${r.seenAs.join("; ")}.`);
    if (dev) bits.push(`Component: ${link(r.component)}${r.code ? ` (\`${r.code}\`)` : ""}.`, r.reads.length ? `Reads: ${r.reads.map((x) => `\`${x}\``).join(", ")}.` : "");
    if (bits.filter(Boolean).length) out.push("", bits.filter(Boolean).join(" "));
    if (r.actions.length) {
      const shared = r.owner.kind === "shared";
      const cols = ["Action", "Kind", "Leads to", "Shown when", "Seen", ...(shared ? ["Belongs to"] : []), ...(dev ? ["Code"] : [])];
      out.push("", `| ${cols.join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`);
      for (const a of r.actions) {
        const leads = [a.leadsTo.screenTitle ? `screen ${a.leadsTo.screenTitle}` : "", a.leadsTo.dialog ? `dialog ${a.leadsTo.dialog}` : "", dev && a.leadsTo.api ? a.leadsTo.api.map((x) => `\`${x}\``).join(", ") : !dev && a.leadsTo.api && !a.leadsTo.screenTitle ? "the system" : ""].filter(Boolean).join("; ");
        const name = dev ? a.label : businessLabel(a);
        const cells = [esc(name), a.kind, esc(leads || "—"), a.condition ? (dev ? `\`${esc(a.condition)}\`` : "on a condition") : "always", seenWords(a)];
        if (shared) cells.push(esc(a.capability?.title ?? a.feature?.title ?? "not known"));
        if (dev) cells.push(a.code ? `\`${a.code}\`` : "");
        out.push(`| ${cells.join(" | ")} |`);
      }
    }
    for (const c of r.regions) region(c, depth + 1);
  };
  for (const r of m.regions) region(r, 0);
  if (!m.regions.length) out.push("", "_No component of this screen was found in the code (it was seen only in the running app)._");
  const runs = m.runs;
  if (runs.recordedOnly.length) {
    out.push("", "**Done here in recordings, not found in the code:**", "", "| Action | Where | Times |", "|---|---|---|");
    for (const x of runs.recordedOnly) out.push(`| ${esc(dev ? x.label : plainStep(x.label))} | ${esc(x.where)} | ${x.times} |`);
  }
  if (runs.tabs.length) out.push("", `**Tabs, in the order people used them:** ${runs.tabs.join(", ")}.`);
  if (runs.steps.length) out.push("", `**Steps, in the order people went through them:** ${runs.steps.map((s, i) => `${i + 1}. ${s}`).join("; ")}.`);
  if (runs.paths.length > 1 || (runs.paths[0] && runs.paths[0].actions.length > 1)) {
    out.push("", "**How people went through it** (each different way is a possible variant):", "");
    for (const p of runs.paths) out.push(`- ${p.actions.map((a) => esc(dev ? a : plainStep(a))).join(" › ")} (${p.runs === 1 ? "1 recording" : `${p.runs} recordings`})`);
  }
  if (!runs.recordings && !runs.tests && m.regions.length) out.push("", "_Not recorded yet: the parts and actions above come from the code only._");
  return out.join("\n");
}
