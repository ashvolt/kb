import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, watch, type FSWatcher } from "node:fs";
import { networkInterfaces } from "node:os";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { serve, type ServerType } from "@hono/node-server";
import {
  EDGE_LABELS,
  EDGE_TYPES,
  FrontmatterSchema,
  NODE_STATUS,
  NODE_TYPES,
  WORK_ITEM_STATES,
  WORK_ITEM_TYPES,
  KbStore,
  autoBlockNames,
  getAutoBlock,
  makeId,
  nodePath,
  readManifest,
  type KbNode,
  type Manifest,
  type NodeType,
} from "@kbx/spec";
import { EXPORT_KINDS, EXPORT_MIME, exportFileName, type ExportFormat, type ExportKind, type ExportRequest, type StudioExporter } from "./export.js";
import { Graph, editableTemplate, loadBookData, layoutDir, layoutFiles, listLayouts, listTemplates, newLayoutPage, nodeDocs, parseTemplate, renderLayoutPage, type TemplateRef, renderTemplate, reportMarkdown, summaryOf, firstSentence, processModel, processMermaid, PROCESS_DIR, screenModel, SCREEN_DIR, findings, questions, decisionQueue, impactOf, impactMarkdown, prBlock, recordDecision, recordSignoff, signoffRows, signable, type ProcessEdits, type ScreenEdits } from "@kbx/docs";
import type { StudioFlow } from "./flow.js";
import { businessLens, technicalLens } from "./lens.js";
import { buildReport, isRun, localRecording, runKind, shotFile } from "./report.js";
import type { StudioInterview } from "./interview.js";
import { REPORT_NAMES, readReport, reportsOverview, setDecision, type ReportName } from "./reports.js";

export interface StudioOptions {
  kbRoot: string;
  port?: number;
  /** 127.0.0.1 by default. Anything else is "team server" mode and requires a token. */
  host?: string;
  /** Access token for team-server mode (generated when omitted). */
  token?: string;
  /** Who is editing; written nowhere yet, shown in the UI. Git identity is used later by @kbx/flow. */
  user?: string;
  /** Change requests (git branches, reviews, planning). Provided by the kbx CLI; the Changes view is hidden without it. */
  flow?: StudioFlow;
  /** Guided interview (kbx interview in the browser); hidden when absent. */
  interview?: StudioInterview;
  /** Playwright's HTML report of the last `kbx journeys run`, served at /report/ (the Runtime view links to it). */
  reportDir?: string;
  /**
   * The recordings folder of this machine (.kbx/recordings): real values, API data and screenshots for the
   * workflow report. Read only in local mode; a shared studio shows what the KB has.
   */
  recordingsDir?: string;
  /** This machine's security report folder (.kbx/reports). Read only in local mode; a shared studio shows its counts. */
  securityDir?: string;
  /** Word and PDF files of what people share (kbx export's writer, given by the CLI); no download buttons without it. */
  exporter?: StudioExporter;
}

export interface StudioHandle {
  url: string;
  /** With a wildcard host (0.0.0.0, ::): a link per network address of this machine, for sharing. */
  shareUrls: string[];
  token?: string;
  close(): Promise<void>;
}

const WEB_DIR = fileURLToPath(new URL("./web/", import.meta.url));
const ASSETS_DIR = "_assets";
const MAX_ASSET_BYTES = 15 * 1024 * 1024;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".json": "application/json",
  ".excalidraw": "application/json",
  ".wasm": "application/wasm",
  ".zip": "application/zip",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

/** In-memory snapshot of the KB, refreshed when files change on disk. */
class KbCache {
  private snap?: Promise<{ nodes: KbNode[]; raw: Map<string, string>; issues: { path: string; message: string }[] }>;
  constructor(readonly store: KbStore) {}
  invalidate() {
    this.snap = undefined;
  }
  get() {
    this.snap ??= (async () => {
      const { nodes, issues } = await this.store.loadAll();
      const raw = new Map<string, string>();
      await Promise.all(nodes.map(async (n) => raw.set(n.fm.id, await readFile(this.store.abs(n.path), "utf8"))));
      return { nodes, raw, issues };
    })();
    return this.snap;
  }
}

const rev = (raw: string) => createHash("sha1").update(raw).digest("hex").slice(0, 12);

