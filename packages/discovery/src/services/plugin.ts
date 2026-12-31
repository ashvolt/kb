/**
 * Services: the codebases a repository holds and how they run. A repo can be one app, a web and an API side by
 * side, a monorepo of apps and shared packages, or several languages at once; this step finds each unit from
 * the manifests and folders, without a model:
 *
 *   - a unit is a folder with a manifest (package.json, pyproject.toml / requirements.txt, pom.xml,
 *     build.gradle, go.mod, Cargo.toml, *.csproj, Gemfile, composer.json, pubspec.yaml) or a Dockerfile;
 *     a workspace root (npm/pnpm/yarn workspaces, turbo, nx, lerna, Maven modules, Gradle includes, go.work)
 *     only orchestrates and is not a service; a single manifest over client/ and server/ folders is split by
 *     folder;
 *   - its role comes from its framework and how it runs: web, api, fullstack, worker, cli, mobile, desktop,
 *     function, library (shared code other units use) or database (a schema package);
 *   - its profile: language, framework, port, how it is deployed, data stores, integrations, config key
 *     names (never values), tests;
 *   - what it holds: the KB's pages, endpoints and entities by file path, and the modules they belong to;
 *   - how units connect: libraries they use (workspace dependencies) and APIs a unit's screens call in
 *     another unit.
 *
 * Each unit becomes a Service node (`repoPath`, `runtime`, `role`); the product page gets a container diagram.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";
import { makeId, slugify, stableHash, type KbNode, type NodeDraft } from "@kbx/spec";
import { definePlugin } from "../plugin.js";
import { callsIn, SourceCache } from "../features/refine.js";
import { entityStates } from "./states.js";
import { topModuleOf } from "../modules/plugin.js";

export const SERVICES_PLUGIN_ID = "discovery.services";

export type ServiceRole = "web" | "api" | "fullstack" | "worker" | "cli" | "mobile" | "desktop" | "function" | "library" | "database" | "app";

export interface ServicesOptions {
  /** Folders (repo-relative globs) that are not units, e.g. "examples/**". */
  ignore?: string[];
}

export interface Unit {
  /** Repo-relative folder, forward slashes; "" for the root. */
  dir: string;
  name: string;
  manifests: string[];
  language: string[];
  deps: Set<string>;
  scripts: Record<string, string>;
  /** Package name others depend on (npm name, Maven artifact, Go module). */
  packageName?: string;
  workspaceRoot: boolean;
  framework?: string;
  role: ServiceRole;
  because: string;
  deploy: string[];
  ports: number[];
  dataStores: string[];
  integrations: string[];
  envKeys: string[];
  tests: string[];
  uses: Set<string>; // dirs of units it depends on
}

const IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**", "**/vendor/**", "**/target/**", "**/.venv/**", "**/venv/**", "**/coverage/**", "**/.kbx/**", "**/kb/**", "**/.next/**", "**/out/**", "**/__pycache__/**", "**/bin/**", "**/obj/**"];
const MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "setup.py", "Pipfile", "pom.xml", "build.gradle", "build.gradle.kts", "go.mod", "Cargo.toml", "*.csproj", "Gemfile", "composer.json", "pubspec.yaml", "Dockerfile"];

/** Framework rules, first match wins: [dependency test, framework, role]. A "web" framework needs a runner too (see roleOf). */
const FRAMEWORKS: [RegExp, string, ServiceRole][] = [
  [/^(react-native|expo)$/, "React Native", "mobile"],
  [/^flutter$/, "Flutter", "mobile"],
  [/^electron$/, "Electron", "desktop"],
  [/^next$/, "Next.js", "fullstack"],
  [/^nuxt3?$/, "Nuxt", "fullstack"],
  [/^@remix-run\/(node|react|serve)$/, "Remix", "fullstack"],
  [/^@sveltejs\/kit$/, "SvelteKit", "fullstack"],
  [/^@nestjs\/core$/, "NestJS", "api"],
  [/^express$/, "Express", "api"],
  [/^fastify$/, "Fastify", "api"],
  [/^koa$/, "Koa", "api"],
  [/^(@hapi\/hapi|hapi)$/, "hapi", "api"],
  [/^hono$/, "Hono", "api"],
  [/^django$/i, "Django", "fullstack"],
  [/^fastapi$/i, "FastAPI", "api"],
  [/^flask$/i, "Flask", "api"],
  [/^spring-boot-starter-web(flux)?$/, "Spring Boot", "api"],
  [/^spring-boot-starter.*$/, "Spring Boot", "app"],
  [/^Microsoft\.AspNetCore.*$|^Microsoft\.NET\.Sdk\.Web$/, "ASP.NET Core", "api"],
  [/^rails$/, "Ruby on Rails", "fullstack"],
  [/^sinatra$/, "Sinatra", "api"],
  [/^laravel\/framework$/, "Laravel", "fullstack"],
  [/^github\.com\/gin-gonic\/gin$/, "Gin", "api"],
  [/^github\.com\/labstack\/echo/, "Echo", "api"],
  [/^github\.com\/gofiber\/fiber/, "Fiber", "api"],
  [/^github\.com\/go-chi\/chi/, "chi", "api"],
  [/^(actix-web|axum|rocket|warp)$/, "", "api"],
  [/^@angular\/core$/, "Angular", "web"],
  [/^(vue)$/, "Vue", "web"],
  [/^(svelte)$/, "Svelte", "web"],
  [/^(astro)$/, "Astro", "web"],
  [/^(gatsby)$/, "Gatsby", "web"],
  [/^(react)$/, "React", "web"],
  [/^(celery|rq|dramatiq)$/i, "", "worker"],
  [/^(bullmq|bull|bee-queue|agenda)$/, "", "worker"],
  [/^sidekiq$/, "Sidekiq", "worker"],
];
const WEB_RUNNERS = /^(vite|react-scripts|@angular\/cli|@angular-devkit\/build-angular|@vue\/cli-service|webpack-dev-server|parcel|astro|gatsby|next|nuxt|@sveltejs\/kit)$/;
const CLI = /^(commander|yargs|oclif|@oclif\/core|click|typer|cobra|github\.com\/spf13\/cobra|clap)$/;
const STORES: [RegExp, string][] = [
  [/^(pg|postgres|psycopg2(-binary)?|psycopg|asyncpg|org\.postgresql|github\.com\/lib\/pq|github\.com\/jackc\/pgx.*|npgsql.*)$/i, "PostgreSQL"],
  [/^(mysql2?|pymysql|mysqlclient|mysql-connector-java|mysql\.data)$/i, "MySQL"],
  [/^(mongodb|mongoose|pymongo|motor)$/i, "MongoDB"],
  [/^(redis|ioredis|aioredis)$/i, "Redis"],
  [/^(sqlite3|better-sqlite3)$/i, "SQLite"],
  [/^(amqplib|pika)$/i, "RabbitMQ"],
  [/^(kafkajs|kafka-python|confluent-kafka)$/i, "Kafka"],
  [/^(@elastic\/elasticsearch|elasticsearch)$/i, "Elasticsearch"],
];
const INTEGRATIONS: [RegExp, string][] = [
  [/^stripe$/i, "Stripe"],
  [/^(@sendgrid\/mail|sendgrid)$/i, "SendGrid"],
  [/^(nodemailer|@react-email\/.*|resend|postmark)$/i, "Email"],
  [/^(twilio)$/i, "Twilio"],
  [/^(@aws-sdk\/client-s3|aws-sdk|boto3)$/i, "AWS"],
  [/^(firebase|firebase-admin)$/i, "Firebase"],
  [/^(@google-cloud\/.*)$/i, "Google Cloud"],
  [/^(@azure\/.*)$/i, "Azure"],
  [/^(next-auth|@auth\/core|passport|@auth0\/.*|keycloak-.*|@clerk\/.*)$/i, "Auth provider"],
  [/^(@sentry\/.*|sentry-sdk)$/i, "Sentry"],
  [/^(openai|@anthropic-ai\/sdk|anthropic)$/i, "AI model API"],
];
const TESTS = /^(jest|vitest|mocha|jasmine-core|karma|@playwright\/test|cypress|pytest|junit.*|rspec|phpunit|xunit|nunit)$/i;
const SPLIT_WEB = /^(client|frontend|web|ui|app|www|spa)$/i;
const SPLIT_API = /^(server|backend|api|service|services)$/i;

