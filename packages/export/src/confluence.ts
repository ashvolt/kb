import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stableHash, WORK_ITEM_TYPES, type KbNode, type KbStore } from "@kbx/spec";
import { Http, basic } from "./http.js";
import { escHtml as esc, mdToHtml } from "./markup.js";
import type { TrackerFetch } from "./types.js";

/**
 * Publish the KB to Confluence (Cloud or Data Center) as a page tree, one way: KB → Confluence.
 *
 *   <product> knowledge base       start here: what to read first, for business readers and developers
 *   ├─ <product> · Documents
 *   │   ├─ · Business documents     the book, BRD, each capability's page with its BRD, module BRDs, specs
 *   │   ├─ · Technical documents    TDD, HLD, service and module TDDs, LLD
 *   │   └─ · Testing and planning   test strategy, traceability, WBS, change requests
 *   ├─ <product> · Business       one parent per KB folder
 *   │   └─ <node pages>           the kinds of page readers use (types), not components, tests or config
 *   └─ …
 *
 * Links between KB pages become Confluence page links. A page edited in Confluence since the last
 * publish is reported as a conflict and left alone unless `force`. Pages whose node was removed from
 * the KB are reported, never deleted.
 */
export interface ConfluenceConfig {
  /** Cloud: https://acme.atlassian.net/wiki · Data Center: https://wiki.acme.com (with any context path). */
  baseUrl: string;
  /** Space key. */
  space: string;
  /** Page to publish under. Default: the top of the space. */
  parentId?: string;
  /** Title of the root page. Default: "<product> knowledge base". Titles are unique per space. */
  rootTitle?: string;
  /** Publish the composed documents (kb/_docs). Default true. */
  docs?: boolean;
  /** Also publish work items (CRs, epics, stories, tasks, bugs); trackers usually hold those. Default false. */
  work?: boolean;
  /** Only these node types; ["all"] for every type. Default: the kinds readers use (DEFAULT_TYPES). */
  types?: string[];
  /**
   * How diagrams appear. picture+code (default): a picture, with its Mermaid code folded under it;
   * picture; code; macro: the macro of the Mermaid app installed in Confluence (mermaidMacro), which draws it.
   */
  diagrams?: DiagramMode;
  /** The macro name of your Confluence's Mermaid app, for diagrams: "macro". */
  mermaidMacro?: string;
}

export const PUBLISH_DIR = "_meta/publish";

/**
 * The KB pages published when `types` is not set: what a reader opens from a document or looks up.
 * Left out: components, forms and clicks (parts of screens), tests, config, environments, pipelines,
 * source files, stakeholders (people's names) and security controls (published only when asked for).
 */
export const DEFAULT_TYPES = ["Product", "Capability", "Area", "Module", "Term", "Objective", "Kpi", "Risk", "Requirement", "Feature", "UserFlow", "BusinessRule", "Role", "Persona", "AcceptanceCriteria", "Page", "Endpoint", "Entity", "Event", "Integration", "Service", "ADR", "Diagram", "NFR"];
const LABEL = "kbx";

export interface PublishPage {
  /** Stable key: "root", "dir:<folder>", "doc:<name>" or a node id. */
  key: string;
  title: string;
  parent?: string;
  /** Confluence storage format (XHTML). */
  storage: string;
  /** Diagram pictures the page shows, attached to it: file name → the diagram's Mermaid code. */
  pictures?: Map<string, string>;
}

export type DiagramMode = "picture+code" | "picture" | "code" | "macro";

/** How the pages show diagrams: the mode, and the diagrams that have a picture (by their code). */
export interface DiagramPlan {
  mode: DiagramMode;
  macro?: string;
  drawn: Set<string>;
}

/** A diagram's picture is named by its code: the same diagram is uploaded once, a changed one gets a new file. */
export const diagramFile = (code: string) => `kbx-diagram-${createHash("sha1").update(code).digest("hex").slice(0, 12)}.png`;