export function createApp(opts: StudioOptions & { token?: string }) {
  const store = new KbStore(opts.kbRoot);
  const cache = new KbCache(store);
  const listeners = new Set<(paths: string[]) => void>();
  const app = new Hono();
  const remote = !isLoopback(opts.host ?? "127.0.0.1");

  // ---- security ------------------------------------------------------------
  app.use("*", async (c, next) => {
    // DNS-rebinding guard: in local mode only accept localhost Host headers
    if (!remote) {
      const host = (c.req.header("host") ?? "").replace(/:\d+$/, "");
      if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) return c.text("forbidden host", 403);
    }
    if (opts.token && !authorized(c, opts.token)) {
      if (c.req.path.startsWith("/api/")) return c.json({ error: "unauthorized" }, 401);
      return c.html(`<p>kbx studio: open the link printed in the terminal (it contains the access token).</p>`, 401);
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      // Cross-site requests cannot send custom headers without CORS preflight, which we never grant.
      if (c.req.header("x-kbx") !== "1") return c.json({ error: "missing x-kbx header" }, 403);
      const origin = c.req.header("origin");
      if (origin && new URL(origin).host !== c.req.header("host")) return c.json({ error: "cross-origin request" }, 403);
    }
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "no-referrer");
  });

  // ---- schema / manifest --------------------------------------------------
  app.get("/api/meta", async (c) => {
    const manifest = await readManifest(opts.kbRoot);
    return c.json({
      manifest,
      user: opts.user ?? null,
      mode: remote ? "team" : "local",
      types: Object.entries(NODE_TYPES).map(([name, t]) => ({ name, ...t, workItem: WORK_ITEM_TYPES.has(name as NodeType) })),
      edges: EDGE_TYPES.map((e) => ({ name: e, ...EDGE_LABELS[e] })),
      statuses: NODE_STATUS,
      workItemStates: WORK_ITEM_STATES,
      flow: !!opts.flow,
      interview: !!opts.interview,
      exports: !!opts.exporter,
      // CR actions commit, switch branches and push as the person running the studio: local mode only
      flowWrite: !!opts.flow && !remote,
    });
  });

  // ---- change requests (optional) ----------------------------------------------
  let flowQueue: Promise<unknown> = Promise.resolve();
  /** git operations must not interleave */
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = flowQueue.then(fn, fn);
    flowQueue = run.catch(() => undefined);
    return run;
  };
  const flowCall = async (c: Context, fn: (flow: StudioFlow) => Promise<unknown>, write = false) => {
    if (!opts.flow) return c.json({ error: "change requests are not available (start the studio with kbx studio inside a git repository)" }, 404);
    if (write && remote) return c.json({ error: "change-request actions run only in local mode (they commit and push as you)" }, 403);
    try {
      const r = await serial(() => fn(opts.flow!));
      if (write) cache.invalidate();
      return c.json(r as object);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409);
    }
  };
  const idParam = (c: Context) => {
    const id = c.req.param("id") ?? "";
    if (!/^CR-[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error("bad CR id");
    return id;
  };
  app.get("/api/flow/status", (c) => flowCall(c, (f) => f.status()));
  app.get("/api/flow/crs", (c) => flowCall(c, async (f) => ({ crs: await f.list() })));
  app.get("/api/flow/crs/:id", (c) => flowCall(c, (f) => f.detail(idParam(c))));
  app.post("/api/flow/crs", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { title?: string; summary?: string };
    if (!b.title?.trim()) return c.json({ error: "title required" }, 400);
    return flowCall(c, (f) => f.open({ title: b.title!.trim().slice(0, 200), summary: b.summary?.slice(0, 5000) }), true);
  });
  app.post("/api/flow/crs/:id/:action", async (c) => {
    const action = c.req.param("action");
    const b = (await c.req.json().catch(() => ({}))) as { by?: string[] };
    return flowCall(
      c,
      (f) => {
        const id = idParam(c);
        switch (action) {
          case "switch":
            return f.switchTo(id);
          case "submit":
            return f.submit(id);
          case "approve":
            return f.approve(id, Array.isArray(b.by) ? b.by.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : undefined);
          case "plan":
            return f.plan(id);
          case "accept":
            return f.accept(id);
          default:
            throw new Error(`unknown action ${action}`);
        }
      },
      true,
    );
  });
  app.post("/api/flow/sync", (c) => flowCall(c, (f) => f.sync(), true));

  // ---- guided interview (optional) -----------------------------------------
  // answers write KB nodes like any page edit, so they are allowed in team mode too (with the token)
  app.get("/api/interview", async (c) => {
    if (!opts.interview) return c.json({ error: "the interview is not available" }, 404);
    return c.json(await opts.interview.state());
  });
  app.post("/api/interview", async (c) => {
    if (!opts.interview) return c.json({ error: "the interview is not available" }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { key?: unknown; text?: unknown };
    if (typeof b.key !== "string" || !/^[a-z-]+(:[A-Z]+-[a-z0-9][a-z0-9-]*)?$/.test(b.key)) return c.json({ error: "bad question key" }, 400);
    if (typeof b.text !== "string" || b.text.length > 20_000) return c.json({ error: "text required (at most 20000 characters)" }, 400);
    try {
      const r = await serial(() => opts.interview!.answer(b.key as string, b.text as string));
      cache.invalidate();
      return c.json(r);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409);
    }
  });

  // ---- nodes ---------------------------------------------------------------
  app.get("/api/nodes", async (c) => {
    const { nodes, issues } = await cache.get();
    return c.json({
      nodes: nodes.map((n) => ({
        id: n.fm.id,
        type: n.fm.type,
        title: n.fm.title,
        status: n.fm.status,
        confidence: n.fm.confidence,
        origin: n.fm.origin,
        owner: n.fm.owner ?? null,
        tags: n.fm.tags,
        state: (n.fm.attrs.state as string | undefined) ?? null,
        assignee: (n.fm.attrs.assignee as string | undefined) ?? null,
        path: n.path,
        summary: firstSentence(summaryOf(n)),
      })),
      issues,
    });
  });

  app.get("/api/nodes/:id", async (c) => {
    const { nodes, raw } = await cache.get();
    const n = nodes.find((x) => x.fm.id === c.req.param("id"));
    if (!n) return c.json({ error: "not found" }, 404);
    const incoming = nodes.flatMap((o) =>
      Object.entries(o.fm.edges).flatMap(([rel, ids]) => ((ids ?? []).includes(n.fm.id) ? [{ rel, id: o.fm.id, title: o.fm.title, type: o.fm.type }] : [])),
    );
    return c.json({ fm: n.fm, body: n.body, path: n.path, rev: rev(raw.get(n.fm.id)!), incoming });
  });

  /** Save a node. Generated (auto) block contents must be unchanged; removing a block's markers = taking ownership. */
  app.put("/api/nodes/:id", async (c) => {
    const id = c.req.param("id");
    const input = (await c.req.json()) as { fm: unknown; body: string; rev: string };
    const { nodes } = await cache.get();
    const cur = nodes.find((x) => x.fm.id === id);
    if (!cur) return c.json({ error: "not found" }, 404);
    const disk = await readFile(store.abs(cur.path), "utf8");
    if (rev(disk) !== input.rev) return c.json({ error: "conflict", message: "This page changed on disk since you opened it." }, 409);

    const parsed = FrontmatterSchema.safeParse(input.fm);
    if (!parsed.success) return c.json({ error: "invalid", message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 422);
    const fm = parsed.data;
    if (fm.id !== cur.fm.id || fm.type !== cur.fm.type) return c.json({ error: "invalid", message: "id and type cannot change" }, 422);
    if (typeof input.body !== "string") return c.json({ error: "invalid", message: "body must be a string" }, 422);

    for (const name of autoBlockNames(input.body)) {
      if (getAutoBlock(input.body, name) !== getAutoBlock(cur.body, name))
        return c.json({ error: "invalid", message: `generated section "${name}" was modified; take ownership of it first` }, 422);
    }

    fm.updated = new Date().toISOString().slice(0, 10);
    await store.write({ fm, body: input.body, path: cur.path });
    cache.invalidate();
    const fresh = await readFile(store.abs(cur.path), "utf8");
    return c.json({ ok: true, rev: rev(fresh) });
  });

  app.post("/api/nodes", async (c) => {
    const input = (await c.req.json()) as { type: string; title: string; status?: string; edges?: Record<string, string[]>; attrs?: Record<string, unknown> };
    if (!(input.type in NODE_TYPES)) return c.json({ error: "invalid", message: `unknown type ${input.type}` }, 422);
    const title = String(input.title ?? "").trim();
    if (!title) return c.json({ error: "invalid", message: "title is required" }, 422);
    const type = input.type as NodeType;
    const { nodes } = await cache.get();
    const taken = new Set(nodes.map((n) => n.fm.id));
    let id = makeId(type, title);
    for (let i = 2; taken.has(id); i++) id = `${makeId(type, title)}-${i}`;
    const parsed = FrontmatterSchema.safeParse({
      id,
      type,
      title,
      status: input.status ?? "proposed",
      confidence: 1,
      origin: "human",
      edges: input.edges ?? {},
      attrs: input.attrs ?? (WORK_ITEM_TYPES.has(type) ? { state: "backlog" } : {}),
      updated: new Date().toISOString().slice(0, 10),
    });
    if (!parsed.success) return c.json({ error: "invalid", message: parsed.error.issues.map((i) => i.message).join("; ") }, 422);
    const body = `# ${title}\n\n## Summary\n\n\n## Notes\n`;
    await store.write({ fm: parsed.data, body, path: nodePath(type, id) });
    cache.invalidate();
    return c.json({ ok: true, id });
  });

  // ---- composed documents -------------------------------------------------
  // templates, and the documents per-node templates make (one BRD per capability, one page per CR)
  app.get("/api/docs", async (c) => {
    const templates = await listTemplates(opts.kbRoot);
    const each = new Map<string, string>();
    for (const t of templates) {
      try {
        const e = parseTemplate(await readFile(t.file, "utf8")).meta.each;
        if (e) each.set(t.name, e);
      } catch {
        // a broken template still lists; rendering it shows the error
      }
    }
    const { nodes } = await cache.get();
    const graph = new Graph(nodes);
    const docs = await nodeDocs(new Map(templates.map((t) => [t.name, t])), [...each.keys()], graph);
    const title = new Map(nodes.map((n) => [n.fm.id, n.fm.title]));
    return c.json({
      templates: templates.map(({ name, title, source }) => ({ name, title, source, ...(each.has(name) ? { each: each.get(name) } : {}) })),
      nodeDocs: [...docs].flatMap(([id, ds]) => ds.map((d) => ({ template: d.template, label: d.label, id, title: title.get(id) ?? id, name: d.path.replace(/^_docs\//, "").replace(/\.md$/, "") }))).sort((a, b) => a.template.localeCompare(b.template) || a.title.localeCompare(b.title)),
    });
  });

  // a template by name, or a per-node document by its path under _docs/ (capabilities/CAP-x/brd, crs/CR-1)
  const renderDoc = async (name: string) => {
    const templates = await listTemplates(opts.kbRoot);
    const manifest = (await readManifest(opts.kbRoot)) ?? ({ spec: "0.1.0", product: "kb", view: "as-is", docs: [] } as unknown as Manifest);
    const { nodes } = await cache.get();
    const graph = new Graph(nodes);
    const byName = new Map(templates.map((t) => [t.name, t]));
    const docs = await nodeDocs(byName, templates.map((t) => t.name), graph);
    let t = byName.get(name);
    let self: (typeof nodes)[number] | undefined;
    let outPath = name === "index" ? "index.md" : `_docs/${name}.md`;
    if (t && !name.includes("/")) {
      // a template that says where its document goes (application/brd.md)
      const single = [...docs.values()].flat().find((d) => d.single && d.template === name);
      if (single) outPath = single.path;
    } else {
      const hit = [...docs].flatMap(([id, ds]) => ds.map((d) => ({ id, d }))).find((x) => x.d.path === outPath);
      if (!hit) return undefined;
      t = byName.get(hit.d.template);
      self = hit.d.single ? undefined : nodes.find((n) => n.fm.id === hit.id);
      if (!t || (!self && !hit.d.single)) return undefined;
    }
    const r = renderTemplate(await readFile(t.file, "utf8"), { nodes, graph, manifest, outPath, templateName: t.name, self, docs, book: await loadBookData(opts.kbRoot) });
    return { name, template: t.name, title: self ? `${t.title}: ${self.fm.title}` : t.title, path: outPath, markdown: r.markdown, warnings: r.warnings };
  };
  app.get("/api/docs/:name", async (c) => {
    const d = await renderDoc(c.req.param("name"));
    return d ? c.json(d) : c.json({ error: "not found" }, 404);
  });
  app.get("/api/doc", async (c) => {
    const d = await renderDoc(c.req.query("path") ?? "");
    return d ? c.json(d) : c.json({ error: "not found" }, 404);
  });

  // ---- editing the templates behind documents and tree pages: saved as the KB's override in kb/_templates/
  const templateRef = (c: Context): TemplateRef | undefined => {
    const doc = c.req.query("doc");
    if (doc) return { doc };
    const layout = c.req.query("layout");
    const p = layoutPath(c.req.query("path"));
    return layout && /^[a-z0-9][a-z0-9-]*$/i.test(layout) && p ? { layout, path: p } : undefined;
  };
  app.get("/api/template", async (c) => {
    const ref = templateRef(c);
    const t = ref && (await editableTemplate(opts.kbRoot, ref));
    if (!t) return c.json({ error: "not found" }, 404);
    return c.json({ ...t, rev: rev(t.text) });
  });
  app.put("/api/template", async (c) => {
    const ref = templateRef(c);
    const t = ref && (await editableTemplate(opts.kbRoot, ref));
    if (!t) return c.json({ error: "not found" }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { text?: unknown; rev?: unknown };
    if (typeof b.text !== "string" || b.text.length > 1_000_000) return c.json({ error: "invalid", message: "text required (at most 1 MB)" }, 422);
    try {
      parseTemplate(b.text);
    } catch (e) {
      return c.json({ error: "invalid", message: `front matter: ${(e as Error).message}` }, 422);
    }
    if (rev(t.text) !== b.rev) return c.json({ error: "conflict", message: "This template changed on disk since you opened it." }, 409);
    const abs = store.abs(t.path);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, b.text, "utf8");
    return c.json({ ok: true, rev: rev(b.text) });
  });
  /** Back to the built-in: removes the KB's override. */
  app.delete("/api/template", async (c) => {
    const ref = templateRef(c);
    const t = ref && (await editableTemplate(opts.kbRoot, ref));
    if (!t) return c.json({ error: "not found" }, 404);
    if (!t.builtin) return c.json({ error: "invalid", message: "This template is the KB's own: there is no built-in to go back to." }, 422);
    await rm(store.abs(t.path), { force: true });
    return c.json({ ok: true });
  });

  // ---- documentation trees (layouts, e.g. the SDLC tree in kb/_sdlc) ---------
  // READMEs render live from the KB (read-only: change the KB); templates, samples and people's pages are editable.
  const layoutName = (c: Context) => {
    const name = c.req.param("name") ?? "";
    return /^[a-z0-9][a-z0-9-]*$/i.test(name) ? name : undefined;
  };
  const layoutPath = (p: string | undefined) => {
    if (!p) return undefined;
    const norm = path.posix.normalize(p.replace(/\\/g, "/"));
    if (norm.startsWith("..") || path.posix.isAbsolute(norm) || norm.includes("\0") || !norm.endsWith(".md")) return undefined;
    return norm;
  };
  const manifestOrEmpty = async () => (await readManifest(opts.kbRoot)) ?? ({ spec: "0.1.0", product: "kb", view: "as-is", docs: [], layouts: [] } as unknown as Manifest);

  app.get("/api/layouts", async (c) => {
    const manifest = await readManifest(opts.kbRoot);
    const inKb = new Set(manifest?.layouts ?? []);
    const layouts = (await listLayouts(opts.kbRoot)).map((l) => ({ name: l.name, source: l.source, dir: layoutDir(l.name), inKb: inKb.has(l.name), written: existsSync(store.abs(layoutDir(l.name))) }));
    return c.json({ layouts });
  });

  app.get("/api/layouts/:name/files", async (c) => {
    const name = layoutName(c);
    const files = name && (await layoutFiles(opts.kbRoot, name));
    if (!files) return c.json({ error: "not found" }, 404);
    return c.json({ name, dir: layoutDir(name!), files });
  });

  app.get("/api/layouts/:name/page", async (c) => {
    const name = layoutName(c);
    const p = layoutPath(c.req.query("path"));
    if (!name || !p) return c.json({ error: "bad path" }, 400);
    const { nodes } = await cache.get();
    const page = await renderLayoutPage({ store, manifest: await manifestOrEmpty(), name, path: p, nodes });
    if (!page) return c.json({ error: "not found" }, 404);
    return c.json({ ...page, rev: rev(page.markdown) });
  });

  app.put("/api/layouts/:name/page", async (c) => {
    const name = layoutName(c);
    const p = layoutPath(c.req.query("path"));
    if (!name || !p) return c.json({ error: "bad path" }, 400);
    const b = (await c.req.json().catch(() => ({}))) as { markdown?: unknown; rev?: unknown };
    if (typeof b.markdown !== "string" || b.markdown.length > 1_000_000) return c.json({ error: "invalid", message: "markdown required (at most 1 MB)" }, 422);
    const cur = await renderLayoutPage({ store, manifest: await manifestOrEmpty(), name, path: p, nodes: [] });
    if (!cur) return c.json({ error: "not found" }, 404);
    if (!cur.editable) return c.json({ error: "invalid", message: "This page is rebuilt from the KB on every run: change the KB pages it lists instead." }, 422);
    if (rev(cur.markdown) !== b.rev) return c.json({ error: "conflict", message: "This page changed on disk since you opened it." }, 409);
    const abs = store.abs(cur.out);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, b.markdown, "utf8");
    return c.json({ ok: true, rev: rev(b.markdown) });
  });

  /** Add a page to a layout folder, started from the folder's template. */
  app.post("/api/layouts/:name/pages", async (c) => {
    const name = layoutName(c);
    const b = (await c.req.json().catch(() => ({}))) as { folder?: unknown; title?: unknown };
    const title = typeof b.title === "string" ? b.title.trim().slice(0, 200) : "";
    const folder = typeof b.folder === "string" ? b.folder.replace(/\/+$/, "") : "";
    if (!name || !title) return c.json({ error: "invalid", message: "title required" }, 422);
    const files = await layoutFiles(opts.kbRoot, name);
    if (!files?.some((f) => f.path === `${folder}/README.md` && f.kind !== "document")) return c.json({ error: "invalid", message: "not a folder of this tree" }, 422);
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "page";
    let rel = `${folder}/${slug}.md`;
    for (let i = 2; existsSync(store.abs(`${layoutDir(name)}/${rel}`)) || files.some((f) => f.path === rel); i++) rel = `${folder}/${slug}-${i}.md`;
    const abs = store.abs(`${layoutDir(name)}/${rel}`);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, await newLayoutPage(opts.kbRoot, name, folder, title), "utf8");
    return c.json({ ok: true, path: rel });
  });

  // ---- graph & search -------------------------------------------------------
  app.get("/api/graph", async (c) => {
    const { nodes } = await cache.get();
    const ids = new Set(nodes.map((n) => n.fm.id));
    const edges = nodes.flatMap((n) =>
      Object.entries(n.fm.edges).flatMap(([rel, ts]) => (ts ?? []).filter((t) => ids.has(t)).map((t) => ({ source: n.fm.id, target: t, rel }))),
    );
    // what shows each feature and capability working, for the graph's coverage colours
    const lens = businessLens(nodes);
    const coverage: Record<string, string> = {};
    const order = ["test-failed", "none", "walked", "recorded", "test-passed"];
    for (const cap of lens.capabilities) {
      for (const f of cap.features) coverage[f.id] = f.coverage;
      // a capability is as well shown as its least shown feature
      if (cap.features.length) coverage[cap.id] = cap.features.map((f) => f.coverage as string).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0]!;
    }
    for (const f of lens.unassigned) coverage[f.id] = f.coverage;
    return c.json({ nodes: nodes.map((n) => ({ id: n.fm.id, type: n.fm.type, title: n.fm.title, status: n.fm.status, ...(coverage[n.fm.id] ? { coverage: coverage[n.fm.id] } : {}) })), edges });
  });

  // ---- reports: speed, technical debt, security --------------------------------
  const securityDir = remote ? undefined : opts.securityDir;
  const reportName = (c: { req: { param: (k: string) => string } }) => {
    const n = c.req.param("name");
    return (REPORT_NAMES as readonly string[]).includes(n) ? (n as ReportName) : undefined;
  };
  app.get("/api/reports", async (c) => c.json({ reports: await reportsOverview(opts.kbRoot, securityDir) }));
  app.get("/api/reports/:name", async (c) => {
    const name = reportName(c);
    if (!name) return c.json({ error: "no such report: sla, debt or security" }, 404);
    return c.json(await readReport(opts.kbRoot, name, securityDir));
  });
  app.post("/api/reports/:name/decisions", async (c) => {
    const name = reportName(c);
    if (!name) return c.json({ error: "no such report: sla, debt or security" }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { ids?: unknown; status?: unknown; level?: unknown; note?: unknown };
    try {
      await setDecision(opts.kbRoot, name, Array.isArray(body.ids) ? body.ids.map(String) : [], {
        status: typeof body.status === "string" ? body.status : undefined,
        level: typeof body.level === "string" || body.level === null ? (body.level as string | null) : undefined,
        note: typeof body.note === "string" ? body.note : undefined,
      }, opts.user);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
    return c.json(await readReport(opts.kbRoot, name, securityDir));
  });

  app.get("/api/search", async (c) => {
    const q = (c.req.query("q") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!q.length) return c.json({ results: [] });
    const { nodes } = await cache.get();
    const results = nodes
      .map((n) => {
        const hay = `${n.fm.title}\n${n.fm.id}\n${n.body}`.toLowerCase();
        if (!q.every((t) => hay.includes(t))) return undefined;
        const score = q.filter((t) => n.fm.title.toLowerCase().includes(t)).length;
        const i = n.body.toLowerCase().indexOf(q[0]!);
        return { id: n.fm.id, type: n.fm.type, title: n.fm.title, score, snippet: i < 0 ? "" : n.body.slice(Math.max(0, i - 50), i + 80).replace(/\s+/g, " ") };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, 50);
    return c.json({ results });
  });

  // ---- assets (drawings, images) ------------------------------------------
  app.get("/api/assets/*", async (c) => {
    const rel = assetPath(c);
    if (!rel) return c.json({ error: "bad path" }, 400);
    const abs = store.abs(rel);
    if (!existsSync(abs)) return c.json({ error: "not found" }, 404);
    // Assets are user content (SVGs can carry script): never let them run as a page on this origin.
    return c.body(new Uint8Array(await readFile(abs)), 200, {
      "content-type": MIME[path.extname(abs).toLowerCase()] ?? "application/octet-stream",
      "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; sandbox",
      "cache-control": "no-cache",
    });
  });

  app.put("/api/assets/*", async (c) => {
    const rel = assetPath(c);
    if (!rel) return c.json({ error: "bad path" }, 400);
    const buf = Buffer.from(await c.req.arrayBuffer());
    if (buf.length > MAX_ASSET_BYTES) return c.json({ error: "too large" }, 413);
    const abs = store.abs(rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, buf);
    return c.json({ ok: true, path: rel });
  });

  // ---- runtime: recorded sessions and test runs ------------------------------
  // two lenses on one graph: capabilities → features → runs, and services → modules → what they hold
  app.get("/api/lens/:name", async (c) => {
    const { nodes } = await store.loadAll();
    const name = c.req.param("name");
    if (name === "business") return c.json(businessLens(nodes));
    if (name === "technical") return c.json(technicalLens(nodes));
    return c.json({ error: `no lens "${name}": business or technical` }, 404);
  });

  app.get("/api/runtime", async (c) => {
    const { nodes } = await store.loadAll();
    type Step = { kind?: string; status?: number; failed?: string };
    const runs = nodes
      .filter((n) => isRun(n) && n.fm.status !== "stale")
      .map((n) => {
        const a = n.fm.attrs as Record<string, unknown>;
        const steps = (Array.isArray(a.steps) ? a.steps : []) as Step[];
        const calls = steps.filter((x) => x.kind === "call");
        const outcome = a.outcome as { status: string; error?: string; durationMs?: number; ranAt?: string } | undefined;
        return {
          id: n.fm.id,
          title: n.fm.title,
          kind: runKind(n),
          source: a.source,
          file: a.file,
          role: a.role,
          at: outcome?.ranAt ?? (a.recordedAt as string | undefined) ?? n.fm.updated,
          durationMs: outcome?.durationMs ?? (a.durationMs as number | undefined),
          outcome: outcome?.status,
          error: outcome?.error,
          steps: steps.length - calls.length,
          calls: calls.length,
          failedCalls: calls.filter((x) => x.failed || (x.status ?? 0) >= 400).length,
          pages: (n.fm.edges.navigates_to ?? []).length,
        };
      })
      .sort((x, y) => String(y.at ?? "").localeCompare(String(x.at ?? "")));
    const report = !!opts.reportDir && existsSync(path.join(opts.reportDir, "index.html"));
    return c.json({ runs, report });
  });

  // one run as a workflow report. Real values, API data and the recording's screenshots are served to
  // this machine only, never by a shared studio
  const recordings = remote ? undefined : opts.recordingsDir;
  const runOf = async (id: string) => {
    const { nodes } = await cache.get();
    const flow = nodes.find((x) => x.fm.id === id);
    return flow && isRun(flow) ? { flow, nodes } : undefined;
  };
  app.get("/api/report/:id", async (c) => {
    const id = c.req.param("id");
    const r = await runOf(id);
    if (!r) return c.json({ error: `no recorded workflow "${id}"` }, 404);
    c.header("cache-control", "no-store");
    return c.json(
      buildReport(r.flow, new Map(r.nodes.map((x) => [x.fm.id, x])), {
        local: await localRecording(r.flow, recordings),
        values: c.req.query("values") === "real" ? "real" : "masked",
        shotUrl: (n) => `/api/report/${encodeURIComponent(id)}/shot/${n}`,
        assetUrl: (p) => `/api/assets/${p.replace(/^_assets\//, "").split("/").map(encodeURIComponent).join("/")}`,
      }),
    );
  });
  app.get("/api/report/:id/shot/:n", async (c) => {
    const r = await runOf(c.req.param("id"));
    const local = r && (await localRecording(r.flow, recordings));
    const file = local && shotFile(local, Number(c.req.param("n")));
    if (!file) return c.text("not found", 404);
    return c.body(new Uint8Array(await readFile(file)), 200, { "content-type": "image/jpeg", "cache-control": "no-store", "cross-origin-resource-policy": "same-origin" });
  });

  // ---- the screen model: a screen's parts, what each is, its actions, and the ways in (book structure, P1)
  // ---- the findings register, the questions queue and the impact of a change (book structure, P4)
  const register = async () => {
    const { nodes } = await cache.get();
    const g = new Graph(nodes);
    const book = await loadBookData(opts.kbRoot);
    const fs = findings(g, book.findings);
    const qs = questions(g, { data: book.screens, decisions: book.findings });
    return { g, book, fs, qs };
  };
  app.get("/api/findings", async (c) => {
    const { fs, qs } = await register();
    const view = c.req.query("view") === "developer" ? "developer" : "business";
    return c.json({ findings: fs, questions: qs, queue: decisionQueue(fs, qs, view) });
  });
  app.post("/api/findings/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^(FND|Q)-[a-z0-9][a-z0-9-]*$/.test(id)) return c.json({ error: "a finding (FND-…) or question (Q-…) id" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { status?: string; answer?: string; note?: string };
    const { g, book } = await register();
    const r = await recordDecision(opts.kbRoot, g, id, { status: typeof body.status === "string" ? body.status : undefined, answer: typeof body.answer === "string" ? body.answer : undefined, note: typeof body.note === "string" ? body.note : undefined, by: opts.user }, { data: book.screens, decisions: book.findings });
    return "error" in r ? c.json(r, 400) : c.json(r);
  });
  app.get("/api/impact", async (c) => {
    const q = (c.req.query("q") ?? "").slice(0, 300);
    if (!q.trim()) return c.json({ error: "q: a file, function, API, route, table or page id" }, 400);
    const { g, book, fs } = await register();
    const r = impactOf(g, q, { data: book.screens, findings: fs, signed: book.signoffs });
    return c.json({ impact: r, business: impactMarkdown(r, "business"), developer: impactMarkdown(r, "developer"), pr: prBlock(r) });
  });

  // sign-off per layer (P6): kept in kb/_signoffs/signoffs.json, asked again only when its own layer changes
  app.get("/api/signoffs", async (c) => {
    const { g, book } = await register();
    return c.json({ signoffs: signoffRows(g, book.signoffs ?? {}, book.screens), signable: signable(g, book.screens) });
  });
  app.post("/api/signoff", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { id?: string; layer?: string; note?: string; remove?: boolean };
    if (typeof body.id !== "string" || !/^[A-Z]+-[A-Za-z0-9._-]+(#[a-z0-9-]+)?$/.test(body.id)) return c.json({ error: "id: a screen, part (PAGE-x#part), feature, capability, rule or object id" }, 400);
    const { g, book } = await register();
    const r = await recordSignoff(opts.kbRoot, g, body.id, String(body.layer ?? "business"), { by: opts.user, note: typeof body.note === "string" ? body.note : undefined, remove: body.remove === true, data: book.screens });
    return "error" in r ? c.json(r, 400) : c.json(r);
  });

  // people's names, owners and confirmations for a screen's parts are kept in kb/_screens/<screen>.json (P3)
  const screenFile = (id: string) => path.join(opts.kbRoot, SCREEN_DIR, `${id}.json`);
  const screenOf = async (id: string) => {
    const { nodes } = await cache.get();
    const book = await loadBookData(opts.kbRoot);
    return screenModel(new Graph(nodes), id, { data: book.screens });
  };
  app.get("/api/screen/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^PAGE-[a-z0-9][a-z0-9-]*$/.test(id)) return c.json({ error: "a screen id (PAGE-…)" }, 400);
    const m = await screenOf(id);
    return m ? c.json(m) : c.json({ error: "no such screen" }, 404);
  });
  app.post("/api/screen/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^PAGE-[a-z0-9][a-z0-9-]*$/.test(id)) return c.json({ error: "a screen id (PAGE-…)" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { op?: string; part?: string; name?: string; owner?: string };
    const m = await screenOf(id);
    if (!m) return c.json({ error: "no such screen" }, 404);
    const parts = new Set<string>(["screen"]);
    const walk = (rs: typeof m.regions) => rs.forEach((r) => (parts.add(r.id), walk(r.regions)));
    walk(m.regions);
    const part = typeof body.part === "string" && parts.has(body.part) ? body.part : undefined;
    if (!part) return c.json({ error: "part: the id of a part of this screen, or \"screen\"" }, 400);
    let e: ScreenEdits = {};
    try {
      e = JSON.parse(await readFile(screenFile(id), "utf8")) as ScreenEdits;
    } catch {
      /* none yet */
    }
    switch (body.op) {
      case "rename": {
        const text = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
        e.rename = { ...e.rename };
        if (text) e.rename[part] = text;
        else delete e.rename[part];
        break;
      }
      case "owner": {
        const o = typeof body.owner === "string" ? body.owner : "";
        const { nodes } = await cache.get();
        const ok = o === "navigation" || nodes.some((n) => n.fm.id === o && (n.fm.type === "Capability" || n.fm.type === "Feature"));
        if (o && !ok) return c.json({ error: "owner: a capability or feature id, or navigation" }, 400);
        e.owner = { ...e.owner };
        if (o) e.owner[part] = o;
        else delete e.owner[part];
        break;
      }
      case "confirm":
        e.confirmed = { ...e.confirmed, [part]: { ...(opts.user ? { by: opts.user } : {}), at: new Date().toISOString().slice(0, 10) } };
        break;
      case "unconfirm":
        e.confirmed = { ...e.confirmed };
        delete e.confirmed[part];
        break;
      default:
        return c.json({ error: "op: rename, owner, confirm or unconfirm" }, 400);
    }
    await mkdir(path.dirname(screenFile(id)), { recursive: true });
    await writeFile(screenFile(id), `${JSON.stringify(e, null, 2)}\n`, "utf8");
    return c.json(await screenOf(id));
  });

  // ---- process diagrams: a feature's business process, and people's edits to it (kb/_process/<feature>.json)
  const processFile = (id: string) => path.join(opts.kbRoot, PROCESS_DIR, `${id}.json`);
  const readEdits = async (id: string): Promise<ProcessEdits> => {
    try {
      return JSON.parse(await readFile(processFile(id), "utf8")) as ProcessEdits;
    } catch {
      return {};
    }
  };
  const processOf = async (id: string) => {
    const { nodes } = await cache.get();
    const book = await loadBookData(opts.kbRoot);
    const m = processModel(new Graph(nodes), id, { data: book.process, claims: book.understanding?.workflows });
    return m && { model: m, mermaid: processMermaid(m), edits: await readEdits(id) };
  };
  app.get("/api/process/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^FEAT-[a-z0-9][a-z0-9-]*$/.test(id)) return c.json({ error: "a feature id (FEAT-…)" }, 400);
    const p = await processOf(id);
    return p ? c.json(p) : c.json({ error: "no process: the feature has no screen in the KB" }, 404);
  });
  app.post("/api/process/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^FEAT-[a-z0-9][a-z0-9-]*$/.test(id)) return c.json({ error: "a feature id (FEAT-…)" }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { op?: string; box?: string; label?: string };
    const box = typeof body.box === "string" && /^[\w-]{1,200}$/.test(body.box) ? body.box : undefined;
    const text = typeof body.label === "string" ? body.label.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (!box) return c.json({ error: "box: the id of a box" }, 400);
    const e = await readEdits(id);
    const at = new Date().toISOString().slice(0, 10);
    switch (body.op) {
      case "rename":
        e.rename = { ...e.rename };
        if (text) e.rename[box] = text;
        else delete e.rename[box];
        break;
      case "hide":
        e.hide = [...new Set([...(e.hide ?? []), box])];
        break;
      case "show":
        e.hide = (e.hide ?? []).filter((x) => x !== box);
        break;
      case "confirm":
        e.confirmed = { ...e.confirmed, [box]: { ...(opts.user ? { by: opts.user } : {}), at } };
        break;
      case "unconfirm":
        e.confirmed = { ...e.confirmed };
        delete e.confirmed[box];
        break;
      case "add": {
        if (!text) return c.json({ error: "label: what the step is" }, 400);
        const nid = `U_${text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "step"}`;
        e.add = [...(e.add ?? []).filter((x) => x.id !== nid), { id: nid, label: text, after: box }];
        break;
      }
      case "remove":
        e.add = (e.add ?? []).filter((x) => x.id !== box);
        break;
      default:
        return c.json({ error: "op: rename, hide, show, confirm, unconfirm, add or remove" }, 400);
    }
    await mkdir(path.dirname(processFile(id)), { recursive: true });
    await writeFile(processFile(id), `${JSON.stringify(e, null, 2)}\n`, "utf8");
    const p = await processOf(id);
    return p ? c.json(p) : c.json({ error: "no process" }, 404);
  });

  // ---- Word and PDF downloads -------------------------------------------------
  // what people share: documents, a workflow report's business view (masked), the speed and debt reports.
  // One at a time: each starts the headless browser that draws the diagrams.
  let exportQueue: Promise<unknown> = Promise.resolve();
  const today = () => new Date().toISOString().slice(0, 10);
  const exportRequest = async (kind: ExportKind, name: string): Promise<ExportRequest | string> => {
    const product = (await readManifest(opts.kbRoot))?.product;
    const from = `From the knowledge base${product ? ` of ${product}` : ""}, ${today()}`;
    if (kind === "doc") {
      const d = await renderDoc(name);
      if (!d) return `no document "${name}"`;
      return { title: d.title, subtitle: from, sources: [{ rel: d.path.replace(/^_docs\//, ""), md: d.markdown }] };
    }
    if (kind === "report") {
      const r = await runOf(name);
      if (!r) return `no recorded workflow "${name}"`;
      // the business view with the masked values the KB has, wherever the studio runs
      const w = buildReport(r.flow, new Map(r.nodes.map((x) => [x.fm.id, x])), { values: "masked" });
      return { title: w.title, subtitle: `Workflow report${product ? ` of ${product}` : ""}, ${today()}`, sources: [{ rel: `reports/${r.flow.fm.id}.md`, md: reportMarkdown(w) }] };
    }
    const file = path.join(opts.kbRoot, "_reports", `${kind}.md`);
    if (!existsSync(file)) return `no ${kind} report yet: run kbx ${kind}`;
    return { title: `${kind === "sla" ? "Speed" : "Technical debt"} report`, subtitle: from, sources: [{ rel: `../_reports/${kind}.md`, md: await readFile(file, "utf8") }] };
  };
  app.get("/api/export/:kind", async (c) => {
    const kind = c.req.param("kind");
    if (kind === "security") return c.json({ error: "the security report is not exported: it stays on the machine that ran kbx security" }, 403);
    if (!(EXPORT_KINDS as readonly string[]).includes(kind)) return c.json({ error: "export: doc, report, sla or debt" }, 404);
    if (!opts.exporter) return c.json({ error: "downloads need kbx studio (it gives the studio the Word and PDF writer)" }, 404);
    const format = c.req.query("format");
    if (format !== "pdf" && format !== "docx") return c.json({ error: "format: pdf or docx" }, 400);
    const req = await exportRequest(kind as ExportKind, c.req.query("name") ?? "");
    if (typeof req === "string") return c.json({ error: req }, 404);
    const run = exportQueue.then(() => opts.exporter!(req, format as ExportFormat));
    exportQueue = run.catch(() => undefined);
    try {
      const bytes = await run;
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
        "content-type": EXPORT_MIME[format as ExportFormat],
        "content-disposition": `attachment; filename="${exportFileName(req.title, format as ExportFormat)}"`,
        "cache-control": "no-store",
      });
    } catch (e) {
      return c.json({ error: `could not write the file: ${(e as Error).message}` }, 500);
    }
  });

  // Playwright's HTML report (and its trace viewer), as files under the report folder only
  app.get("/report/*", async (c) => {
    if (!opts.reportDir) return c.text("no report folder", 404);
    const rel = decodeURIComponent(new URL(c.req.url).pathname).replace(/^\/report\/?/, "") || "index.html";
    const root = path.resolve(opts.reportDir);
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) || !existsSync(file)) return c.text("not found", 404);
    return c.body(new Uint8Array(await readFile(file)), 200, {
      "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-cache",
    });
  });

  // ---- live updates ---------------------------------------------------------
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const send = (paths: string[]) => void stream.writeSSE({ event: "change", data: JSON.stringify({ paths }) });
      listeners.add(send);
      stream.onAbort(() => void listeners.delete(send));
      while (!stream.aborted) {
        await stream.writeSSE({ event: "ping", data: "" });
        await stream.sleep(25_000);
      }
    }),
  );

  // ---- static web app -------------------------------------------------------
  app.get("*", async (c) => {
    const p = decodeURIComponent(new URL(c.req.url).pathname);
    const file = path.resolve(WEB_DIR, "." + (p === "/" ? "/index.html" : p));
    const inside = file.startsWith(path.resolve(WEB_DIR) + path.sep);
    const target = inside && existsSync(file) ? file : path.join(WEB_DIR, "index.html");
    if (!existsSync(target)) return c.text("Studio web app is not built. Run `pnpm build` in the kbx repo.", 500);
    const immutable = target.includes(`${path.sep}assets${path.sep}`);
    return c.body(new Uint8Array(await readFile(target)), 200, {
      "content-type": MIME[path.extname(target)] ?? "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
  });

  function assetPath(c: Context): string | undefined {
    const rel = decodeURIComponent(c.req.path.replace(/^\/api\/assets\//, ""));
    const norm = path.posix.normalize(rel);
    if (!norm || norm.startsWith("..") || path.posix.isAbsolute(norm) || norm.includes("\0")) return undefined;
    return `${ASSETS_DIR}/${norm}`;
  }

  return {
    app,
    notify(paths: string[]) {
      cache.invalidate();
      for (const l of listeners) l(paths);
    },
  };
}

export async function startStudio(opts: StudioOptions): Promise<StudioHandle> {
  const host = opts.host ?? "127.0.0.1";
  const remote = !isLoopback(host);
  const token = remote ? (opts.token ?? randomBytes(18).toString("base64url")) : opts.token;
  const { app, notify } = createApp({ ...opts, token });

  // Watch the KB so edits from discovery, git pulls or other editors show up live.
  let watcher: FSWatcher | undefined;
  let pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  try {
    watcher = watch(opts.kbRoot, { recursive: true }, (_ev, f) => {
      if (!f) return;
      const rel = f.toString().replace(/\\/g, "/");
      if (rel.startsWith("_meta/")) return;
      pending.add(rel);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const paths = [...pending];
        pending = new Set();
        notify(paths);
      }, 150);
    });
  } catch {
    /* recursive watch unsupported: live reload disabled */
  }

  const server: ServerType = await new Promise((resolve) => {
    const s = serve({ fetch: app.fetch, port: opts.port ?? 4321, hostname: host }, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  const shown = remote ? host : "localhost";
  const link = (h: string) => `http://${h.includes(":") ? `[${h}]` : h}:${port}/${token ? `?token=${token}` : ""}`;
  const wildcard = host === "0.0.0.0" || host === "::";
  const shareUrls = wildcard ? lanAddresses().map(link) : [];
  return {
    url: wildcard ? (shareUrls[0] ?? link("localhost")) : link(shown),
    shareUrls,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        watcher?.close();
        server.close(() => resolve());
      }),
  };
}

/** This machine's IPv4 addresses on its networks (not loopback), for links others can open. */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal)
    .map((a) => a!.address);
}

function isLoopback(host: string) {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

/** Token from ?token= (then stored in a cookie), cookie, or Authorization: Bearer. */
function authorized(c: Context, token: string): boolean {
  const q = c.req.query("token");
  const cookie = /(?:^|;\s*)kbx_token=([^;]+)/.exec(c.req.header("cookie") ?? "")?.[1];
  const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
  const given = q ?? cookie ?? bearer;
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  if (ok && q) c.header("set-cookie", `kbx_token=${q}; HttpOnly; SameSite=Strict; Path=/`);
  return ok;
}

