import type { Command } from "commander";
import pc from "picocolors";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import YAML from "yaml";
import { KbStore, guardOutgoing, readManifest } from "@kbx/spec";
import { buildModelSchema, buildOpenApi, compareOpenApi, parseOpenApi } from "@kbx/docs";
import { createConfluence, createTracker, diagramFile, diagramMode, publishConfluence, readPublishFile, readSyncFile, syncTracker, type BodyMode, type ExportChange, type TrackerConfig } from "@kbx/export";
import { parseRemote } from "@kbx/flow";
import { context } from "./flow-cmds.js";
import { loadConfig, type ResolvedConfig } from "./config.js";
import { drawPictures, registerDocExportCommands } from "./doc-export.js";
import { recordConfig } from "./record-cmds.js";

const ok = (m: string) => console.log(`${pc.green("✓")} ${m}`);
const warn = (m: string) => console.log(`${pc.yellow("⚠")} ${m}`);
const note = (m: string) => console.log(`  ${pc.dim(m)}`);

const REQUIRED: Record<TrackerConfig["kind"], string[]> = { jira: ["url", "project"], azure: ["url", "project"], linear: ["team"], github: ["repo"] };

type Ctx = Awaited<ReturnType<typeof context>>;

function pickTracker(cfg: ResolvedConfig, name?: string): string {
  const names = Object.keys(cfg.export.trackers);
  if (!names.length)
    throw new Error('no trackers configured. Add one under "export.trackers" in kbx.config.json, e.g. { "jira": { "kind": "jira", "url": "https://acme.atlassian.net", "project": "SHOP" } }');
  if (name) {
    if (!cfg.export.trackers[name]) throw new Error(`unknown tracker "${name}" (configured: ${names.join(", ")})`);
    return name;
  }
  if (names.length > 1) throw new Error(`several trackers configured (${names.join(", ")}): name one`);
  return names[0]!;
}

/** Tracker config with defaults from the git remote (GitHub repo). */
async function trackerConfig({ cfg, f }: Ctx, name: string): Promise<TrackerConfig> {
  const c = { ...cfg.export.trackers[name] } as Record<string, unknown> & { kind: TrackerConfig["kind"] };
  if (c.kind === "github" && !c.repo) {
    const r = parseRemote((await f.git.remoteUrl(cfg.flow.host.remote)) ?? "");
    if (r?.kind === "github") c.repo = `${r.owner}/${r.repo}`;
  }
  const missing = REQUIRED[c.kind].filter((k) => !c[k]);
  if (missing.length) throw new Error(`export.trackers.${name}: set ${missing.join(", ")}`);
  return c as unknown as TrackerConfig;
}

/** Web URL of the KB folder on the git host, so tracker items can link back to their pages. */
async function kbUrl({ cfg, f }: Ctx): Promise<string | undefined> {
  if (cfg.export.kbUrl) return cfg.export.kbUrl;
  const r = parseRemote((await f.git.remoteUrl(cfg.flow.host.remote)) ?? "");
  if (!r || !f.kbRel) return undefined;
  const branch = await f.git.defaultBranch(cfg.flow.host.remote);
  if (r.kind === "github") return `https://${r.host}/${r.owner}/${r.repo}/blob/${branch}/${f.kbRel}`;
  if (r.kind === "gitlab") return `https://${r.host}/${r.owner}/${r.repo}/-/blob/${branch}/${f.kbRel}`;
  if (r.kind === "bitbucket") return `https://${r.host}/${r.owner}/${r.repo}/src/${branch}/${f.kbRel}`;
  return undefined;
}

const ICON: Record<ExportChange["action"], string> = {
  create: pc.green("+"),
  update: pc.cyan("~"),
  "push-state": pc.cyan("→"),
  "pull-state": pc.magenta("←"),
  assignee: pc.magenta("←"),
  conflict: pc.yellow("!"),
  error: pc.red("✗"),
};