/** The mode the config asks for; macro without a macro name falls back to the default. */
export function diagramMode(c: Pick<ConfluenceConfig, "diagrams" | "mermaidMacro">): DiagramMode {
  const m = c.diagrams ?? "picture+code";
  return m === "macro" && !c.mermaidMacro ? "picture+code" : m;
}

/** The Mermaid diagrams in KB Markdown, in order. */
export function mermaidBlocks(md: string): string[] {
  return [...md.matchAll(/^\s*```mermaid[ \t]*\n([\s\S]*?)\n\s*```/gm)].map((m) => m[1]!);
}

export interface PublishEntry {
  id: string;
  title: string;
  /** Page version written by the last publish: a higher one means someone edited the page in Confluence. */
  version: number;
  hash: string;
  url: string;
  publishedAt: string;
}

export interface PublishFile {
  version: 1;
  space: string;
  pages: Record<string, PublishEntry>;
}

export type PublishAction = "create" | "update" | "conflict" | "orphan" | "error";

export interface PublishChange {
  key: string;
  title: string;
  action: PublishAction;
  detail: string;
  url?: string;
}

export interface PublishResult {
  changes: PublishChange[];
  unchanged: number;
  pages: number;
}

// ---------------------------------------------------------------------------- pages

export interface ComposedDoc {
  name: string;
  /** KB-relative path, e.g. _docs/hld.md */
  path: string;
  markdown: string;
}

/** Composed documents in kb/_docs and its folders (a capability's BRD, a module's TDD…), in path order; name is the path without .md. */
export async function readComposedDocs(store: KbStore): Promise<ComposedDoc[]> {
  const dir = store.abs("_docs");
  const files = ((await readdir(dir, { recursive: true }).catch(() => [] as string[])) as string[]).map((f) => f.replace(/\\/g, "/")).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(files.map(async (f) => ({ name: f.slice(0, -3), path: `_docs/${f}`, markdown: (await readFile(path.join(dir, f), "utf8")).replace(/\r\n?/g, "\n") })));
}

type DocGroup = "business" | "technical" | "planning";
const GROUP_TITLE: Record<DocGroup, string> = { business: "Business documents", technical: "Technical documents", planning: "Testing and planning" };

/** Which branch a document goes in, and its place there: reading order, not the alphabet. */
function docPlace(name: string): { group: DocGroup; rank: number } {
  const base = name.split("/").pop()!;
  const top = !name.includes("/");
  const at = (group: DocGroup, rank: number) => ({ group, rank });
  if (base === "book") return at("business", 0);
  if (/^(tdd|hld|lld)(-|$)/.test(base)) {
    if (top && base === "tdd") return at("technical", 0);
    if (name.startsWith("application/")) return at("technical", 1);
    if (top && base === "hld") return at("technical", 2);
    if (name.startsWith("services/")) return at("technical", 3);
    if (name.startsWith("modules/") && !name.includes("/features/")) return at("technical", 4);
    if (top && base === "lld") return at("technical", 5);
    return at("technical", 6);
  }
  if (/^(brd|index|capability|functional-spec|ui-spec|guide)(-|$)/.test(base)) {
    if (top && base === "brd") return at("business", 1);
    if (name.startsWith("application/")) return at("business", 2);
    if (name.startsWith("capabilities/")) return at("business", 3);
    if (top) return at("business", 5);
    if (name.startsWith("modules/") && !name.includes("/features/")) return at("business", 4);
    return at("business", 6);
  }
  return at("planning", top ? 0 : 1);
}

