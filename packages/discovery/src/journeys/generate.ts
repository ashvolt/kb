/**
 * `kbx journeys generate`: Playwright tests for the workflows that change data (stage 2 of the recorder
 * design). For each feature, a model gets what the KB knows (its pages and routes, the actions on them
 * with labels, form fields and their checks and messages, the APIs they call, acceptance criteria and
 * rules) and answers with a test *plan* in JSON. kbx checks every locator, route, API and text in the
 * plan against those facts, then writes the test itself, so a test can only use what the KB has seen.
 *
 * Files go to `e2e/kbx/<feature>.spec.ts` with a stamp. A file someone edited is never written over;
 * one whose facts did not change is not asked for again.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheId, concurrencyOf, mapPool, type LlmProvider } from "@kbx/llm";
import type { KbNode } from "@kbx/spec";
import { matchRoute, templateRegex, type Routable } from "../runtime/routes.js";
import { normLabel } from "./steps.js";

export const JOURNEY_PROMPT_VERSION = "journeys-1";
/** How plans become code. In the stamp too: a rendering change rewrites unedited files from the saved plans. */
export const JOURNEY_RENDER_VERSION = "render-5";

// ---------------------------------------------------------------- facts

export interface JourneyFacts {
  feature: KbNode;
  /** The facts as the model reads them. */
  text: string;
  labels: Set<string>;
  controls: Set<string>;
  testIds: Set<string>;
  /** Labels of fields (typed into, never clicked as a button or link). */
  fields: Set<string>;
  /** The role an element's tag gives it (button, link), by label: only for elements the code shows. */
  roles: Map<string, string>;
  /** Texts a test may expect to see: messages, labels, page titles and headings. */
  texts: Set<string>;
  pages: Routable[];
  /** Every page route in the KB: where an action may lead (expectUrl). */
  routes: Routable[];
  endpoints: Routable[];
  /** AC and rule ids a test may say it covers. */
  covers: Set<string>;
  /** Which elements each page shows (by route template; keys from `elementKey`): a test must be on the page to use one. */
  placed?: Map<string, Set<string>>;
  /** Where clicking an element leads (route templates): from the code's navigation and from recorded walk-throughs. */
  leads?: Map<string, Set<string>>;
  /** Where a click on a page's data rows leads (a table of documents opens one). */
  rows?: Map<string, Set<string>>;
  /** The label each lead was written with, by key: to name the click in a refusal. */
  names?: Map<string, string>;
  /** Elements whose click opens a dialog, by key: the dialog's name. */
  opens?: Map<string, string>;
  /** The buttons in each dialog and the APIs they call. */
  dialogs?: Map<string, { label: string; role: string; calls: Routable[] }[]>;
}

/** The key a page's element is known by: its label (role name, label or text alike), form control or test id. */
export function elementKey(l: unknown): string | undefined {
  const x = (l ?? {}) as Record<string, unknown>;
  if (typeof x.testId === "string") return `t:${x.testId}`;
  if (typeof x.control === "string") return `c:${x.control}`;
  const name = x.name ?? x.label ?? x.text ?? x.clickable;
  return typeof name === "string" ? `l:${normLabel(name)}` : undefined;
}

type Rule = { field: string; rule: string; value?: string; message?: string };
type Reaction = { kind: string; text: string; branch: string };

const words = (s: string) => s.replace(/\s+/g, " ").trim();

