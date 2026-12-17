import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stableHash, WORK_ITEM_TYPES, type KbNode, type KbStore } from "@kbx/spec";
import { Http, basic } from "./http.js";
import { escHtml as esc, mdToHtml } from "./markup.js";
import type { TrackerFetch } from "./types.js";

/**
 * Publish the KB to Confluence (Cloud or Data Center) as a page tree, one way: KB → Confluence.
 *
 *   <product> knowledge base
 *   ├─ <product> · Documents      composed documents (BRD, HLD, LLD, test strategy…)
 *   ├─ <product> · Business       one parent per KB folder
 *   │   └─ <node pages>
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
  /** Only these node types. Default: every type. */
  types?: string[];
}

export const PUBLISH_DIR = "_meta/publish";
const LABEL = "kbx";

export interface PublishPage {
  /** Stable key: "root", "dir:<folder>", "doc:<name>" or a node id. */
  key: string;
  title: string;
  parent?: string;
  /** Confluence storage format (XHTML). */
  storage: string;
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

/** Composed documents in kb/_docs, in name order. */
export async function readComposedDocs(store: KbStore): Promise<ComposedDoc[]> {
  const dir = store.abs("_docs");
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(files.map(async (f) => ({ name: f.slice(0, -3), path: `_docs/${f}`, markdown: (await readFile(path.join(dir, f), "utf8")).replace(/\r\n?/g, "\n") })));
}

const FOLDER_TITLES: Record<string, string> = { api: "API", ux: "UX" };
const folderTitle = (f: string) => FOLDER_TITLES[f] ?? f.charAt(0).toUpperCase() + f.slice(1).replace(/-/g, " ");
const h1 = (md: string) => md.match(/^# (.+)$/m)?.[1]?.trim();

/** The page tree to publish, parents before children. Pure: no network. */
export function buildPages(o: { nodes: KbNode[]; docs: ComposedDoc[]; product: string; config: ConfluenceConfig; kbUrl?: string }): PublishPage[] {
  const c = o.config;
  const nodes = o.nodes
    .filter((n) => (c.work || !WORK_ITEM_TYPES.has(n.fm.type)) && (!c.types || c.types.includes(n.fm.type)))
    .sort((a, b) => a.path.localeCompare(b.path));
  const docs = c.docs === false ? [] : o.docs;
  // parts (kb/_parts: interactions, forms) are shown inside their pages, not published on their own
  const folders = [...new Set(nodes.map((n) => n.path.split("/")[0]!))].filter((f) => !f.startsWith("_")).sort();

  // titles are unique per space: product-prefixed section pages; duplicate titles get their id
  const rootTitle = c.rootTitle ?? `${o.product} knowledge base`;
  const sections = new Map<string, string>([...(docs.length ? [["dir:_docs", `${o.product} · Documents`] as const] : []), ...folders.map((f) => [`dir:${f}`, `${o.product} · ${folderTitle(f)}`] as const)]);
  const docTitle = new Map(docs.map((d) => [d.name, h1(d.markdown) ?? d.name]));
  const count = new Map<string, number>();
  for (const t of [rootTitle, ...sections.values(), ...docTitle.values(), ...nodes.map((n) => n.fm.title)]) count.set(t.toLowerCase(), (count.get(t.toLowerCase()) ?? 0) + 1);
  const nodeTitle = (n: KbNode) => (count.get(n.fm.title.toLowerCase())! > 1 ? `${n.fm.title} (${n.fm.id})` : n.fm.title);

  const titleByPath = new Map<string, string>();
  for (const n of nodes) titleByPath.set(n.path, nodeTitle(n));
  for (const d of docs) titleByPath.set(d.path, docTitle.get(d.name)!);

  const conv = (md: string, from: string) => toStorage(md, from, titleByPath, o.kbUrl);
  const pages: PublishPage[] = [];
  const childList = (titles: string[]) => (titles.length ? `<ul>${titles.map((t) => `<li>${pageLink(t, esc(t))}</li>`).join("")}</ul>` : "");

  pages.push({ key: "root", title: rootTitle, storage: banner(o.kbUrl) + childList([...sections.values()]) });
  if (docs.length) {
    pages.push({ key: "dir:_docs", title: sections.get("dir:_docs")!, parent: "root", storage: banner(o.kbUrl) + childList(docs.map((d) => docTitle.get(d.name)!)) });
    for (const d of docs) pages.push({ key: `doc:${d.name}`, title: docTitle.get(d.name)!, parent: "dir:_docs", storage: banner(o.kbUrl, d.path) + conv(d.markdown, d.path) });
  }
  for (const f of folders) {
    const inF = nodes.filter((n) => n.path.split("/")[0] === f);
    pages.push({ key: `dir:${f}`, title: sections.get(`dir:${f}`)!, parent: "root", storage: banner(o.kbUrl) + childList(inF.map(nodeTitle)) });
    for (const n of inF) {
      const facts = `<p><em>${esc(n.fm.type)} · ${esc(n.fm.status)}${n.fm.owner ? ` · owner ${esc(String(n.fm.owner))}` : ""} · </em><code>${esc(n.fm.id)}</code></p>`;
      pages.push({ key: n.fm.id, title: nodeTitle(n), parent: `dir:${f}`, storage: banner(o.kbUrl, n.path) + facts + conv(n.body, n.path) });
    }
  }
  return pages;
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

function codeMacro(lang: string, text: string): string {
  const l = lang.toLowerCase();
  const params =
    l === "mermaid" ? `<ac:parameter ac:name="title">Diagram (Mermaid)</ac:parameter>` : CODE_LANG[l] ? `<ac:parameter ac:name="language">${CODE_LANG[l]}</ac:parameter>` : "";
  // "]]>" cannot appear inside CDATA: split it across two sections
  return `<ac:structured-macro ac:name="code">${params}<ac:plain-text-body><![CDATA[${text.replace(/]]>/g, "]]]]><![CDATA[>")}]]></ac:plain-text-body></ac:structured-macro>`;
}

/** KB Markdown → Confluence storage format. KB markers, comments, the H1 and empty sections are dropped. */
export function toStorage(md: string, from: string, titleByPath: Map<string, string>, kbUrl?: string): string {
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
    code: codeMacro,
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
}): Promise<PublishResult> {
  const now = o.now ?? (() => new Date().toISOString());
  const { nodes } = await o.store.loadAll();
  const pages = buildPages({ nodes, docs: await readComposedDocs(o.store), product: o.product, config: o.config, kbUrl: o.kbUrl });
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
      const saved = remote ? await c.update(remote.id, p, parentId, remote.version.number) : await c.create(p, parentId);
      if (!remote) action = "create";
      ids.set(p.key, saved.id);
      const url = c.url(saved);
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