const FOLDER_TITLES: Record<string, string> = { api: "API", ux: "UX" };
const folderTitle = (f: string) => FOLDER_TITLES[f] ?? f.charAt(0).toUpperCase() + f.slice(1).replace(/-/g, " ");
const h1 = (md: string) => md.match(/^# (.+)$/m)?.[1]?.trim();

/** The page tree to publish, parents before children. Pure: no network. */
export function buildPages(o: { nodes: KbNode[]; docs: ComposedDoc[]; product: string; config: ConfluenceConfig; kbUrl?: string; diagrams?: DiagramPlan }): PublishPage[] {
  const c = o.config;
  const types = c.types?.includes("all") ? undefined : (c.types ?? DEFAULT_TYPES);
  const nodes = o.nodes
    .filter((n) => (c.work || !WORK_ITEM_TYPES.has(n.fm.type)) && (!types || types.includes(n.fm.type)))
    .sort((a, b) => a.path.localeCompare(b.path));
  const placed = (c.docs === false ? [] : o.docs).map((d) => ({ d, ...docPlace(d.name) }));
  placed.sort((a, b) => a.rank - b.rank || (a.d.name.includes("/") ? 1 : 0) - (b.d.name.includes("/") ? 1 : 0) || a.d.name.localeCompare(b.d.name));
  const docs = placed.map((p) => p.d);
  const groups = (["business", "technical", "planning"] as const).filter((g) => placed.some((p) => p.group === g));
  // parts (kb/_parts: interactions, forms) are shown inside their pages, not published on their own
  const folders = [...new Set(nodes.map((n) => n.path.split("/")[0]!))].filter((f) => !f.startsWith("_")).sort();

  // titles are unique per space: product-prefixed section pages; duplicate titles get their id
  const rootTitle = c.rootTitle ?? `${o.product} knowledge base`;
  const sections = new Map<string, string>([...(docs.length ? [["dir:_docs", `${o.product} · Documents`] as const] : []), ...folders.map((f) => [`dir:${f}`, `${o.product} · ${folderTitle(f)}`] as const)]);
  const groupTitle = (g: DocGroup) => `${o.product} · ${GROUP_TITLE[g]}`;
  // a document keeps its own title (a capability's page is "Billing", its KB page "Billing (CAP-billing)"); two documents with one title get their path
  const docCount = new Map<string, number>();
  for (const d of docs) {
    const t = (h1(d.markdown) ?? d.name).toLowerCase();
    docCount.set(t, (docCount.get(t) ?? 0) + 1);
  }
  const docTitle = new Map(docs.map((d) => {
    const t = h1(d.markdown) ?? d.name;
    return [d.name, docCount.get(t.toLowerCase())! > 1 ? `${t} (${d.name})` : t];
  }));
  const count = new Map<string, number>();
  for (const t of [rootTitle, ...sections.values(), ...groups.map(groupTitle), ...docTitle.values(), ...nodes.map((n) => n.fm.title)]) count.set(t.toLowerCase(), (count.get(t.toLowerCase()) ?? 0) + 1);
  const nodeTitle = (n: KbNode) => (count.get(n.fm.title.toLowerCase())! > 1 ? `${n.fm.title} (${n.fm.id})` : n.fm.title);

  const titleByPath = new Map<string, string>();
  for (const n of nodes) titleByPath.set(n.path, nodeTitle(n));
  for (const d of docs) titleByPath.set(d.path, docTitle.get(d.name)!);

  // without a plan (no pictures drawn): pictures fall back to their code
  const plan: DiagramPlan = o.diagrams ?? { mode: diagramMode(c), macro: c.mermaidMacro, drawn: new Set() };
  let pictures = new Map<string, string>();
  const conv = (md: string, from: string) => {
    pictures = new Map();
    return toStorage(md, from, titleByPath, o.kbUrl, plan, pictures);
  };
  const withPictures = (p: PublishPage): PublishPage => (pictures.size ? { ...p, pictures } : p);
  const pages: PublishPage[] = [];
  const childList = (titles: string[]) => (titles.length ? `<ul>${titles.map((t) => `<li>${pageLink(t, esc(t))}</li>`).join("")}</ul>` : "");

  pages.push({ key: "root", title: rootTitle, storage: banner(o.kbUrl) + startHere(docs, docTitle, groups.map(groupTitle), sections, folders) + childList([...sections.values()]) });
  if (docs.length) {
    pages.push({ key: "dir:_docs", title: sections.get("dir:_docs")!, parent: "root", storage: banner(o.kbUrl) + childList(groups.map(groupTitle)) });
    const names = new Set(docs.map((d) => d.name));
    // a capability's BRD sits under the capability's page
    const parentOf = (p: (typeof placed)[number]) => {
      const home = p.d.name.replace(/\/[^/]+$/, "/index");
      return p.d.name.startsWith("capabilities/") && home !== p.d.name && names.has(home) ? `doc:${home}` : `dir:_docs/${p.group}`;
    };
    for (const g of groups) {
      const mine = placed.filter((p) => p.group === g);
      pages.push({ key: `dir:_docs/${g}`, title: groupTitle(g), parent: "dir:_docs", storage: banner(o.kbUrl) + childList(mine.filter((p) => parentOf(p) === `dir:_docs/${g}`).map((p) => docTitle.get(p.d.name)!)) });
      // parents before children: a capability's page before its BRD
      const ordered = [...mine.filter((p) => !parentOf(p).startsWith("doc:")), ...mine.filter((p) => parentOf(p).startsWith("doc:"))];
      for (const p of ordered) pages.push(withPictures({ key: `doc:${p.d.name}`, title: docTitle.get(p.d.name)!, parent: parentOf(p), storage: banner(o.kbUrl, p.d.path) + conv(p.d.markdown, p.d.path) }));
    }
  }
  for (const f of folders) {
    const inF = nodes.filter((n) => n.path.split("/")[0] === f);
    pages.push({ key: `dir:${f}`, title: sections.get(`dir:${f}`)!, parent: "root", storage: banner(o.kbUrl) + childList(inF.map(nodeTitle)) });
    for (const n of inF) {
      const facts = `<p><em>${esc(n.fm.type)} · ${esc(n.fm.status)}${n.fm.owner ? ` · owner ${esc(String(n.fm.owner))}` : ""} · </em><code>${esc(n.fm.id)}</code></p>`;
      pages.push(withPictures({ key: n.fm.id, title: nodeTitle(n), parent: `dir:${f}`, storage: banner(o.kbUrl, n.path) + facts + conv(n.body, n.path) }));
    }
  }
  return pages;
}

/** The root page's guide: what to read first, for business readers and for developers (only pages that are published). */
function startHere(docs: ComposedDoc[], docTitle: Map<string, string>, groupTitles: string[], sections: Map<string, string>, folders: string[]): string {
  const doc = (name: string) => (docTitle.has(name) ? pageLink(docTitle.get(name)!, esc(docTitle.get(name)!)) : undefined);
  const group = (t: string) => (groupTitles.find((g) => g.endsWith(t)) ? pageLink(groupTitles.find((g) => g.endsWith(t))!, esc(t)) : undefined);
  const folder = (f: string) => (folders.includes(f) ? pageLink(sections.get(`dir:${f}`)!, esc(folderTitle(f))) : undefined);
  const li = (parts: (string | undefined)[], text: string) => (parts.every(Boolean) ? `<li>${text.replace(/\{(\d)\}/g, (_m, i: string) => parts[Number(i)]!)}</li>` : "");
  const business = [
    li([doc("book")], "{0}: what the product does, its capabilities and main workflows, and its glossary (appendix E)."),
    li([doc("brd")], "{0}: goals, scope and requirements of the whole product."),
    li([group("Business documents")], "In {0}, the page of the capability you need, with its BRD under it: its workflows, rules and who does what."),
    li([folder("functional")], "In {0}: each workflow and feature, step by step."),
  ].join("");
  const developers = [
    li([doc("book")], "{0}, for the same overview."),
    li([doc("tdd"), doc("hld")], "{0}, then {1}: how the application is built."),
    li([group("Technical documents")], "In {0}, the TDD of the module or service you work on."),
    li([folder("api"), folder("data")], "{0} and {1}: each API and table. Every statement in the documents links to the page it comes from."),
  ].join("");
  if (!docs.length || (!business && !developers)) return "";
  return `<h2>Start here</h2>${business ? `<p><strong>Business readers and new joiners</strong></p><ol>${business}</ol>` : ""}${developers ? `<p><strong>Developers</strong></p><ol>${developers}</ol>` : ""}`;
}

function banner(kbUrl: string | undefined, source?: string): string {
  const where = source ? (kbUrl ? ` (<a href="${esc(`${kbUrl.replace(/\/$/, "")}/${source.split("/").map(encodeURIComponent).join("/")}`)}">${esc(source)}</a>)` : ` (<code>${esc(source)}</code>)`) : "";
  return `<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Published by kbx from the knowledge base${where}. Edit the KB, not this page.</p></ac:rich-text-body></ac:structured-macro>`;
}

function pageLink(title: string, labelHtml: string): string {
  return `<ac:link><ri:page ri:content-title="${esc(title)}" /><ac:link-body>${labelHtml}</ac:link-body></ac:link>`;
}

/** Languages the Confluence code macro knows; anything else is shown without highlighting. */
const CODE_LANG: Record<string, string> = {
  js: "javascript", javascript: "javascript", jsx: "javascript", mjs: "javascript", ts: "typescript", typescript: "typescript", tsx: "typescript",
  java: "java", kotlin: "kotlin", kt: "kotlin", py: "python", python: "python", cs: "csharp", csharp: "csharp", go: "go", rb: "ruby", ruby: "ruby",
  sql: "sql", json: "json", yaml: "yaml", yml: "yaml", xml: "xml", html: "html", css: "css", sh: "bash", bash: "bash", shell: "bash", diff: "diff",
};

/** A diagram as the plan says: picture (attached to the page), its code folded under it, the code, or the Mermaid app's macro. */
function diagram(code: string, plan: DiagramPlan, pictures: Map<string, string>): string {
  const cdata = `<![CDATA[${code.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
  if (plan.mode === "macro" && plan.macro) return `<ac:structured-macro ac:name="${esc(plan.macro)}"><ac:plain-text-body>${cdata}</ac:plain-text-body></ac:structured-macro>`;
  if (plan.mode === "code" || !plan.drawn.has(code)) return codeMacro("mermaid", code);
  const file = diagramFile(code);
  pictures.set(file, code);
  const picture = `<p><ac:image ac:alt="Diagram"><ri:attachment ri:filename="${file}" /></ac:image></p>`;
  if (plan.mode === "picture") return picture;
  return `${picture}<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Diagram source (Mermaid)</ac:parameter><ac:rich-text-body>${codeMacro("mermaid", code)}</ac:rich-text-body></ac:structured-macro>`;
}

function codeMacro(lang: string, text: string): string {
  const l = lang.toLowerCase();
  const params =
    l === "mermaid" ? `<ac:parameter ac:name="title">Diagram (Mermaid)</ac:parameter>` : CODE_LANG[l] ? `<ac:parameter ac:name="language">${CODE_LANG[l]}</ac:parameter>` : "";
  // "]]>" cannot appear inside CDATA: split it across two sections
  return `<ac:structured-macro ac:name="code">${params}<ac:plain-text-body><![CDATA[${text.replace(/]]>/g, "]]]]><![CDATA[>")}]]></ac:plain-text-body></ac:structured-macro>`;
}

/** KB Markdown → Confluence storage format. KB markers, comments, the H1 and empty sections are dropped. */
export function toStorage(md: string, from: string, titleByPath: Map<string, string>, kbUrl?: string, plan?: DiagramPlan, pictures: Map<string, string> = new Map()): string {
  const text = dropEmptySections(
    md
      .replace(/^# .*\n?/m, "")
      .replace(/<!-- \/?kbx:auto:[\w.-]+ -->\n?/g, "")
      .replace(/<!--[\s\S]*?-->\n?/g, "")
      .replace(/^_Not summarised yet[^\n]*$/gm, ""),
  );
  const resolve = (url: string) => path.posix.normalize(path.posix.join(path.posix.dirname(from), decodeURIComponent(url.split("#")[0]!)));
  return mdToHtml(text, {
    xhtml: true,
    code: (lang, text) => (plan && lang.toLowerCase() === "mermaid" ? diagram(text, plan, pictures) : codeMacro(lang, text)),
    link: (label, url) => {
      if (/^(https?:|mailto:)/i.test(url)) return `<a href="${esc(url)}">${label}</a>`;
      if (/^[a-z][\w+.-]*:/i.test(url) || url.startsWith("#")) return label;
      const target = resolve(url);
      const title = titleByPath.get(target);
      if (title) return pageLink(title, label);
      if (kbUrl && !target.startsWith("..")) return `<a href="${esc(`${kbUrl.replace(/\/$/, "")}/${target.split("/").map(encodeURIComponent).join("/")}`)}">${label}</a>`;
      return label;
    },
    image: (alt, url) => (/^https?:/i.test(url) ? `<ac:image ac:alt="${esc(alt)}"><ri:url ri:value="${esc(url)}" /></ac:image>` : `<em>${esc(alt || "image")} (image in the KB: ${esc(resolve(url))})</em>`),
  });
}

function dropEmptySections(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && line.match(/^(#+) /);
    if (m) {
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      const next = lines[j]?.match(/^(#+) /);
      if (j >= lines.length || (next && next[1]!.length <= m[1]!.length)) continue;
    }
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------------------------------------------------------------------------- client

interface RemotePage {
  id: string;
  title: string;
  version: { number: number };
  metadata?: { labels?: { results?: { name: string }[] } };
  _links?: { webui?: string };
}

export class ConfluenceClient {
  private readonly api: string;
  constructor(
    private readonly http: Http,
    readonly config: ConfluenceConfig,
  ) {
    this.api = `${config.baseUrl.replace(/\/$/, "")}/rest/api`;
  }

  get label() {
    return `Confluence ${this.config.space}`;
  }

  url(p: RemotePage) {
    return p._links?.webui ? `${this.config.baseUrl.replace(/\/$/, "")}${p._links.webui}` : `${this.config.baseUrl.replace(/\/$/, "")}/pages/viewpage.action?pageId=${p.id}`;
  }

  /** undefined when the page no longer exists. */
  async get(id: string): Promise<RemotePage | undefined> {
    try {
      return await this.http.call<RemotePage>("GET", `${this.api}/content/${encodeURIComponent(id)}?expand=version`);
    } catch (e) {
      if (/→ 404:/.test((e as Error).message)) return undefined;
      throw e;
    }
  }

  async findByTitle(title: string): Promise<RemotePage | undefined> {
    const q = new URLSearchParams({ spaceKey: this.config.space, title, type: "page", expand: "version,metadata.labels" });
    return (await this.http.call<{ results: RemotePage[] }>("GET", `${this.api}/content?${q}`)).results[0];
  }

  /** File names attached to a page. */
  async attachments(pageId: string): Promise<Set<string>> {
    const r = await this.http.call<{ results: { title: string }[] }>("GET", `${this.api}/content/${encodeURIComponent(pageId)}/child/attachment?limit=500`);
    return new Set(r.results.map((a) => a.title));
  }

  async attach(pageId: string, name: string, data: Uint8Array): Promise<void> {
    await this.http.form(`${this.api}/content/${encodeURIComponent(pageId)}/child/attachment`, { name, data, type: "image/png" }, { "X-Atlassian-Token": "no-check" });
  }

  async create(p: PublishPage, parentId: string | undefined): Promise<RemotePage> {
    return this.http.call<RemotePage>("POST", `${this.api}/content`, {
      type: "page",
      title: p.title,
      space: { key: this.config.space },
      ...(parentId ? { ancestors: [{ id: parentId }] } : {}),
      body: { storage: { value: p.storage, representation: "storage" } },
      metadata: { labels: [{ prefix: "global", name: LABEL }] },
    });
  }

  async update(id: string, p: PublishPage, parentId: string | undefined, version: number): Promise<RemotePage> {
    return this.http.call<RemotePage>("PUT", `${this.api}/content/${encodeURIComponent(id)}`, {
      id,
      type: "page",
      title: p.title,
      space: { key: this.config.space },
      ...(parentId ? { ancestors: [{ id: parentId }] } : {}),
      body: { storage: { value: p.storage, representation: "storage" } },
      version: { number: version + 1, message: "Published by kbx" },
    });
  }
}

/** Where credentials are read from (first one set wins). They are never written to disk. */
export const CONFLUENCE_TOKEN_ENV = ["CONFLUENCE_API_TOKEN", "ATLASSIAN_API_TOKEN"];
export const CONFLUENCE_USER_ENV = ["CONFLUENCE_EMAIL", "ATLASSIAN_EMAIL"];

export function createConfluence(o: {
  config: ConfluenceConfig & { tokenEnv?: string; userEnv?: string };
  env?: Record<string, string | undefined>;
  fetch?: TrackerFetch;
  sleep?: (ms: number) => Promise<void>;
}): ConfluenceClient {
  const env = o.env ?? process.env;
  const names = o.config.tokenEnv ? [o.config.tokenEnv] : CONFLUENCE_TOKEN_ENV;
  const token = names.map((n) => env[n]).find(Boolean);
  if (!token) throw new Error(`confluence: set ${names.join(" or ")} (kbx never stores it)`);
  // Cloud: e-mail + API token (basic). Data Center: personal access token (bearer).
  const user = (o.config.userEnv ? [o.config.userEnv] : CONFLUENCE_USER_ENV).map((n) => env[n]).find(Boolean);
  const http = new Http(o.fetch ?? fetch, { Accept: "application/json", Authorization: user ? basic(user, token) : `Bearer ${token}` }, o.sleep);
  return new ConfluenceClient(http, o.config);
}

// ---------------------------------------------------------------------------- publish

export async function readPublishFile(store: KbStore): Promise<PublishFile | undefined> {
  try {
    return JSON.parse(await readFile(store.abs(`${PUBLISH_DIR}/confluence.json`), "utf8")) as PublishFile;
  } catch {
    return undefined;
  }
}

export async function publishConfluence(o: {
  store: KbStore;
  /** Not needed for a dry run, which plans from the publish file alone (nothing is read or sent). */
  client?: ConfluenceClient;
  config: ConfluenceConfig;
  product: string;
  kbUrl?: string;
  dryRun?: boolean;
  /** Replace pages edited in Confluence since the last publish. */
  force?: boolean;
  now?: () => string;
  log?: (m: string) => void;
  /** Draws diagrams as PNG pictures (by their code); without it, or for one it could not draw, the page shows the code. */
  draw?: (codes: string[]) => Promise<Map<string, Uint8Array>>;
}): Promise<PublishResult> {
  const now = o.now ?? (() => new Date().toISOString());
  const { nodes } = await o.store.loadAll();
  const docs = await readComposedDocs(o.store);
  const mode = diagramMode(o.config);
  // the pictures: a dry run assumes every diagram can be drawn (it sends nothing and draws nothing)
  let images = new Map<string, Uint8Array>();
  const codes = mode === "picture+code" || mode === "picture" ? [...new Set([...docs.map((d) => d.markdown), ...nodes.map((n) => n.body)].flatMap(mermaidBlocks))] : [];
  if (codes.length && !o.dryRun && o.draw) images = await o.draw(codes);
  const drawn = new Set(o.dryRun ? codes : [...images.keys()]);
  const pages = buildPages({ nodes, docs, product: o.product, config: o.config, kbUrl: o.kbUrl, diagrams: { mode, macro: o.config.mermaidMacro, drawn } });
  const prev = await readPublishFile(o.store);
  const file: PublishFile = prev && prev.space === o.config.space ? prev : { version: 1, space: o.config.space, pages: {} };
  const changes: PublishChange[] = [];
  const ids = new Map<string, string>();
  let unchanged = 0;
  if (!o.dryRun && !o.client) throw new Error("publishConfluence: a client is needed unless dryRun");

  for (const p of pages) {
    const parentId = p.parent ? ids.get(p.parent) : o.config.parentId;
    const hash = stableHash({ title: p.title, parent: p.parent ?? o.config.parentId ?? null, storage: p.storage });
    const e = file.pages[p.key];
    if (e && e.hash === hash) {
      // --force also restores pages edited in Confluence whose KB content did not change; the rest stay as they are
      const edited = o.force && !o.dryRun && (await o.client!.get(e.id).then((r) => !r || r.version.number !== e.version, () => true));
      if (!edited) {
        ids.set(p.key, e.id);
        unchanged++;
        continue;
      }
    }
    if (o.dryRun) {
      ids.set(p.key, e?.id ?? `new:${p.key}`);
      changes.push({ key: p.key, title: p.title, action: e ? "update" : "create", detail: e ? "content changed" : "new page", url: e?.url });
      continue;
    }
    if (p.parent && !parentId) {
      changes.push({ key: p.key, title: p.title, action: "error", detail: `parent page "${pages.find((x) => x.key === p.parent)?.title}" was not published` });
      continue;
    }
    const c = o.client!;
    try {
      let remote = e ? await c.get(e.id) : undefined;
      if (remote && e && remote.version.number !== e.version && !o.force) {
        ids.set(p.key, e.id);
        changes.push({ key: p.key, title: p.title, action: "conflict", detail: `edited in Confluence since the last publish (version ${remote.version.number}, published ${e.version}); move the edit into the KB, or rerun with --force to replace it`, url: e.url });
        continue;
      }
      let action: PublishAction = "update";
      if (!remote) {
        // first publish, or the page was deleted; a page with this title may still exist (titles are unique per space)
        const same = await c.findByTitle(p.title);
        if (same && !(same.metadata?.labels?.results ?? []).some((l) => l.name === LABEL)) {
          changes.push({ key: p.key, title: p.title, action: "conflict", detail: `a page titled "${p.title}" that kbx did not create already exists in ${o.config.space}; rename one of them or set export.confluence.rootTitle`, url: c.url(same) });
          continue;
        }
        remote = same;
      }
      // pictures first, so an updated page never shows a missing one; a new page gets them right after it is made
      const attach = async (pageId: string) => {
        if (!p.pictures?.size) return;
        const have = await c.attachments(pageId);
        for (const [name, code] of p.pictures) if (!have.has(name)) await c.attach(pageId, name, images.get(code)!);
      };
      if (remote) await attach(remote.id);
      const saved = remote ? await c.update(remote.id, p, parentId, remote.version.number) : await c.create(p, parentId);
      if (!remote) action = "create";
      ids.set(p.key, saved.id);
      const url = c.url(saved);
      if (!remote) {
        try {
          await attach(saved.id);
        } catch (err) {
          // made without its pictures: the next publish sends them (its hash is not recorded)
          file.pages[p.key] = { id: saved.id, title: p.title, version: saved.version.number, hash: "", url, publishedAt: now() };
          throw err;
        }
      }
      file.pages[p.key] = { id: saved.id, title: p.title, version: saved.version.number, hash, url, publishedAt: now() };
      changes.push({ key: p.key, title: p.title, action, detail: action === "create" ? "created" : "updated", url });
      o.log?.(`${action} ${p.title}`);
    } catch (err) {
      changes.push({ key: p.key, title: p.title, action: "error", detail: (err as Error).message });
    }
  }

  const keys = new Set(pages.map((p) => p.key));
  for (const [key, e] of Object.entries(file.pages))
    if (!keys.has(key)) changes.push({ key, title: e.title, action: "orphan", detail: "no longer in the KB; the page was left in Confluence (archive or delete it there)", url: e.url });

  if (!o.dryRun) {
    const out = o.store.abs(`${PUBLISH_DIR}/confluence.json`);
    await mkdir(path.dirname(out), { recursive: true });
    const sorted = Object.fromEntries(Object.entries(file.pages).sort(([a], [b]) => a.localeCompare(b)));
    await writeFile(out, JSON.stringify({ ...file, pages: sorted }, null, 2) + "\n", "utf8");
  }
  return { changes, unchanged, pages: pages.length };
}