/** What the KB knows about a feature's screens, or undefined when it has none (nothing to test). */
export function journeyFacts(nodes: KbNode[], feature: KbNode): JourneyFacts | undefined {
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const live = (n?: KbNode): n is KbNode => !!n && n.fm.status !== "deprecated" && n.fm.status !== "stale";
  const fid = feature.fm.id;
  const implementing = nodes.filter((n) => live(n) && (n.fm.type === "Page" || n.fm.type === "Component") && (n.fm.edges.implements ?? []).includes(fid));
  // pages that show an implementing component (renders, transitively)
  const rendersOf = new Map<string, string[]>();
  for (const n of nodes) for (const c of n.fm.edges.renders ?? []) rendersOf.set(c, [...(rendersOf.get(c) ?? []), n.fm.id]);
  // endpoints of the feature: the screens whose actions call them show it too
  const featApis = new Set(nodes.filter((n) => live(n) && n.fm.type === "Endpoint" && (n.fm.edges.implements ?? []).includes(fid)).map((n) => n.fm.id));
  const seeds = [
    ...implementing.map((n) => n.fm.id),
    ...nodes.filter((n) => live(n) && n.fm.type === "Interaction" && (n.fm.edges.calls ?? []).some((e) => featApis.has(e))).flatMap((n) => n.fm.edges.part_of ?? []),
  ];
  // recorded runs (kbx record, traces, test runs) that reached the feature's screens or called its APIs
  const flows = recordedFlows(nodes, featApis);
  const pageIds = new Set<string>(flows.flatMap((fl) => fl.apiPages));
  for (const seed of seeds) {
    const stack = [seed];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      if (byId.get(id)?.fm.type === "Page") pageIds.add(id);
      stack.push(...(rendersOf.get(id) ?? []));
    }
  }
  const pages = [...pageIds].map((id) => byId.get(id)).filter(live).filter((p) => typeof p.fm.attrs.route === "string");
  if (!pages.length) return undefined;
  const mine = new Set(pages.map((p) => p.fm.id));
  // walks a person (or a test) did first; the autopilot's walks only when there is nothing else
  const reaching = flows.filter((fl) => fl.pages.some((id) => mine.has(id)));
  const walks = [...reaching.filter((fl) => !fl.auto), ...reaching.filter((fl) => fl.auto)].slice(0, 2);
  // the pages a walk passes on its way in (before the feature's first screen) are where a test can start
  const hasId = (id: string) => /[:*{]/.test(String(byId.get(id)?.fm.attrs.route ?? ""));
  for (const w of walks) {
    // only needed when the first screen of the feature the walk reaches has an id in its route
    const first = w.pages.find((id) => mine.has(id));
    if (!first || !hasId(first)) continue;
    for (const id of w.pages) {
      if (mine.has(id)) break;
      const pg = byId.get(id);
      if (live(pg) && typeof pg.fm.attrs.route === "string") mine.add(id), pages.push(pg);
    }
  }

  const shown = (page: KbNode) => {
    const set = new Set([page.fm.id]);
    const stack = [page.fm.id];
    while (stack.length) for (const c of byId.get(stack.pop()!)?.fm.edges.renders ?? []) if (!set.has(c)) set.add(c), stack.push(c);
    return set;
  };
  const f: JourneyFacts = { feature, text: "", labels: new Set(), controls: new Set(), testIds: new Set(), texts: new Set(), fields: new Set(), roles: new Map(), pages: [], endpoints: [], covers: new Set(),
    routes: nodes.filter((n) => live(n) && n.fm.type === "Page" && typeof n.fm.attrs.route === "string").map((n) => ({ id: n.fm.id, template: n.fm.attrs.route as string })),
  };
  const addText = (s?: string) => s && f.texts.add(normLabel(s));
  // an action inside a dialog component (Dialog, Modal, Drawer): shown only once something opens it
  const inDialog = (a: KbNode) => (a.fm.edges.part_of ?? []).map((id) => byId.get(id)).find((c) => c?.fm.type === "Component" && /(Dialog|Modal|Drawer|Popup|Sheet)$/.test(c.fm.title))?.fm.title;
  f.placed = new Map();
  f.leads = new Map();
  f.rows = new Map();
  f.names = new Map();
  f.opens = new Map();
  f.dialogs = new Map();
  const add = (m: Map<string, Set<string>>, k: string, v: string) => m.set(k, (m.get(k) ?? new Set()).add(v));
  // a route the code builds (/documents/${id}/recipients) or a recorded one, as the page's template
  const templateOf = (to: string) => matchRoute(to.replace(/\$\{[^}]*\}/g, ":param").replace(/[?#].*$/, "") || "/", f.routes)?.template;
  const lines: string[] = [`Feature: ${feature.fm.title} (${fid})`];
  const summary = feature.body.match(/<!-- kbx:auto:summary -->\n([\s\S]*?)<!-- \/kbx:auto:summary -->/)?.[1]?.trim();
  if (summary && !/^_Not summarised/.test(summary)) lines.push(`Summary: ${words(summary)}`);

  for (const p of pages.sort((a, b) => a.fm.id.localeCompare(b.fm.id))) {
    const route = p.fm.attrs.route as string;
    f.pages.push({ id: p.fm.id, template: route });
    addText(p.fm.title);
    lines.push("", `Page "${p.fm.title}" at route ${route}${/[:*{]/.test(route) ? " (needs an id: only reachable by following a link or after creating something)" : ""}`);
    const here = shown(p);
    const acts = nodes.filter((n) => live(n) && n.fm.type === "Interaction" && (n.fm.edges.part_of ?? []).some((x) => here.has(x))).sort((a, b) => a.fm.id.localeCompare(b.fm.id));
    // the dialogs this page's actions open: one alone names the dialog its buttons sit in
    const opened = [...new Set(acts.flatMap((a) => ((a.fm.attrs.reactions ?? []) as Reaction[]).filter((r) => r.kind === "open").map((r) => r.text)))];
    for (const a of acts) {
      const el = (a.fm.attrs.element ?? {}) as { label?: string; control?: string; tag?: string; testId?: string };
      // an action a test cannot find (no label, control or test id) and that shows nothing is noise
      if (!el.label && !el.control && !el.testId && !(a.fm.edges.calls ?? []).length && !((a.fm.attrs.validations ?? []) as unknown[]).length && !((a.fm.attrs.reactions ?? []) as unknown[]).length) continue;
      if (el.label) f.labels.add(normLabel(el.label)), addText(el.label);
      const keys = [el.label && `l:${normLabel(el.label)}`, el.control && `c:${el.control}`, el.testId && `t:${el.testId}`].filter((k): k is string => !!k);
      for (const k of keys) add(f.placed, route, k);
      const goes = [
        ...((a.fm.attrs.reactions ?? []) as Reaction[]).filter((r) => r.kind === "navigate").map((r) => templateOf(r.text)),
        ...(a.fm.edges.navigates_to ?? []).map((id) => byId.get(id)?.fm.attrs.route as string | undefined),
      ].filter((r): r is string => !!r);
      for (const g of goes) for (const k of keys) add(f.leads, k, g);
      if (el.label) f.names.set(`l:${normLabel(el.label)}`, el.label);
      const opensIt = ((a.fm.attrs.reactions ?? []) as Reaction[]).find((r) => r.kind === "open");
      if (opensIt) for (const k of keys) f.opens.set(k, opensIt.text);
      const dialog = inDialog(a) && (opened.length === 1 ? opened[0]! : inDialog(a)!);
      if (dialog && el.label) {
        const calls = (a.fm.edges.calls ?? []).map((e) => byId.get(e)).filter(live).filter((e) => typeof e.fm.attrs.path === "string").map((e) => ({ id: e.fm.id, template: e.fm.attrs.path as string, method: String(e.fm.attrs.method ?? "").toUpperCase() || undefined }));
        f.dialogs.set(dialog, [...(f.dialogs.get(dialog) ?? []), { label: el.label, role: (el.tag && roleOfTag(el.tag)) || "button", calls }]);
      }
      const role = el.label && el.tag ? roleOfTag(el.tag) : undefined;
      if (role) f.roles.set(normLabel(el.label!), role);
      if (el.control) f.controls.add(el.control);
      if (el.testId) f.testIds.add(el.testId);
      const calls = (a.fm.edges.calls ?? []).map((e) => byId.get(e)).filter(live);
      for (const e of calls) if (typeof e.fm.attrs.path === "string") f.endpoints.push({ id: e.fm.id, template: e.fm.attrs.path, method: String(e.fm.attrs.method ?? "").toUpperCase() || undefined });
      // an element whose text is data (a table row showing a document's title): the model must click it by the text a
      // recorded walk-through shows, never by its tag as a role
      const dataEl = !el.label && !el.control && !el.testId && /^(tr|td|li|div|span|article|section|Row|Card)$/.test(el.tag ?? "");
      if (dataEl) for (const g of goes) add(f.rows, route, g);
      const parts = [
        dataEl
          ? `- action on a ${el.tag === "tr" || el.tag === "Row" ? "table row" : `<${el.tag}>`} whose text is data (click, as {"click":{"text":"<the text a recorded walk-through clicked>"}})`
          : `- action ${el.label ? `"${el.label}"` : el.control ? `on field ${el.control}` : `on <${el.tag ?? "element"}>`} (${el.tag ?? "element"}, ${a.fm.attrs.event ?? "click"})${inDialog(a) ? `, in the dialog ${opened.length === 1 ? `"${opened[0]}"` : inDialog(a)}` : ""}`,
      ];
      if (el.control) parts.push(`form control "${el.control}"`);
      if (el.testId) parts.push(`test id "${el.testId}"`);
      if (calls.length) parts.push(`calls ${calls.map((e) => `${String(e.fm.attrs.method ?? "").toUpperCase()} ${e.fm.attrs.path}`).join(", ")}`);
      lines.push(parts.join("; "));
      for (const v of (a.fm.attrs.validations ?? []) as Rule[]) {
        f.controls.add(v.field);
        addText(v.message);
        lines.push(`  - checks field "${v.field}": ${v.rule}${v.value !== undefined ? ` ${v.value}` : ""}${v.message ? `; shows "${v.message}"` : ""}`);
      }
      for (const r of (a.fm.attrs.reactions ?? []) as Reaction[]) {
        if (r.kind === "message" && !/[()[\]]|\bthis\.|=>/.test(r.text)) addText(r.text);
        lines.push(`  - on ${r.branch}: ${r.kind === "navigate" ? `goes to ${r.text}` : r.kind === "message" ? `shows "${r.text}"` : r.kind === "open" ? `opens the dialog "${r.text}"` : `emits ${r.text}`}`);
        if (r.kind === "open") addText(r.text);
      }
    }
    for (const fm of nodes.filter((n) => live(n) && n.fm.type === "Form" && (n.fm.edges.part_of ?? []).some((x) => here.has(x)))) {
      const fields = (fm.fm.attrs.fields ?? []) as { name: string; label?: string; type?: string; required?: boolean }[];
      lines.push(`- form "${fm.fm.title}": ${fields.map((x) => `${x.label ?? x.name} (name ${x.name}, ${x.type ?? "text"}${x.required ? ", required" : ""})`).join("; ")}${fm.fm.attrs.submit ? `; submit button "${fm.fm.attrs.submit}"` : ""}`);
      for (const x of fields) {
        f.controls.add(x.name);
        add(f.placed, route, `c:${x.name}`);
        if (x.label) add(f.placed, route, `l:${normLabel(x.label)}`);
        if (x.label) f.labels.add(normLabel(x.label)), f.fields.add(normLabel(x.label)), addText(x.label);
      }
      if (typeof fm.fm.attrs.submit === "string") f.labels.add(normLabel(fm.fm.attrs.submit)), addText(fm.fm.attrs.submit), add(f.placed, route, `l:${normLabel(fm.fm.attrs.submit)}`);
    }
  }
  if (walks.length) lines.push("", "Recorded walk-throughs (what a person did in the running app; their labels and routes may be used):");
  for (const w of walks) {
    lines.push(`- ${w.title}:`);
    let clicked: string | undefined;
    for (const st of w.steps) {
      lines.push(`  - ${st.text}`);
      // a recorded click and the page it arrived at: where that click leads
      const arrive = st.text.match(/^(?:arrive at|open|switch to tab \S+:|close tab \d+, back to tab \S+:) (\/\S*)/);
      if (arrive) {
        const t = templateOf(arrive[1]!);
        if (clicked && t) add(f.leads, clicked, t);
        clicked = undefined;
      }
      const click = st.text.match(/^(?:click|submit|select) “(.+)”/);
      if (click) (clicked = `l:${normLabel(click[1]!)}`), f.names.set(clicked, click[1]!);
      else if (!arrive && !st.text.startsWith(" ")) clicked = undefined;
      if (click) f.labels.add(normLabel(click[1]!)), addText(click[1]);
      const ctrl = st.text.match(/^fill `(.+)`/);
      if (ctrl) f.controls.add(ctrl[1]!.replace(/\\_/g, "_"));
      const lab = st.text.match(/^fill “(.+)”/);
      if (lab) f.labels.add(normLabel(lab[1]!)), f.fields.add(normLabel(lab[1]!)), addText(lab[1]);
      if (st.shows) addText(st.shows);
      if (st.endpoint) {
        const e = byId.get(st.endpoint);
        if (e && typeof e.fm.attrs.path === "string") f.endpoints.push({ id: e.fm.id, template: e.fm.attrs.path, method: String(e.fm.attrs.method ?? "").toUpperCase() || undefined });
      }
    }
  }

  // what must hold: acceptance criteria and rules of the feature
  const linked = (n: KbNode) => Object.values(n.fm.edges).some((ids) => (ids ?? []).includes(fid)) || Object.values(feature.fm.edges).some((ids) => (ids ?? []).includes(n.fm.id));
  const acs = nodes.filter((n) => live(n) && n.fm.type === "AcceptanceCriteria" && linked(n));
  const rules = nodes.filter((n) => live(n) && n.fm.type === "BusinessRule" && linked(n));
  if (acs.length || rules.length) lines.push("", "Must hold:");
  for (const n of [...acs, ...rules]) {
    f.covers.add(n.fm.id);
    const s = n.body.match(/<!-- kbx:auto:summary -->\n([\s\S]*?)<!-- \/kbx:auto:summary -->/)?.[1]?.trim();
    lines.push(`- ${n.fm.id}: ${n.fm.title}${s && !/^_Not summarised/.test(s) ? ` — ${words(s).slice(0, 300)}` : ""}`);
  }
  f.endpoints = f.endpoints.filter((e, i, xs) => xs.findIndex((x) => x.id === e.id) === i);
  f.text = lines.join("\n");
  return f;
}

type FlowStepAttr = { kind: string; text: string; page?: string; endpoint?: string; shows?: string[] };
interface RecordedFlow {
  title: string;
  /** Walked by the autopilot (it only looks; nothing is changed). */
  auto: boolean;
  /** Pages in the order the walk reached them. */
  pages: string[];
  /** Pages on which a call to one of the feature's APIs happened. */
  apiPages: string[];
  /** The steps, actions and the calls they made, shortened. */
  steps: { text: string; endpoint?: string; shows?: string }[];
}

function recordedFlows(nodes: KbNode[], apis: Set<string>): RecordedFlow[] {
  const out: RecordedFlow[] = [];
  for (const n of nodes) {
    if (n.fm.type !== "UserFlow" || n.fm.status === "deprecated" || n.fm.status === "stale") continue;
    if (!["recording", "trace", "har"].includes(String(n.fm.attrs.source ?? ""))) continue;
    const steps = (n.fm.attrs.steps ?? []) as FlowStepAttr[];
    const fl: RecordedFlow = { title: n.fm.title, auto: n.fm.attrs.mode === "auto", pages: [], apiPages: [], steps: [] };
    let at: string | undefined;
    for (const s of steps) {
      if (s.page && (s.kind === "open" || s.kind === "see")) {
        at = s.page;
        if (fl.pages[fl.pages.length - 1] !== at) fl.pages.push(at);
      }
      if (s.kind === "call") {
        if (s.endpoint && apis.has(s.endpoint) && at && !fl.apiPages.includes(at)) fl.apiPages.push(at);
        // the calls that matter: the feature's own, and anything that changes data
        if (s.endpoint && (apis.has(s.endpoint) || !/^GET /.test(s.text))) fl.steps.push({ text: `  → ${s.text}`, endpoint: s.endpoint });
      } else fl.steps.push({ text: s.text.replace(/\\([_*`])/g, "$1") });
      for (const m of s.shows ?? []) fl.steps.push({ text: `  ← the app shows “${m}”`, shows: m });
    }
    if (fl.steps.length) out.push({ ...fl, steps: fl.steps.slice(0, 40) });
  }
  return out;
}

// ---------------------------------------------------------------- the plan the model writes

/** `clickable`: what a person clicks when the code gives it no role (a recorded click): a link, a button or its text. */
export type Locator = { testId: string } | { role: string; name: string } | { label: string } | { control: string } | { text: string } | { clickable: string };
export type PlanStep =
  | { goto: string }
  | { click: Locator }
  | { fill: Locator; value: string }
  | { check: Locator }
  | { select: Locator; value: string }
  | { expectUrl: string }
  | { expectApi: { method: string; path: string; status?: number } }
  | { expectText: string };
export interface PlanTest {
  name: string;
  covers?: string[];
  steps: PlanStep[];
}

/** Text a recording masked because it is data (`J*** S***`, `####-##`, `<email>`): a test finds it by its shape, and never holds the data. */
const MASKED = /\S\*\*\*|<email>/;
export function seen(text: string): string {
  if (!MASKED.test(text)) return JSON.stringify(text);
  const re = text
    .split(/(\*\*\*|#+|<email>|\s+|…)/)
    .map((p) => (p === "***" ? "\\S*" : p === "<email>" ? "\\S+@\\S+" : p === "…" ? ".*" : /^#+$/.test(p) ? "\\d+" : /^\s+$/.test(p) ? "\\s+" : p.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")))
    .join("");
  return `/^\\s*${re}\\s*$/`;
}

/** Roles a tag gives an element; any other tag (a clickable <tr> or <div>) has none a test can rely on. */
const TAG_ROLE: Record<string, string> = { button: "button", a: "link", Link: "link", NextLink: "link", NavLink: "link" };
/** A component named like a button or a link (Button, IconButton, NavLink) renders one: <Button onClick> is clicked as a button. */
const roleOfTag = (tag: string) => TAG_ROLE[tag] ?? (/^[A-Z]\w*Button$|^Button$/.test(tag) ? "button" : /^[A-Z]\w*Link$/.test(tag) ? "link" : undefined);

/**
 * A role the model guessed is replaced by what the code says: the tag's role, or the element's text when the code
 * does not give one (a recorded click on a table row is not a link). Fields stay found by their label.
 */
/**
 * A click that opens a dialog, then an API the dialog's button calls: the person also clicks that button. Small
 * models write one click when both are named "Send"; the facts say which one calls the API.
 */
export function fixDialogs(t: PlanTest, f: JourneyFacts): PlanTest {
  if (!f.opens?.size || !Array.isArray(t.steps)) return t;
  const steps: PlanStep[] = [];
  t.steps.forEach((s, i) => {
    steps.push(s);
    const x = s as Record<string, unknown>;
    const k = "click" in x ? elementKey(x.click) : undefined;
    const dialog = k && f.opens!.get(k);
    const next = t.steps[i + 1] as Record<string, unknown> | undefined;
    if (!dialog || !next || !("expectApi" in next)) return;
    const a = next.expectApi as { method?: string; path?: string };
    if (!a.path) return;
    const button = (f.dialogs?.get(dialog) ?? []).find((b) => matchRoute(a.path!, b.calls, a.method?.toUpperCase()));
    if (button) steps.push({ click: { role: button.role, name: button.label } } as PlanStep);
  });
  return steps.length === t.steps.length ? t : { ...t, steps };
}

export function fixRoles(t: PlanTest, f: JourneyFacts): PlanTest {
  const fix = (l: unknown) => {
    const x = l as Record<string, unknown> | undefined;
    if (!x || typeof x.role !== "string" || typeof x.name !== "string" || !/^(button|link)$/.test(x.role)) return l;
    const role = f.roles.get(normLabel(x.name));
    return role ? { role, name: x.name } : { clickable: x.name };
  };
  return { ...t, steps: t.steps.map((s) => ("click" in s ? { ...s, click: fix(s.click) } : s) as PlanStep) };
}

const ROLES = new Set(["button", "link", "tab", "checkbox", "radio", "combobox", "textbox", "menuitem", "option", "switch", "searchbox"]);

/**
 * A role that is a tag ({"role":"tr","name":"Open Source Waiver"}: the facts list an action "on <tr>") means the
 * element with that text: it is checked and found as text. The name must still be a label the KB knows.
 */
export function unknownRoles(t: PlanTest): PlanTest {
  if (!t || !Array.isArray(t.steps)) return t;
  const fix = (l: unknown) => {
    const x = l as Record<string, unknown> | undefined;
    return x && typeof x.role === "string" && !ROLES.has(x.role) && typeof x.name === "string" ? { text: x.name } : l;
  };
  return { ...t, steps: t.steps.map((s) => ("click" in s ? { ...s, click: fix(s.click) } : s) as PlanStep) };
}

/** Problems with one planned test: anything it uses that the facts do not contain. */
export function checkTest(t: PlanTest, f: JourneyFacts): string[] {
  const out: string[] = [];
  if (!t || typeof t.name !== "string" || !t.name.trim()) return ["a test without a name"];
  if (!Array.isArray(t.steps) || !t.steps.length) return [`"${t.name}": no steps`];
  const first = t.steps[0] as Partial<Record<string, unknown>>;
  if (typeof first.goto !== "string") out.push(`"${t.name}": must start with goto`);
  const loc = (l: unknown, where: string) => {
    const x = (l ?? {}) as Record<string, unknown>;
    if (typeof x.testId === "string") return void (f.testIds.has(x.testId) || out.push(`${where}: test id "${x.testId}" is not in the KB`));
    if (typeof x.role === "string") {
      if (!ROLES.has(x.role)) out.push(`${where}: role "${x.role}" is not one kbx uses`);
      if (typeof x.name !== "string" || !f.labels.has(normLabel(x.name))) out.push(`${where}: no element named "${String(x.name)}" in the KB`);
      else if (/^(button|link|tab|menuitem)$/.test(x.role) && f.fields.has(normLabel(x.name)))
        out.push(`${where}: "${x.name}" is a field, not a ${x.role}: use {"label":"${x.name}"} to type into it`);
      return;
    }
    if (typeof x.label === "string") return void (f.labels.has(normLabel(x.label)) || out.push(`${where}: no element labelled "${x.label}" in the KB`));
    if (typeof x.control === "string") return void (f.controls.has(x.control) || out.push(`${where}: no form control "${x.control}" in the KB`));
    if (typeof x.text === "string") return void (f.labels.has(normLabel(x.text)) || out.push(`${where}: no element with the text "${x.text}" in the KB`));
    out.push(`${where}: a locator needs testId, role + name, label, control or text`);
  };
  let acts = 0;
  let expects = 0;
  // the page the test is on, as far as the facts tell: an element another page shows must be reached first
  let cur: string | undefined;
  const placedSomewhere = (k: string) => [...(f.placed?.values() ?? [])].some((ks) => ks.has(k));
  let offPage = false;
  const onPage = (l: unknown, where: string) => {
    const k = elementKey(l);
    if (offPage || !k || !cur || !f.placed || !placedSomewhere(k) || f.placed.get(cur)?.has(k)) return;
    const at = [...f.placed].filter(([, ks]) => ks.has(k)).map(([r]) => r);
    const x = (l ?? {}) as Record<string, unknown>;
    const name = String(x.name ?? x.label ?? x.text ?? x.clickable ?? x.control ?? x.testId);
    // once a test is off the path, the later steps say nothing new
    offPage = true;
    // the clicks that lead there: by name, so a model asked again knows what to do
    const ways = [
      ...[...(f.leads ?? [])].filter(([, to]) => at.some((p) => to.has(p))).map(([lk]) => `click ${JSON.stringify(f.names?.get(lk) ?? lk.slice(2))}${lk.startsWith("l:") && !placedSomewhere(lk) ? ` as {"click":{"text":${JSON.stringify(f.names?.get(lk) ?? lk.slice(2))}}}` : ""}`),
      ...[...(f.rows ?? [])].filter(([, to]) => at.some((p) => to.has(p))).map(([p]) => `on ${p}, click a table row by the text a recorded walk-through clicked`),
    ];
    out.push(`${where}: "${name}" is on ${at.join(", ")}, but the test is on ${cur} there: get there first${ways.length ? ` (${ways.join("; or ")})` : ", by the click a recorded walk-through or a \"goes to\" in the facts shows"}`);
  };
  const moved = (l: unknown) => {
    const k = elementKey(l);
    if (!k) return;
    let to = f.leads?.get(k);
    // a click on data (a document's title in a table) opens what that page's rows open
    if (!to?.size && "text" in ((l ?? {}) as object) && !placedSomewhere(k) && cur) to = f.rows?.get(cur);
    if (to?.size) cur = to.size === 1 ? [...to][0] : undefined;
  };
  t.steps.forEach((s, i) => {
    const where = `"${t.name}" step ${i + 1}`;
    const x = s as Record<string, unknown>;
    if (typeof x.goto === "string") {
      const p = matchRoute(x.goto, f.pages);
      if (!p) out.push(`${where}: no page at ${x.goto}`);
      else if (/[:*{]/.test(p.template)) out.push(`${where}: ${p.template} needs an id; start on a page without one and follow a link`);
      cur = p?.template;
    } else if ("click" in x || "check" in x) {
      acts++;
      loc(x.click ?? x.check, where);
      onPage(x.click ?? x.check, where);
      moved(x.click ?? x.check);
    } else if ("fill" in x || "select" in x) {
      acts++;
      loc(x.fill ?? x.select, where);
      onPage(x.fill ?? x.select, where);
      if (typeof x.value !== "string" || x.value.length > 200) out.push(`${where}: a value (text, at most 200 characters) is needed`);
    } else if (typeof x.expectUrl === "string") {
      expects++;
      const u = matchRoute(x.expectUrl, f.routes);
      if (!u) out.push(`${where}: no page at ${x.expectUrl}`);
      else cur = u.template;
    } else if (x.expectApi && typeof x.expectApi === "object") {
      expects++;
      const a = x.expectApi as { method?: string; path?: string; status?: unknown };
      if (!a.method || !a.path || !matchRoute(a.path, f.endpoints, a.method.toUpperCase())) out.push(`${where}: ${a.method ?? "?"} ${a.path ?? "?"} is not an API these screens call`);
      if (a.status !== undefined && (typeof a.status !== "number" || a.status < 100 || a.status > 599)) out.push(`${where}: status must be a number`);
    } else if (typeof x.expectText === "string") {
      expects++;
      if (!f.texts.has(normLabel(x.expectText))) out.push(`${where}: the KB has no message or label "${x.expectText}"`);
    } else out.push(`${where}: unknown step ${JSON.stringify(s).slice(0, 80)}`);
  });
  if (!acts) out.push(`"${t.name}": does nothing (no click, fill, check or select)`);
  if (!expects) out.push(`"${t.name}": checks nothing (no expectUrl, expectApi or expectText)`);
  return out;
}

export function parsePlan(raw: string): PlanTest[] {
  const m = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (m ? m[1]! : raw).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in the answer");
  const j = JSON.parse(body.slice(start, end + 1)) as { tests?: PlanTest[] };
  if (!Array.isArray(j.tests)) throw new Error('the answer needs "tests": [...]');
  return j.tests;
}

// ---------------------------------------------------------------- rendering

const js = (s: string) => JSON.stringify(s);
/** A JS regex literal matching exactly this text (Playwright hasText). */
const exactRe = (s: string) => `/^${s.replace(/[.*+?^${}()|[\]\\/]/g, (c) => `\\${c}`)}$/`;
const tpl = (s: string) => "`" + s.replace(/[`\\]/g, (c) => `\\${c}`).replace(/\$(?!\{run\})/g, "\\$") + "`";

function locator(l: Locator): string {
  if ("testId" in l) return `page.getByTestId(${js(l.testId)})`;
  // the newest of same-named elements is last in the page: a dialog's "Send" over the screen's own "Send"
  if ("role" in l) return `page.getByRole(${js(l.role)}, { name: ${js(l.name)} }).last()`;
  // a <label> not tied to its input (htmlFor pointing elsewhere, as in Documenso) gives the field no accessible
  // name: fall back to the first field after a label with exactly that text. The last match is the newest row
  // of a list a test has just added to ("Add Signer").
  if ("label" in l) return `page.getByLabel(${js(l.label)}).or(page.locator("label", { hasText: ${exactRe(l.label)} }).locator("xpath=following::*[self::input or self::textarea or self::select][1]")).last()`;
  if ("clickable" in l) return `page.getByRole("link", { name: ${seen(l.clickable)} }).or(page.getByRole("button", { name: ${seen(l.clickable)} })).or(page.getByText(${seen(l.clickable)}, { exact: true })).first()`;
  if ("control" in l) return `page.locator(${js(`[formcontrolname="${l.control}"], [name="${l.control}"]`)}).first()`;
  return `page.getByText(${seen(l.text)}, { exact: true })${MASKED.test(l.text) ? ".first()" : ""}`;
}

/** A route template as a URL regex source (/projects/:id → ^/projects/[^/]+$). */
const routeRe = (route: string) => templateRegex(route.replace(/\{([^}]+)\}/g, ":$1")).source;
/** The same for a whole URL: the path, then the end, a query or a hash. */
const urlRe = (route: string) => routeRe(route).replace(/^\^/, "").replace(/\/\?\$$/, "/?(?:[?#]|$)");

function renderTest(t: PlanTest): string[] {
  const out: string[] = [];
  out.push(`  test(${js(t.name)}, async ({ page }) => {`);
  if (t.covers?.length) out.push(`    // covers: ${t.covers.join(", ")}`);
  let w = 0;
  const steps = t.steps;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i] as Record<string, unknown>;
    // API expectations right after an action wait for the response the action sends
    const waits: string[] = [];
    for (let k = i + 1; k < steps.length && "expectApi" in (steps[k] as object); k++) {
      const a = (steps[k] as { expectApi: { method: string; path: string; status?: number } }).expectApi;
      const name = `r${++w}`;
      out.push(`    const ${name} = page.waitForResponse((r) => r.request().method() === ${js(a.method.toUpperCase())} && new RegExp(${js(routeRe(a.path))}).test(new URL(r.url()).pathname));`);
      waits.push(a.status !== undefined ? `    expect((await ${name}).status()).toBe(${a.status});` : `    expect((await ${name}).ok()).toBeTruthy();`);
    }
    if ("goto" in s) out.push(`    await page.goto(${js(String(s.goto))});`);
    else if ("click" in s) out.push(`    await ${locator(s.click as Locator)}.click();`);
    else if ("check" in s) out.push(`    await ${locator(s.check as Locator)}.check();`);
    else if ("fill" in s) {
      out.push(`    await ${locator(s.fill as Locator)}.fill(${tpl(String(s.value))});`);
      // an API answer awaited right after typing: the field saves when it loses focus (onBlur), which fill does not do
      // a field's check message shows when it loses focus too (react-hook-form onBlur, Angular touched)
      const next = steps[i + 1] as Record<string, unknown> | undefined;
      if (waits.length || (next && "expectText" in next)) out.push(`    await ${locator(s.fill as Locator)}.blur();`);
    }
    else if ("select" in s) out.push(`    await ${locator(s.select as Locator)}.selectOption(${tpl(String(s.value))});`);
    else if ("expectUrl" in s) out.push(`    await expect(page).toHaveURL(new RegExp(${js(urlRe(String(s.expectUrl)))}));`);
    else if ("expectText" in s) out.push(`    await expect(page.getByText(${seen(String(s.expectText))})).toBeVisible();`);
    else if ("expectApi" in s) continue; // handled with the action before it
    if (waits.length) {
      out.push(...waits);
      i += waits.length;
    }
  }
  out.push("  });");
  return out;
}

export const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const STAMP_RE = /^\/\/ kbx:journey (\S+) inputs=(\w+) out=(\w+)\r?\n/m;

export function renderSpec(feature: KbNode, tests: PlanTest[], inputs: string): string {
  const body = [
    `// generated by kbx from ${feature.fm.id} (${feature.fm.title}); review before relying on it.`,
    "// Edit freely: kbx never writes over a file you changed. Delete it to have it generated again.",
    `import { test, expect } from "@playwright/test";`,
    "",
    "// makes names unique per run (tests create data)",
    "const run = Date.now().toString(36);",
    "",
    `test.describe(${js(feature.fm.title)}, () => {`,
    ...tests.flatMap((t, i) => [...(i ? [""] : []), ...renderTest(t)]),
    "});",
    "",
  ].join("\n");
  return `// kbx:journey ${feature.fm.id} inputs=${inputs} out=${hash(body)}\n${body}`;
}

/** The stamp of a generated file, and whether someone changed it since. */
export function readStamp(text: string): { feature: string; inputs: string; edited: boolean } | undefined {
  const m = STAMP_RE.exec(text);
  if (!m) return undefined;
  const body = text.replace(STAMP_RE, "").replace(/\r\n/g, "\n");
  return { feature: m[1]!, inputs: m[2]!, edited: hash(body) !== m[3] };
}

// ---------------------------------------------------------------- generating

const SYSTEM = `You write end-to-end tests for a web app, as a JSON test plan. You get the facts kbx knows about one feature: its pages and routes, the actions on them (with their labels, form controls and test ids), the checks on form fields and the messages they show, the APIs each action calls, and what must hold (acceptance criteria and rules).
Write the happy path first: the user completes the feature and the app confirms it. Then one test per field check or rule a user can break in the UI, expecting the message the facts give for it: leave a required field empty, or type a value that does not fit its pattern (for example "not-an-email" for an email pattern). A check with no message in the facts gets no test.
Use only names, routes, APIs and messages that appear in the facts, exactly as written. Never invent a label, test id, route, API or message. If the facts are not enough for a test, leave the test out.
Start each test with goto to a page whose route has no id. Values typed into fields are yours to choose; add \${run} to names that must be unique, e.g. "Demo \${run}".
Answer with JSON only:
{"tests":[{"name":"<what the user achieves>","covers":["<AC id from the facts>"],"steps":[{"goto":"<route without an id, from the facts>"},{"click":{"role":"link","name":"<label from the facts>"}},{"fill":{"label":"<field label from the facts>"},"value":"<your value>"},{"click":{"role":"button","name":"<button label from the facts>"}},{"expectApi":{"method":"<METHOD>","path":"<API path from the facts>"}},{"expectText":"<message from the facts>"}]}]}
Every <…> above is a placeholder: replace it with a name from the facts. A recorded walk-through shows a way into a page whose route has an id: start where it starts and click what it clicked. An action "in the dialog X" is there only after the action that opens X: click that one first.
Locators: {"testId":…}, {"role":"button|link|tab|checkbox|radio|combobox|textbox|menuitem","name":…}, {"label":…}, {"control":…} (a form control name), {"text":…}.
Steps: goto, click, fill (+value), check, select (+value), expectUrl (a route), expectApi ({method, path, status?}), expectText.`;

export interface GenerateOptions {
  nodes: KbNode[];
  repo: string;
  /** Repo-relative output folder (default e2e/kbx). */
  outDir?: string;
  llm: LlmProvider;
  /** Feature, flow or module ids; all features with screens when empty. */
  only?: string[];
  force?: boolean;
  /** Base URL the Playwright config defaults to. */
  baseUrl?: string;
  progress?: (m: string) => void;
  /** Where the model's answers are kept, by prompt: the same facts are not asked again (`force` asks again). */
  cacheDir?: string;
}

export interface GenerateReport {
  written: { feature: string; file: string; tests: number; refused: string[] }[];
  current: string[];
  /** Files someone edited: kept as they are. */
  kept: string[];
  refused: { feature: string; why: string }[];
  /** Features with no screens in the KB. */
  skipped: string[];
  config?: string;
}

/** The features a list of ids means: features themselves, the features of a flow's pages, or of a module's pages. */
export function targetFeatures(nodes: KbNode[], only?: string[]): KbNode[] {
  const feats = nodes.filter((n) => n.fm.type === "Feature" && n.fm.status !== "deprecated");
  if (!only?.length) return feats;
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const out = new Set<KbNode>();
  for (const id of only) {
    const n = byId.get(id);
    if (!n) continue;
    if (n.fm.type === "Feature") out.add(n);
    const pages = n.fm.type === "UserFlow" ? new Set(n.fm.edges.navigates_to ?? []) : n.fm.type === "Module" ? new Set(nodes.filter((p) => p.fm.type === "Page" && (p.fm.edges.part_of ?? []).includes(id)).map((p) => p.fm.id)) : undefined;
    if (pages) for (const f of feats) if (nodes.some((p) => pages.has(p.fm.id) && (p.fm.edges.implements ?? []).includes(f.fm.id))) out.add(f);
  }
  return [...out];
}

/** The model's answer to one prompt, from the cache when it was asked before (a fresh one with `force`). */
const planFile = (o: GenerateOptions, prompt: string) =>
  o.cacheDir && path.join(o.cacheDir, `${hash(`${JOURNEY_PROMPT_VERSION}\n${cacheId(o.llm)}\n${SYSTEM}\n${prompt}`)}.txt`);

/** An answer that passed only when asked again is kept for the first prompt too: the same facts then go straight to it. */
async function keepPlan(o: GenerateOptions, prompt: string, raw: string): Promise<void> {
  const file = planFile(o, prompt);
  if (file) await writeFile(file, raw, "utf8");
}

async function askPlan(o: GenerateOptions, prompt: string): Promise<string> {
  const file = planFile(o, prompt);
  if (file && !o.force) {
    const hit = await readFile(file, "utf8").catch(() => undefined);
    if (hit !== undefined) return hit;
  }
  const raw = await o.llm.complete({ system: SYSTEM, prompt, maxTokens: 4000 });
  if (file) {
    await mkdir(o.cacheDir!, { recursive: true });
    await writeFile(file, raw, "utf8");
  }
  return raw;
}

export async function generateJourneyTests(o: GenerateOptions): Promise<GenerateReport> {
  const outRel = o.outDir ?? "e2e/kbx";
  const outAbs = path.resolve(o.repo, outRel);
  const report: GenerateReport = { written: [], current: [], kept: [], refused: [], skipped: [] };
  const feats = targetFeatures(o.nodes, o.only);
  let done = 0;
  await mapPool(feats, concurrencyOf(o.llm), async (feature) => {
    o.progress?.(`journeys: ${++done}/${feats.length} ${feature.fm.title}`);
    const facts = journeyFacts(o.nodes, feature);
    if (!facts) return void report.skipped.push(feature.fm.id);
    const file = path.join(outAbs, `${feature.fm.id.replace(/^FEAT-/, "")}.spec.ts`);
    const rel = path.relative(o.repo, file).split(path.sep).join("/");
    const inputs = hash(`${JOURNEY_PROMPT_VERSION}\n${JOURNEY_RENDER_VERSION}\n${facts.text}`);
    const cur = existsSync(file) ? await readFile(file, "utf8") : undefined;
    if (cur !== undefined) {
      const st = readStamp(cur);
      if (!st || st.edited) return void report.kept.push(rel);
      if (st.inputs === inputs && !o.force) return void report.current.push(rel);
    }
    const prompt = `${facts.text}\n\nWrite the test plan for "${feature.fm.title}".`;
    // the round with the most tests that pass wins: an answer asked again can be worse than the first
    let best: { tests: PlanTest[]; refused: string[]; problems: string[] } = { tests: [], refused: [], problems: [] };
    let problems: string[] = [];
    for (let round = 0; round < 2; round++) {
      let raw: string;
      try {
        raw = await askPlan(o, round === 0 ? prompt : `${prompt}\n\nYour last plan used things the facts do not contain:\n${problems.map((p) => `- ${p}`).join("\n")}\nAnswer again with only what the facts contain.`);
      } catch (e) {
        // a broken answer (cut off, repeating itself) is asked once more
        if (round === 0) {
          problems = [`no usable answer (${(e as Error).message}); keep the plan short`];
          continue;
        }
        if (!best.tests.length) return void report.refused.push({ feature: feature.fm.id, why: `no answer from the model (${(e as Error).message})` });
        break;
      }
      let plan: PlanTest[];
      try {
        plan = parsePlan(raw);
      } catch (e) {
        problems = [(e as Error).message];
        continue;
      }
      problems = [];
      const refusedTests: string[] = [];
      const tests: PlanTest[] = [];
      for (const t0 of plan) {
        let t = unknownRoles(t0);
        let p = checkTest(t, facts);
        // a message the KB has never seen is left out when the test still checks something else
        const unknownText = (s: PlanStep) => "expectText" in s && !facts.texts.has(normLabel(String(s.expectText)));
        if (p.length && Array.isArray(t?.steps) && t.steps.some(unknownText)) {
          const kept = { ...t, steps: t.steps.filter((s) => !unknownText(s)) };
          const q = checkTest(kept, facts);
          if (!q.length) {
            refusedTests.push(`${t.name}: left out ${t.steps.filter(unknownText).map((s) => `"${(s as { expectText: string }).expectText}"`).join(", ")} (a message the KB has not seen)`);
            t = kept;
            p = q;
          }
        }
        if (p.length) {
          problems.push(...p);
          refusedTests.push(`${t?.name ?? "?"}: ${p[0]}`);
        } else tests.push(fixRoles(fixDialogs({ ...t, covers: (t.covers ?? []).filter((c) => facts.covers.has(c)) }, facts), facts));
      }
      if (round === 0 || tests.length > best.tests.length) {
        if (round > 0) await keepPlan(o, prompt, raw);
        best = { tests, refused: refusedTests, problems: [...problems] };
      }
      if (!problems.length) break;
    }
    const { tests, refused: refusedTests } = best;
    if (!tests.length) return void report.refused.push({ feature: feature.fm.id, why: (best.problems.length ? best.problems : problems).slice(0, 3).join("; ") || "no test" });
    await mkdir(outAbs, { recursive: true });
    await writeFile(file, renderSpec(feature, tests, inputs), "utf8");
    report.written.push({ feature: feature.fm.id, file: rel, tests: tests.length, refused: refusedTests });
  });
  // the Playwright config for these tests: written once, then it is yours
  const config = path.join(outAbs, "playwright.config.ts");
  if ((report.written.length || report.current.length || report.kept.length) && !existsSync(config)) {
    await writeFile(config, playwrightConfig(o.baseUrl), "utf8");
    report.config = path.relative(o.repo, config).split(path.sep).join("/");
  }
  for (const k of ["current", "kept", "skipped"] as const) report[k].sort();
  report.written.sort((a, b) => a.file.localeCompare(b.file));
  return report;
}

function playwrightConfig(baseUrl?: string): string {
  return `// Written once by kbx journeys generate; yours to change. kbx journeys run sets the KBX_* variables.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: process.env.KBX_OUTPUT_DIR ?? "test-results",
  // tests create data: one at a time, against a test environment with seeded data
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.KBX_BASE_URL ?? ${js(baseUrl ?? "http://localhost:4200")},
    storageState: process.env.KBX_STORAGE_STATE || undefined,
    // the browser kbx found on this machine (msedge, chrome), or Playwright's own Chromium
    channel: process.env.KBX_BROWSER_CHANNEL || undefined,
    launchOptions: { executablePath: process.env.KBX_BROWSER_PATH || undefined },
    trace: "on",
  },
});
`;
}