export function registerExportCommands(program: Command) {
  const exp = program.command("export").description("Word and PDF files of the book, documents and workflow reports; mirror work items in Jira, Azure Boards, Linear or GitHub Issues; publish pages to Confluence");
  registerDocExportCommands(exp);

  exp
    .command("sync [tracker] [ids...]")
    .description("push new and changed work items, merge state both ways, pull assignees (ids: CRs, epics or stories to limit to)")
    .option("--dry-run", "show what would change; write nothing")
    .option("--push-only", "only send KB changes to the tracker")
    .option("--pull-only", "only bring tracker state and assignees into the KB")
    .option("--prefer <side>", "when both sides changed a state: kb | tracker")
    .option("--body <mode>", "full | summary | title (default: export.body)")
    .action(async (tracker: string | undefined, ids: string[], o: { dryRun?: boolean; pushOnly?: boolean; pullOnly?: boolean; prefer?: string; body?: string }) => {
      const ctx = await context();
      const { cfg, f } = ctx;
      // a single argument that is a KB id rather than a tracker name
      if (tracker && !cfg.export.trackers[tracker] && /^[A-Z]+-/.test(tracker)) {
        ids = [tracker, ...ids];
        tracker = undefined;
      }
      const name = pickTracker(cfg, tracker);
      if (o.prefer && o.prefer !== "kb" && o.prefer !== "tracker") throw new Error("--prefer must be kb or tracker");
      const t = createTracker({ config: await trackerConfig(ctx, name) });
      const body = (o.body ?? cfg.export.body) as BodyMode;
      if (!(await readSyncFile(f.store, name)) && !o.dryRun)
        warn(`first export to ${t.label}: work item titles${body === "title" ? "" : " and descriptions"} will be stored there (export.body: ${body})`);
      const r = await syncTracker({
        store: f.store,
        tracker: t,
        name,
        scope: ids.length ? ids : undefined,
        dryRun: o.dryRun,
        body,
        kbUrl: await kbUrl(ctx),
        prefer: o.prefer as "kb" | "tracker" | undefined,
        push: !o.pullOnly,
        pull: !o.pushOnly,
      });
      for (const c of r.changes) console.log(`  ${ICON[c.action]} ${pc.bold(c.id)}${c.key ? pc.dim(` ${c.key}`) : ""}  ${c.detail}`);
      const count = (a: ExportChange["action"]) => r.changes.filter((c) => c.action === a).length;
      const summary = `${count("create")} created, ${count("update")} updated, ${count("push-state") + count("pull-state")} state change(s), ${r.unchanged} unchanged`;
      if (o.dryRun) note(`dry run on ${t.label}: ${summary}`);
      else ok(`${t.label}: ${summary}`);
      if (count("conflict")) warn(`${count("conflict")} conflict(s): fix the state on one side or rerun with --prefer kb|tracker`);
      if (count("error")) {
        warn(`${count("error")} error(s)`);
        process.exitCode = 1;
      }
      if (!o.dryRun && r.changes.length) note(`commit ${f.kbRel ? `${f.kbRel}/` : ""}_meta/export/${name}.json and the updated pages so the team shares the mapping`);
    });

  exp
    .command("model")
    .description("write the data model as JSON Schema 2020-12 (model.schema.json): stack-neutral types, keys, references, lifecycle")
    .option("-o, --out <file>", "output file", "")
    .action(async (o: { out: string }) => {
      const cfg = await loadConfig();
      const store = new KbStore(cfg.kbAbs);
      const manifest = (await readManifest(store.root)) ?? { product: path.basename(cfg.root), view: "as-is" as const };
      const { nodes } = await store.loadAll();
      const doc = buildModelSchema(nodes, manifest.product);
      const out = o.out ? path.resolve(o.out) : store.abs("_docs/model.schema.json");
      const text = guardOutgoing(JSON.stringify(doc, null, 2) + "\n", { to: "file", task: "model schema", file: path.relative(cfg.root, out) });
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, text, "utf8");
      ok(`data model: ${Object.keys(doc.$defs as object).length} object(s) → ${path.relative(process.cwd(), out) || out}`);
    });

  exp
    .command("openapi")
    .description("write the API as OpenAPI 3.1 from the KB (local file; nothing is sent anywhere)")
    .option("-o, --out <file>", "output file (.json or .yaml)", "")
    .option("--compare <file>", "compare with an existing OpenAPI / Swagger file (JSON or YAML) and list the differences")
    .action(async (o: { out: string; compare?: string }) => {
      const cfg = await loadConfig();
      const store = new KbStore(cfg.kbAbs);
      const manifest = (await readManifest(store.root)) ?? { product: path.basename(cfg.root), view: "as-is" as const };
      const { nodes } = await store.loadAll();
      const { doc, skipped } = buildOpenApi(nodes, manifest);
      const out = o.out ? path.resolve(o.out) : store.abs("_docs/openapi.json");
      // examples may carry values: checked and logged like any file made to be passed on
      const text = guardOutgoing(/\.ya?ml$/i.test(out) ? YAML.stringify(doc) : JSON.stringify(doc, null, 2) + "\n", { to: "file", task: "openapi", file: path.relative(cfg.root, out) });
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, text, "utf8");
      const ops = Object.values(doc.paths as Record<string, object>).reduce((n, item) => n + Object.keys(item).length, 0);
      ok(`OpenAPI 3.1: ${ops} operations → ${path.relative(process.cwd(), out) || out}`);
      for (const s of skipped) note(`left out ${s}`);
      if (o.compare) {
        const c = compareOpenApi(doc, parseOpenApi(await readFile(path.resolve(o.compare), "utf8")));
        const name = path.basename(o.compare);
        if (!c.onlyKb.length && !c.onlyFile.length && !c.differences.length) ok(`matches ${name}`);
        for (const k of c.onlyFile) warn(`in ${name}, not found in the code: ${k}`);
        for (const k of c.onlyKb) warn(`in the code, not in ${name}: ${k}`);
        for (const d of c.differences) warn(d);
        if (c.onlyKb.length || c.onlyFile.length || c.differences.length) process.exitCode = 1;
      }
    });

  exp
    .command("confluence")
    .description("publish the KB's pages and composed documents to a Confluence space (one way: KB → Confluence)")
    .option("--dry-run", "list the pages that would be created or updated; reads and sends nothing")
    .option("--force", "replace pages that were edited in Confluence since the last publish")
    .action(async (o: { dryRun?: boolean; force?: boolean }) => {
      // git is optional here: it only gives the KB's web URL for "view source" links
      const cfg = await loadConfig();
      const store = new KbStore(cfg.kbAbs);
      const c = cfg.export.confluence;
      if (!c)
        throw new Error('Confluence is not configured. Add "export.confluence" to kbx.config.json, e.g. { "baseUrl": "https://acme.atlassian.net/wiki", "space": "SHOP" }');
      const product = (await readManifest(store.root))?.product ?? path.basename(cfg.root);
      const client = o.dryRun ? undefined : createConfluence({ config: c });
      if (!o.dryRun && !(await readPublishFile(store))) warn(`first publish to Confluence space ${c.space}: KB pages and documents will be stored there`);
      if (c.diagrams === "macro" && !c.mermaidMacro) warn('export.confluence.diagrams is "macro" but mermaidMacro is not set: diagrams are pictures with their code');
      else note(`diagrams: ${{ "picture+code": "pictures, with their Mermaid code folded under them", picture: "pictures", code: "Mermaid code", macro: `the ${c.mermaidMacro} macro` }[diagramMode(c)]}`);
      if (!c.types) note('KB pages: the kinds readers open (no components, tests, config, sources, stakeholders or security controls); "types": ["all"] in export.confluence publishes every kind');
      const r = await publishConfluence({
        store,
        client,
        config: c,
        product,
        kbUrl: cfg.export.kbUrl ?? (await context().then(kbUrl).catch(() => undefined)),
        dryRun: o.dryRun,
        force: o.force,
        // diagrams as pictures: drawn in the headless browser kbx records with, kept in .kbx so each is drawn once
        draw: (codes) => drawPictures(codes, { cacheDir: path.join(cfg.workAbs, "confluence-diagrams"), browser: recordConfig(cfg).browser, repo: cfg.root, name: diagramFile, log: (m) => note(m) }),
        log: process.stdout.isTTY ? (m) => process.stdout.write(`\r\x1b[K  ${pc.dim(m.slice(0, 100))}`) : undefined,
      });
      if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
      const icon = { create: pc.green("+"), update: pc.cyan("~"), conflict: pc.yellow("!"), orphan: pc.dim("?"), error: pc.red("✗") } as const;
      for (const x of r.changes) console.log(`  ${icon[x.action]} ${pc.bold(x.title)}${x.action === "create" || x.action === "update" ? "" : `  ${x.detail}`}`);
      const n = (a: string) => r.changes.filter((x) => x.action === a).length;
      const summary = `${n("create")} created, ${n("update")} updated, ${r.unchanged} unchanged of ${r.pages} pages`;
      if (o.dryRun) note(`dry run for ${c.space}: ${summary}`);
      else ok(`Confluence ${c.space}: ${summary}`);
      if (n("conflict")) warn(`${n("conflict")} conflict(s): edits made in Confluence are not overwritten without --force`);
      if (n("error")) {
        warn(`${n("error")} error(s)`);
        process.exitCode = 1;
      }
      if (!o.dryRun && (n("create") || n("update"))) note(`commit ${path.relative(cfg.root, store.abs("_meta/publish/confluence.json")).replace(/\\/g, "/")} so the team shares the page mapping`);
    });

  exp
    .command("status [tracker]")
    .description("what is mirrored where (no network)")
    .action(async (tracker?: string) => {
      const { cfg, f } = await context();
      const names = tracker ? [pickTracker(cfg, tracker)] : Object.keys(cfg.export.trackers);
      if (!names.length) return note('no trackers configured (kbx.config.json → "export.trackers")');
      const { nodes } = await f.store.loadAll();
      const work = nodes.filter((n) => ["Epic", "Story", "Task", "Bug"].includes(n.fm.type));
      for (const name of names) {
        const sf = await readSyncFile(f.store, name);
        const items = sf ? Object.entries(sf.items) : [];
        const last = items.map(([, e]) => e.syncedAt).sort().at(-1);
        console.log(`${pc.bold(name)} ${pc.dim(cfg.export.trackers[name]!.kind)}  ${items.length}/${work.length} work items mirrored${last ? pc.dim(`, last sync ${last}`) : ""}`);
        const missing = work.filter((n) => !sf?.items[n.fm.id]);
        if (missing.length) note(`not yet exported: ${missing.slice(0, 8).map((n) => n.fm.id).join(", ")}${missing.length > 8 ? ", …" : ""}`);
      }
    });
}