export const servicesPlugin = definePlugin({
  id: SERVICES_PLUGIN_ID,
  mode: "brownfield",
  description: "Repo -> its codebases (web, API, full-stack, workers, libraries…) as Service nodes, with profile, contents and connections",
  async discover(ctx) {
    const o = ctx.options as ServicesOptions;
    const units = await findUnits(ctx.repo, o.ignore ?? []);
    const services = units.filter((u) => !u.workspaceRoot);
    const warnings: string[] = [];
    if (!services.length) return { drafts: [] as NodeDraft[], warnings: ["no manifest found: no services"], stats: { units: units.length } as Record<string, number> };

    const { nodes } = await ctx.kb.loadAll();
    const live = nodes.filter((n) => n.fm.status !== "stale" && n.fm.status !== "deprecated");
    const byId = new Map(live.map((n) => [n.fm.id, n]));
    const product = live.find((n) => n.fm.type === "Product");

    // which unit holds each KB node: the longest folder that contains its code
    const unitOf = (file: string) => services.filter((u) => u.dir === "" || file === u.dir || file.startsWith(`${u.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0];
    const fileOf = (n: KbNode) => n.fm.evidence.code[0]?.replace(/#.*$/, "");
    const held = new Map<string, KbNode[]>();
    for (const n of live) {
      if (!["Page", "Component", "Endpoint", "Entity", "Event", "Form"].includes(n.fm.type)) continue;
      const f = fileOf(n);
      const u = f ? unitOf(f) : undefined;
      if (u) held.set(u.dir, [...(held.get(u.dir) ?? []), n]);
    }
    // a schema package (entities only) is the data layer
    for (const u of services) {
      const mine = held.get(u.dir) ?? [];
      if (u.role === "library" && mine.length && mine.every((n) => n.fm.type === "Entity")) (u.role = "database"), (u.because = `${u.because}; holds the data model`);
    }

    // runtime calls: the APIs each screen and component calls, through the helpers it uses (api/signDocument.ts);
    // recorded as `calls` links, and summed up as calls from one service to another
    const src = new SourceCache(ctx.repo);
    const endpoints = live.filter((n) => n.fm.type === "Endpoint");
    const epUnit = new Map<string, string>();
    for (const [dir, ns] of held) for (const n of ns) if (n.fm.type === "Endpoint") epUnit.set(n.fm.id, dir);
    const calls = new Map<string, Map<string, Set<string>>>(); // from dir -> to dir -> endpoint ids
    const callLinks: NodeDraft[] = [];
    const code = new Map<string, string>(); // what each screen and API runs, for entity states
    for (const [dir, ns] of held)
      for (const n of ns) {
        if (n.fm.type === "Endpoint") code.set(n.fm.id, await src.traced(n, { components: false }));
        if (n.fm.type !== "Page" && n.fm.type !== "Component") continue;
        const text = await src.traced(n, { components: false });
        code.set(n.fm.id, text);
        const found = endpoints.length ? callsIn(text, endpoints) : new Set<string>();
        // every call found, also ones already linked: a link this plugin stops claiming is withdrawn
        if (found.size) callLinks.push({ id: n.fm.id, type: n.fm.type, title: n.fm.title, edges: { calls: [...found].sort() }, fingerprint: "services.calls" });
        const hit = new Set<string>([...(n.fm.edges.calls ?? []), ...found]);
        for (const e of hit) {
          const to = epUnit.get(e);
          if (!to || to === dir) continue;
          const m = calls.get(dir) ?? new Map<string, Set<string>>();
          m.set(to, new Set([...(m.get(to) ?? []), e]));
          calls.set(dir, m);
        }
      }

    // each action on its own: the APIs its lines reach through the helpers it calls (an inline onClick that calls
    // sendSigningRequests(doc) from another package, which the code scan cannot follow)
    if (endpoints.length)
      for (const n of live) {
        if (n.fm.type !== "Interaction" || n.fm.origin !== "discovery.static") continue;
        const found = callsIn(await src.tracedRange(n), endpoints);
        if (found.size) callLinks.push({ id: n.fm.id, type: n.fm.type, title: n.fm.title, edges: { calls: [...found].sort() }, fingerprint: "services.calls" });
      }

    const idOf = new Map(services.map((u) => [u.dir, makeId("Service", u.name)]));
    const drafts: NodeDraft[] = [];
    for (const u of services) {
      const id = idOf.get(u.dir)!;
      const mine = held.get(u.dir) ?? [];
      const count = (t: string) => mine.filter((n) => n.fm.type === t).length;
      const modules = [...new Set(mine.filter((n) => n.fm.type !== "Entity").map((n) => topModuleOf(n, byId)).filter((m): m is string => !!m))].sort();
      const uses = [...u.uses].map((d) => idOf.get(d)).filter((x): x is string => !!x).sort();
      const out = [...(calls.get(u.dir) ?? new Map())].map(([to, eps]) => ({ to: idOf.get(to)!, apis: eps.size }));
      const usedBy = services.filter((x) => x.uses.has(u.dir)).map((x) => idOf.get(x.dir)!);
      const calledBy = [...calls].filter(([, m]) => m.has(u.dir)).map(([from]) => idOf.get(from)!);
      drafts.push({
        id,
        type: "Service",
        title: u.name,
        status: "draft",
        confidence: 0.8,
        attrs: {
          repoPath: u.dir || ".",
          runtime: runtimeOf(u),
          role: u.role,
          ...(u.framework ? { framework: u.framework } : {}),
          language: u.language,
          ...(u.ports.length ? { ports: u.ports } : {}),
          ...(u.deploy.length ? { deploy: u.deploy } : {}),
          ...(u.dataStores.length ? { dataStores: u.dataStores } : {}),
          ...(u.integrations.length ? { integrations: u.integrations } : {}),
          ...(u.envKeys.length ? { configKeys: u.envKeys } : {}),
          ...(out.length ? { callsServices: out.map((c) => c.to) } : {}),
          holds: { pages: count("Page"), components: count("Component"), endpoints: count("Endpoint"), entities: count("Entity") },
        },
        edges: { ...(product ? { part_of: [product.fm.id] } : {}), ...(uses.length || out.length ? { depends_on: [...new Set([...uses, ...out.map((c) => c.to)])].sort() } : {}) },
        evidence: { code: u.manifests },
        blocks: {
          summary: { heading: "Summary", content: summaryOf(u, mine, modules.map((m) => byId.get(m)?.fm.title ?? m)) },
          profile: { heading: "Profile", content: profileTable(u) },
          contents: { heading: "What it holds", content: contentsBlock(u, mine, modules, byId, count) },
          connections: { heading: "Connections", content: connectionsBlock(uses, usedBy, out, calledBy, u, byId, idOf) },
        },
        fingerprint: stableHash({ u: { ...u, deps: [...u.deps].sort(), uses: [...u.uses].sort() }, mods: modules, out, n: mine.length }),
      });
    }
    if (product) drafts.push({ id: product.fm.id, type: "Product", title: product.fm.title, blocks: { services: { heading: "Services", content: containerBlock(services, idOf, calls) } }, fingerprint: "services.report" });
    const roles = new Map<string, number>();
    for (const u of services) roles.set(u.role, (roles.get(u.role) ?? 0) + 1);
    const workspace = units.find((u) => u.workspaceRoot);
    if (workspace && services.every((u) => u.role === "library" || u.role === "database")) warnings.push("a workspace with only libraries: no app found to run");
    drafts.push(...callLinks);
    // the states of enum-typed fields (Document.status) and the screens and APIs that move them
    const states = entityStates(live.filter((n) => n.fm.type === "Entity"), code);
    for (const [id, fields] of states) {
      const e = byId.get(id)!;
      drafts.push({ id, type: "Entity", title: e.fm.title, attrs: { states: fields }, fingerprint: stableHash({ states: fields }) });
    }
    return { drafts, warnings, stats: { services: services.length, ...Object.fromEntries(roles), "cross-calls": [...calls.values()].reduce((n, m) => n + m.size, 0), "calls found": callLinks.reduce((n, d) => n + (d.edges?.calls?.length ?? 0), 0), "state moves": [...states.values()].flat().reduce((n, f) => n + f.transitions.length, 0) } };
  },
});

// ---------------------------------------------------------------------------- units

/** The units of a repo, from its manifests and folders. Exported for the docs and for tests. */
export async function findUnits(repo: string, ignore: string[] = []): Promise<Unit[]> {
  const files = await fg(MANIFESTS.flatMap((m) => [m, `**/${m}`]), { cwd: repo, ignore: [...IGNORE, ...ignore], onlyFiles: true, deep: 6, dot: false });
  const read = (f: string) => readFile(path.join(repo, f), "utf8").catch(() => "");
  const byDir = new Map<string, string[]>();
  for (const f of files.sort()) {
    const dir = path.posix.dirname(f) === "." ? "" : path.posix.dirname(f);
    byDir.set(dir, [...(byDir.get(dir) ?? []), f]);
  }
  // a folder with only a Dockerfile is deployment config, not a unit: it belongs to the unit around it, or
  // (docker/ at the top, with no code) to nobody in particular
  for (const [dir, fs] of [...byDir]) {
    if (!dir || !fs.every((f) => /Dockerfile$/.test(f))) continue;
    const outer = [...byDir.keys()].filter((d) => d !== dir && (d === "" || dir.startsWith(`${d}/`)) && byDir.get(d)!.some((f) => !/Dockerfile$/.test(f))).sort((a, b) => b.length - a.length)[0];
    if (outer !== undefined && outer !== "") (byDir.set(outer, [...byDir.get(outer)!, ...fs]), byDir.delete(dir));
    else if (!(await hasCode(repo, dir))) byDir.delete(dir);
  }

  const units: Unit[] = [];
  for (const [dir, manifests] of [...byDir].sort(([a], [b]) => a.localeCompare(b))) {
    const u: Unit = { dir, name: "", manifests, language: [], deps: new Set(), scripts: {}, workspaceRoot: false, role: "app", because: "", deploy: [], ports: [], dataStores: [], integrations: [], envKeys: [], tests: [], uses: new Set() };
    for (const f of manifests) await readManifest(f, await read(f), u);
    if (!dir && !u.name) u.name = path.basename(path.resolve(repo));
    if (!u.name) u.name = path.posix.basename(dir);
    u.name = slugify(u.name.replace(/^@[^/]+\//, "")) || "app";
    units.push(u);
  }
  // root-level workspace markers
  for (const f of ["pnpm-workspace.yaml", "lerna.json", "nx.json", "turbo.json", "go.work", "settings.gradle", "settings.gradle.kts"]) if ((await read(f)) && units.find((u) => u.dir === "")) units.find((u) => u.dir === "")!.workspaceRoot = true;
  if ((await fg("*.sln", { cwd: repo })).length && units.length > 1 && units.find((u) => u.dir === "")) units.find((u) => u.dir === "")!.workspaceRoot = true;

  // one manifest over client/ and server/ folders: one unit per folder
  if (units.length === 1 && units[0]!.dir === "") {
    const root = units[0]!;
    const top = (await fg("*", { cwd: repo, onlyDirectories: true, ignore: IGNORE })).filter((d) => SPLIT_WEB.test(d) || SPLIT_API.test(d));
    const parts = [];
    for (const d of top) if (await hasCode(repo, d)) parts.push(d);
    if (parts.some((d) => SPLIT_WEB.test(d)) && parts.some((d) => SPLIT_API.test(d))) {
      root.workspaceRoot = true;
      for (const d of parts) {
        const imports = await importsUnder(repo, d);
        const u: Unit = { ...root, dir: d, name: slugify(d), manifests: root.manifests, deps: new Set([...root.deps].filter((x) => imports.has(x))), workspaceRoot: false, uses: new Set(), deploy: [], ports: [] };
        if (!u.deps.size) u.deps = new Set(root.deps);
        u.because = `folder ${d}/ of one package`;
        units.push(u);
      }
    }
  }

  // workspace dependencies: which units use which (declared, or imported in the code without being declared)
  const byPkg = new Map(units.filter((u) => u.packageName).map((u) => [u.packageName!, u.dir]));
  for (const u of units) {
    for (const d of u.deps) if (byPkg.has(d) && byPkg.get(d) !== u.dir) u.uses.add(byPkg.get(d)!);
    if (byPkg.size && !u.workspaceRoot && u.dir) for (const d of await importsUnder(repo, u.dir)) if (byPkg.has(d) && byPkg.get(d) !== u.dir) u.uses.add(byPkg.get(d)!);
  }
  const usedBy = (u: Unit) => units.filter((x) => x.uses.has(u.dir) && !x.workspaceRoot);

  // deployment facts
  await deployFacts(repo, units, read);

  for (const u of units) {
    if (u.workspaceRoot) continue;
    [u.framework, u.role, u.because] = roleOf(u, usedBy(u).length > 0, await hasApiRoutes(repo, u));
    for (const d of u.deps) {
      const s = STORES.find(([re]) => re.test(d));
      if (s && !u.dataStores.includes(s[1])) u.dataStores.push(s[1]);
      const i = INTEGRATIONS.find(([re]) => re.test(d));
      if (i && !u.integrations.includes(i[1])) u.integrations.push(i[1]);
      if (TESTS.test(d) && !u.tests.includes(d)) u.tests.push(d);
    }
    // a Prisma schema says which database
    for (const f of await fg(["**/schema.prisma"], { cwd: path.join(repo, u.dir), ignore: IGNORE, deep: 4 })) {
      const prov = (await read(path.posix.join(u.dir, f))).match(/datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/)?.[1];
      const name = { postgresql: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite", mongodb: "MongoDB", sqlserver: "SQL Server", cockroachdb: "CockroachDB" }[prov ?? ""];
      if (name && !u.dataStores.includes(name)) u.dataStores.push(name);
    }
    u.dataStores.sort();
    u.integrations.sort();
  }
  // a library's stores and integrations reach the apps that use it
  for (const u of units)
    for (const d of u.uses) {
      const lib = units.find((x) => x.dir === d);
      if (!lib) continue;
      for (const s of lib.dataStores) if (!u.dataStores.includes(s)) u.dataStores.push(s);
      for (const s of lib.integrations) if (!u.integrations.includes(s)) u.integrations.push(s);
    }
  return units;
}

async function readManifest(f: string, text: string, u: Unit) {
  const base = path.posix.basename(f);
  const add = (...xs: string[]) => xs.forEach((x) => x && u.deps.add(x.trim()));
  const lang = (l: string) => !u.language.includes(l) && u.language.push(l);
  if (base === "package.json") {
    let pkg: { name?: string; workspaces?: unknown; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; scripts?: Record<string, string>; bin?: unknown; main?: string };
    try {
      pkg = JSON.parse(text);
    } catch {
      return;
    }
    u.name ||= pkg.name ?? "";
    u.packageName = pkg.name;
    if (pkg.workspaces) u.workspaceRoot = true;
    add(...Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }));
    Object.assign(u.scripts, pkg.scripts ?? {});
    if (pkg.bin) u.deps.add("#bin");
    lang(u.deps.has("typescript") ? "TypeScript" : "JavaScript");
  } else if (base === "requirements.txt" || base === "Pipfile" || base === "setup.py" || base === "pyproject.toml") {
    lang("Python");
    if (base === "pyproject.toml") u.name ||= text.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1] ?? "";
    const lines = base === "requirements.txt" ? text.split(/\r?\n/) : [...text.matchAll(/["']([A-Za-z0-9_.\-]+)\s*(?:[<>=~!\[]|["'])/g)].map((m) => m[1]!).concat(text.split(/\r?\n/));
    for (const l of lines) {
      const m = l.trim().match(/^([A-Za-z][A-Za-z0-9_.\-]*)/);
      if (m && !l.trim().startsWith("#") && !/^(name|version|description|python|requires|build|readme|license|authors)$/i.test(m[1]!)) add(m[1]!.toLowerCase());
    }
  } else if (base === "pom.xml") {
    lang("Java");
    u.name ||= text.replace(/<parent>[\s\S]*?<\/parent>/, "").match(/<artifactId>([^<]+)<\/artifactId>/)?.[1] ?? "";
    u.packageName = u.name;
    if (/<modules>/.test(text)) u.workspaceRoot = true;
    for (const m of text.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)) add(m[1]!);
  } else if (base.startsWith("build.gradle")) {
    lang(base.endsWith(".kts") ? "Kotlin" : "Java");
    for (const m of text.matchAll(/["']([\w.\-]+):([\w.\-]+)(?::[^"']*)?["']/g)) add(m[2]!);
    for (const m of text.matchAll(/project\(["']:([\w.\-]+)["']\)/g)) add(`:${m[1]}`);
  } else if (base === "go.mod") {
    lang("Go");
    u.packageName = text.match(/^module\s+(\S+)/m)?.[1];
    u.name ||= u.packageName?.split("/").pop() ?? "";
    for (const m of text.matchAll(/^\s*(?:require\s+)?([a-z0-9.\-]+\.[a-z]+\/[^\s]+)\s+v/gm)) add(m[1]!);
  } else if (base === "Cargo.toml") {
    lang("Rust");
    u.name ||= text.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1] ?? "";
    const deps = text.split(/^\[/m).find((s) => s.startsWith("dependencies]")) ?? "";
    for (const m of deps.matchAll(/^([\w\-]+)\s*=/gm)) add(m[1]!);
  } else if (base.endsWith(".csproj")) {
    lang("C#");
    u.name ||= base.replace(/\.csproj$/, "");
    const sdk = text.match(/<Project\s+Sdk="([^"]+)"/)?.[1];
    if (sdk) add(sdk);
    for (const m of text.matchAll(/<PackageReference\s+Include="([^"]+)"/g)) add(m[1]!);
  } else if (base === "Gemfile") {
    lang("Ruby");
    for (const m of text.matchAll(/^\s*gem\s+["']([^"']+)["']/gm)) add(m[1]!);
  } else if (base === "composer.json") {
    lang("PHP");
    try {
      const c = JSON.parse(text) as { name?: string; require?: Record<string, string> };
      u.name ||= c.name?.split("/").pop() ?? "";
      add(...Object.keys(c.require ?? {}));
    } catch {
      /* ignore */
    }
  } else if (base === "pubspec.yaml") {
    lang("Dart");
    u.name ||= text.match(/^name:\s*(\S+)/m)?.[1] ?? "";
    if (/^\s+flutter:/m.test(text)) add("flutter");
  } else if (base === "Dockerfile") {
    for (const m of text.matchAll(/^EXPOSE\s+(\d+)/gim)) u.ports.includes(Number(m[1])) || u.ports.push(Number(m[1]));
    if (!u.deploy.includes("Docker")) u.deploy.push(`Docker (${f})`);
  }
}

function roleOf(u: Unit, usedByOthers: boolean, apiRoutes: boolean): [string | undefined, ServiceRole, string] {
  const deps = [...u.deps];
  const hit = FRAMEWORKS.map(([re, fw, role]) => ({ dep: deps.find((d) => re.test(d)), fw, role })).find((x) => x.dep);
  const runs = !!(u.scripts.start || u.scripts.dev || u.scripts.serve) || u.deploy.length > 0;
  const runner = deps.some((d) => WEB_RUNNERS.test(d));
  const why = (s: string) => (u.because ? `${u.because}; ${s}` : s);
  if (!hit) {
    if (deps.includes("#bin") || (deps.some((d) => CLI.test(d)) && !usedByOthers)) return [undefined, "cli", why("a command-line tool")];
    if (u.manifests.some((m) => /serverless\.ya?ml$/.test(m)) || deps.some((d) => /^(aws-lambda|@vercel\/node|azure-functions|functions-framework)/.test(d))) return [undefined, "function", why("serverless functions")];
    if (usedByOthers || !runs) return [undefined, "library", why(usedByOthers ? "shared code other units use" : "no framework and nothing that runs it")];
    return [undefined, "app", why("runs, framework not recognised")];
  }
  const fw = hit.fw || hit.dep!;
  if (hit.role === "web" && !runner && !runs) return [fw, "library", why(`${fw} components other units use, no runner`)];
  if (hit.role === "fullstack" && ["Next.js", "Nuxt", "Remix", "SvelteKit"].includes(fw) && !apiRoutes) return [fw, "web", why(`${fw} app without server routes`)];
  if (hit.role === "fullstack" && fw === "Django" && deps.some((d) => /^djangorestframework$/i.test(d)) && !deps.some((d) => /templates?/.test(d))) return [fw, "api", why("Django REST framework")];
  if (hit.role === "worker" && deps.some((d) => FRAMEWORKS.some(([re, , r]) => r === "api" && re.test(d)))) return [fw, "api", why(`${fw} with background jobs`)];
  return [fw, hit.role, why(`${fw}${hit.role === "fullstack" ? ": screens and server routes in one app" : ""}`)];
}

async function hasApiRoutes(repo: string, u: Unit): Promise<boolean> {
  const hits = await fg(["pages/api/**/*.{ts,js}", "src/pages/api/**/*.{ts,js}", "app/**/route.{ts,js}", "src/app/**/route.{ts,js}", "server/api/**/*.{ts,js}", "src/routes/**/+server.{ts,js}", "app/routes/**/*.{ts,tsx}"], { cwd: path.join(repo, u.dir), ignore: IGNORE, deep: 8 });
  return hits.length > 0;
}

async function hasCode(repo: string, dir: string): Promise<boolean> {
  return (await fg(["**/*.{ts,tsx,js,jsx,py,java,kt,go,rs,cs,rb,php,dart,vue,svelte}"], { cwd: path.join(repo, dir), ignore: IGNORE, deep: 5 })).length >= 2;
}

async function importsUnder(repo: string, dir: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const f of (await fg(["**/*.{ts,tsx,js,jsx,mjs,cjs}"], { cwd: path.join(repo, dir), ignore: IGNORE, deep: 6 })).slice(0, 400)) {
    const text = await readFile(path.join(repo, dir, f), "utf8").catch(() => "");
    for (const m of text.matchAll(/(?:from\s+|require\(\s*|import\(\s*)["']([^"'.][^"']*)["']/g)) out.add(m[1]!.startsWith("@") ? m[1]!.split("/").slice(0, 2).join("/") : m[1]!.split("/")[0]!);
  }
  return out;
}

/** How units are deployed and configured: compose, PaaS files, scripts, .env.example key names (never values). */
async function deployFacts(repo: string, units: Unit[], read: (f: string) => Promise<string>) {
  const unitAt = (dir: string) => units.filter((u) => !u.workspaceRoot && (u.dir === "" || dir === u.dir || dir.startsWith(`${u.dir}/`))).sort((a, b) => b.dir.length - a.dir.length)[0];
  const byName = (n: string) => units.find((u) => !u.workspaceRoot && (u.name === slugify(n) || u.packageName === n || path.posix.basename(u.dir) === n));
  const note = (u: Unit | undefined, what: string) => u && !u.deploy.includes(what) && u.deploy.push(what);
  // docker compose: build contexts and ports; images of data stores reach every unit
  for (const f of await fg(["docker-compose*.y*ml", "compose*.y*ml", "**/docker-compose*.y*ml", "**/compose*.y*ml"], { cwd: repo, ignore: IGNORE, deep: 3 })) {
    const text = await read(f);
    const base = path.posix.dirname(f) === "." ? "" : path.posix.dirname(f);
    for (const block of text.split(/\n(?=  [\w.-]+:\s*\n)/)) {
      const ctxDir = block.match(/build:\s*(?:\n\s+context:\s*)?["']?([^\s"']+)/)?.[1];
      const ports = [...block.matchAll(/["']?(\d+):(\d+)["']?/g)].map((m) => Number(m[2]));
      if (ctxDir) {
        const dir = path.posix.normalize(path.posix.join(base, ctxDir)).replace(/^\.\/?|\/$/g, "").replace(/^\.$/, "");
        const u = unitAt(dir);
        note(u, `Docker Compose (${f})`);
        if (u) for (const p of ports) u.ports.includes(p) || u.ports.push(p);
      }
      const img = block.match(/image:\s*["']?([\w./-]+)/)?.[1] ?? "";
      const store = /postgres|postgis/.test(img) ? "PostgreSQL" : /mysql|mariadb/.test(img) ? "MySQL" : /mongo/.test(img) ? "MongoDB" : /redis/.test(img) ? "Redis" : /rabbitmq/.test(img) ? "RabbitMQ" : /kafka/.test(img) ? "Kafka" : /mssql/.test(img) ? "SQL Server" : /elasticsearch|opensearch/.test(img) ? "Elasticsearch" : "";
      if (store) for (const u of units) if (!u.workspaceRoot && !u.dataStores.includes(store) && u.role !== "library") u.dataStores.push(store);
    }
  }
  // PaaS files
  for (const [glob, label] of [["**/vercel.json", "Vercel"], ["**/netlify.toml", "Netlify"], ["**/fly.toml", "Fly.io"], ["**/Procfile", "Procfile (Heroku-style)"], ["**/app.yaml", "App Engine"], ["**/serverless.y*ml", "Serverless Framework"], ["**/render.yaml", "Render"], ["**/railway.json", "Railway"]] as const) {
    for (const f of await fg([glob], { cwd: repo, ignore: IGNORE, deep: 4 })) {
      const dir = path.posix.dirname(f) === "." ? "" : path.posix.dirname(f);
      const text = await read(f);
      // render.yaml / similar name their services' folders or filters
      const named = [...text.matchAll(/(?:rootDir|root|dir|--filter[= ])\s*:?\s*["']?([\w./@-]+)/g)].map((m) => m[1]!.replace(/^\.\//, ""));
      const targets = named.map((n) => units.find((u) => !u.workspaceRoot && (u.dir === n || u.name === slugify(n.split("/").pop() ?? "")))).filter((x): x is Unit => !!x);
      // at the root of a workspace with one app, it deploys that app
      const runnable = units.filter((u) => !u.workspaceRoot && (Object.keys(u.scripts).some((k) => /^(start|dev|serve)$/.test(k)) || u.deploy.length));
      for (const u of targets.length ? targets : [unitAt(dir) ?? (runnable.length === 1 ? runnable[0] : undefined)]) note(u, `${label} (${f})`);
    }
  }
  // root scripts that start one workspace ("turbo run start --filter=web", "npm -w apps/api start")
  const root = units.find((u) => u.dir === "");
  for (const [k, v] of Object.entries(root?.scripts ?? {})) {
    if (!/^(start|dev|serve|build)$/.test(k)) continue;
    const m = v.match(/(?:--filter[= ]|-w\s+|--workspace[= ]|nx\s+\w+\s+)([\w./@-]+)/);
    const u = m ? byName(m[1]!.replace(/^.*\//, "")) ?? units.find((x) => x.dir === m[1]) : undefined;
    if (u) u.scripts[`root:${k}`] = v;
  }
  for (const u of units) {
    for (const s of Object.values(u.scripts)) for (const m of s.matchAll(/(?:-p|--port|PORT=)\s*(\d{2,5})\b/g)) u.ports.includes(Number(m[1])) || u.ports.push(Number(m[1]));
    u.ports.sort((a, b) => a - b);
    // config key names: the unit's own .env.example, else the root's
    for (const f of [".env.example", ".env.sample", ".env.template"]) {
      const text = (await read(path.posix.join(u.dir, f))) || (u.dir ? await read(f) : "");
      for (const m of text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm)) if (!u.envKeys.includes(m[1]!)) u.envKeys.push(m[1]!);
    }
  }
}

function runtimeOf(u: Unit): string {
  const l = u.language[0] ?? "";
  return /TypeScript|JavaScript/.test(l) ? "Node.js" : l === "Python" ? "Python" : l === "Java" || l === "Kotlin" ? "JVM" : l === "C#" ? ".NET" : l === "Go" ? "Go" : l === "Ruby" ? "Ruby" : l === "PHP" ? "PHP" : l === "Dart" ? "Dart" : l === "Rust" ? "Rust" : "unknown";
}

// ---------------------------------------------------------------------------- pages

const ROLE_LABEL: Record<ServiceRole, string> = {
  web: "web front end (runs in the browser)",
  api: "API (server)",
  fullstack: "full-stack app (screens and server routes in one)",
  worker: "background worker",
  cli: "command-line tool",
  mobile: "mobile app",
  desktop: "desktop app",
  function: "serverless functions",
  library: "shared library (used by other units, not deployed alone)",
  database: "data model / schema package",
  app: "application",
};

function summaryOf(u: Unit, mine: KbNode[], modules: string[]): string {
  const c = (t: string) => mine.filter((n) => n.fm.type === t).length;
  const parts = [c("Page") && `${c("Page")} screens`, c("Endpoint") && `${c("Endpoint")} API endpoints`, c("Entity") && `${c("Entity")} entities`].filter(Boolean);
  return `${u.framework ? `${u.framework} ` : ""}${ROLE_LABEL[u.role]} in \`${u.dir || "."}\`${parts.length ? `, with ${parts.join(", ")}` : ""}.${modules.length ? ` Modules: ${modules.join(", ")}.` : ""}`;
}

function profileTable(u: Unit): string {
  const row = (k: string, v: string | undefined) => (v ? `| ${k} | ${v.replace(/\|/g, "\\|")} |` : "");
  const scripts = Object.entries(u.scripts).filter(([k]) => /^(root:)?(start|dev|serve|build|test)$/.test(k)).map(([k, v]) => `\`${k}\`: \`${v.slice(0, 80)}\``);
  return [
    "| | |",
    "|---|---|",
    row("Role", ROLE_LABEL[u.role]),
    row("Why", u.because),
    row("Language", u.language.join(", ")),
    row("Framework", u.framework),
    row("Folder", `\`${u.dir || "."}\``),
    row("Runs with", scripts.join("<br>")),
    row("Ports", u.ports.join(", ")),
    row("Deployed with", u.deploy.join("<br>")),
    row("Data stores", u.dataStores.join(", ")),
    row("Integrations", u.integrations.join(", ")),
    row("Tests", u.tests.join(", ")),
    row("Config keys", u.envKeys.length ? `${u.envKeys.slice(0, 20).map((k) => `\`${k}\``).join(", ")}${u.envKeys.length > 20 ? ` … ${u.envKeys.length - 20} more` : ""} (names only)` : undefined),
    row("Manifests", u.manifests.map((m) => `\`${m}\``).join(", ")),
  ]
    .filter(Boolean)
    .join("\n");
}

function contentsBlock(u: Unit, mine: KbNode[], modules: string[], byId: Map<string, KbNode>, count: (t: string) => number): string {
  if (!mine.length) return u.role === "library" ? "_Shared code: no screens or endpoints of its own._" : "_No screens, endpoints or entities found in this folder._";
  const lines = [`| Screens | Components | API endpoints | Entities |`, `|---|---|---|---|`, `| ${count("Page")} | ${count("Component")} | ${count("Endpoint")} | ${count("Entity")} |`];
  if (modules.length) {
    lines.push("", "Modules with code here:", "");
    for (const m of modules) {
      const n = mine.filter((x) => topModuleOf(x, byId) === m);
      lines.push(`- ${byId.get(m)?.fm.title ?? m}: ${n.filter((x) => x.fm.type === "Page").length} screens, ${n.filter((x) => x.fm.type === "Endpoint").length} endpoints`);
    }
  }
  return lines.join("\n");
}

function connectionsBlock(uses: string[], usedBy: string[], out: { to: string; apis: number }[], calledBy: string[], u: Unit, byId: Map<string, KbNode>, idOf: Map<string, string>): string {
  void byId;
  void idOf;
  const lines: string[] = [];
  if (out.length) lines.push(`- **Calls**: ${out.map((c) => `${c.to} (${c.apis} API${c.apis > 1 ? "s" : ""})`).join(", ")}`);
  if (calledBy.length) lines.push(`- **Called by**: ${calledBy.join(", ")}`);
  if (uses.length) lines.push(`- **Uses**: ${uses.join(", ")}`);
  if (usedBy.length) lines.push(`- **Used by**: ${usedBy.join(", ")}`);
  if (u.dataStores.length) lines.push(`- **Data**: ${u.dataStores.join(", ")}`);
  if (u.integrations.length) lines.push(`- **External**: ${u.integrations.join(", ")}`);
  return lines.join("\n") || "_Stands alone: no other unit, data store or external service found._";
}

/** The product's services as a container diagram (Mermaid) and a table. */
function containerBlock(units: Unit[], idOf: Map<string, string>, calls: Map<string, Map<string, Set<string>>>): string {
  const node = (u: Unit) => slugify(u.name).replace(/-/g, "_") || "root";
  const shape = (u: Unit) => {
    const label = `${u.name}<br/>${u.framework ?? ""}${u.framework ? " · " : ""}${u.role}`;
    return u.role === "library" ? `${node(u)}[/"${label}"/]` : u.role === "database" ? `${node(u)}[("${label}")]` : `${node(u)}["${label}"]`;
  };
  const lines = ["```mermaid", "flowchart LR"];
  const faces = units.filter((u) => ["web", "fullstack", "mobile", "desktop", "cli"].includes(u.role));
  if (faces.length) lines.push(`  user(["User"])`);
  for (const u of units) lines.push(`  ${shape(u)}`);
  for (const u of faces) lines.push(`  user --> ${node(u)}`);
  for (const [from, m] of calls) for (const [to, eps] of m) lines.push(`  ${node(units.find((u) => u.dir === from)!)} -->|"${eps.size} API${eps.size > 1 ? "s" : ""}"| ${node(units.find((u) => u.dir === to)!)}`);
  for (const u of units) for (const d of u.uses) if (units.find((x) => x.dir === d)) lines.push(`  ${node(u)} -.uses.-> ${node(units.find((x) => x.dir === d)!)}`);
  const stores = [...new Set(units.flatMap((u) => (u.role === "library" ? [] : u.dataStores)))];
  for (const s of stores) {
    const sid = `store_${slugify(s).replace(/-/g, "_")}`;
    lines.push(`  ${sid}[("${s}")]`);
    for (const u of units) if (u.role !== "library" && u.dataStores.includes(s) && !(u.role === "database")) lines.push(`  ${node(u)} --> ${sid}`);
  }
  const shown = (u: Unit) => u.role !== "library" && u.role !== "database";
  const ext = [...new Set(units.flatMap((u) => (shown(u) ? u.integrations : [])))];
  for (const e of ext) {
    const eid = `ext_${slugify(e).replace(/-/g, "_")}`;
    lines.push(`  ${eid}{{"${e}"}}`);
    for (const u of units) if (shown(u) && u.integrations.includes(e)) lines.push(`  ${node(u)} --> ${eid}`);
  }
  // boxes with no line between them say nothing the table does not: no diagram then
  if (!lines.some((l) => /-->|-\.\S*->/.test(l))) lines.splice(0);
  else lines.push("```", "");
  lines.push("| Service | Role | Framework | Folder |", "|---|---|---|---|");
  for (const u of units) lines.push(`| ${idOf.get(u.dir)} | ${u.role} | ${u.framework ?? "-"} | \`${u.dir || "."}\` |`);
  lines.push("", "_Found from the manifests and folders by `kbx discover -p services`; no model._");
  return lines.join("\n");
}
