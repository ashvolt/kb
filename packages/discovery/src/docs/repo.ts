import { readFile } from "node:fs/promises";
import path from "node:path";
import fg from "fast-glob";

/**
 * What a repository's manifest and config files say about how it is built and run: dependencies with
 * versions, containers, CI, migrations, config key names. Deterministic and local. Never reads secrets:
 * `.env` files are skipped; only the key names of `.env.example`-style files are kept, never values.
 */

export interface StackItem {
  layer: string;
  tech: string;
  version: string;
  file: string;
}

export interface RepoFacts {
  stack: StackItem[];
  /** Plain lines for the model: one fact per line, each naming the file it comes from. */
  lines: string[];
}

const IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**", "**/vendor/**", "**/target/**", "**/.venv/**", "**/venv/**", "**/coverage/**", "**/.kbx/**", "**/kb/**"];

/** Known packages and the layer they belong to. First match wins; the label is what the TDD shows. */
const KNOWN: [RegExp, string, string][] = [
  [/^@angular\/core$/, "Frontend", "Angular"],
  [/^react$/, "Frontend", "React"],
  [/^vue$/, "Frontend", "Vue"],
  [/^svelte$/, "Frontend", "Svelte"],
  [/^next$/, "Frontend", "Next.js"],
  [/^@ngrx\/store$/, "Frontend state", "NgRx"],
  [/^(redux|@reduxjs\/toolkit)$/, "Frontend state", "Redux"],
  [/^(zustand|mobx|pinia|vuex)$/, "Frontend state", ""],
  [/^@tanstack\/react-query$/, "Frontend state", "TanStack Query"],
  [/^@angular\/material$/, "Component library", "Angular Material"],
  [/^(primeng|@mui\/material|antd|bootstrap|tailwindcss|@ng-bootstrap\/ng-bootstrap|ngx-bootstrap)$/, "Component library", ""],
  [/^@ngx-translate\/core$|^(i18next|react-i18next|@angular\/localize)$/, "Localisation", ""],
  [/^express$/, "Backend", "Express"],
  [/^@nestjs\/core$/, "Backend", "NestJS"],
  [/^(fastify|koa|hapi|@hapi\/hapi)$/, "Backend", ""],
  [/^(joi|zod|yup|class-validator|express-validator|ajv)$/, "Validation", ""],
  [/^(jsonwebtoken|passport|express-jwt|jose|@auth0\/.*|keycloak-connect|express-session|bcrypt|bcryptjs|argon2)$/, "Security", ""],
  [/^(helmet|cors|express-rate-limit|csurf)$/, "Security", ""],
  [/^pg$/, "Database access", "node-postgres (pg)"],
  [/^(knex|sequelize|typeorm|prisma|@prisma\/client|mongoose|mysql2|mysql|sqlite3|better-sqlite3|mssql|oracledb|drizzle-orm|objection)$/, "Database access", ""],
  [/^(redis|ioredis)$/, "Cache / queue", ""],
  [/^(amqplib|kafkajs|bullmq|bull|@aws-sdk\/client-sqs|agenda|node-cron|node-schedule)$/, "Cache / queue / jobs", ""],
  [/^(winston|pino|morgan|bunyan|log4js)$/, "Observability", ""],
  [/^(@sentry\/.*|prom-client|@opentelemetry\/sdk-node|@opentelemetry\/api|newrelic|dd-trace|elastic-apm-node)$/, "Observability", ""],
  [/^(jest|vitest|mocha|jasmine-core|karma|supertest|@playwright\/test|playwright|cypress|@testing-library\/.*)$/, "Testing", ""],
  [/^typescript$/, "Language", "TypeScript"],
];

const PY_KNOWN: [RegExp, string, string][] = [
  [/^fastapi$/i, "Backend", "FastAPI"],
  [/^flask$/i, "Backend", "Flask"],
  [/^django$/i, "Backend", "Django"],
  [/^(sqlalchemy|psycopg2|psycopg2-binary|psycopg|asyncpg|pymysql)$/i, "Database access", ""],
  [/^(pydantic|marshmallow)$/i, "Validation", ""],
  [/^(pytest|unittest2)$/i, "Testing", ""],
  [/^(celery|rq)$/i, "Cache / queue / jobs", ""],
];

export async function readRepoFacts(repo: string): Promise<RepoFacts> {
  const stack: StackItem[] = [];
  const lines: string[] = [];
  const read = (f: string) => readFile(path.join(repo, f), "utf8").catch(() => "");
  const find = (patterns: string[], deep = 4) => fg(patterns, { cwd: repo, ignore: IGNORE, onlyFiles: true, deep, dot: true }).then((x) => x.sort());

  // ---- Node packages
  for (const f of await find(["package.json", "**/package.json"])) {
    let pkg: { name?: string; engines?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string> };
    try {
      pkg = JSON.parse(await read(f));
    } catch {
      continue;
    }
    const deps = { ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) };
    const names = Object.keys(deps).sort();
    if (names.length) lines.push(`${f}: dependencies ${names.map((n) => `${n}@${clean(deps[n]!)}`).join(", ")}`);
    if (pkg.engines?.node) {
      stack.push({ layer: "Runtime", tech: "Node.js", version: clean(pkg.engines.node), file: f });
      lines.push(`${f}: requires Node.js ${pkg.engines.node}`);
    }
    const scripts = Object.entries(pkg.scripts ?? {}).filter(([k]) => /^(start|build|test|migrate|lint|e2e|serve|dev)/.test(k));
    if (scripts.length) lines.push(`${f}: scripts ${scripts.map(([k, v]) => `${k} = "${v.slice(0, 120)}"`).join("; ")}`);
    for (const n of names) {
      const hit = KNOWN.find(([re]) => re.test(n));
      if (hit) stack.push({ layer: hit[1], tech: hit[2] || n, version: clean(deps[n]!), file: f });
    }
  }

  // ---- Python and Java manifests
  for (const f of await find(["requirements*.txt", "**/requirements*.txt"])) {
    const pkgs = (await read(f)).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("-"));
    if (pkgs.length) lines.push(`${f}: packages ${pkgs.join(", ")}`);
    for (const l of pkgs) {
      const [, name, ver] = l.match(/^([A-Za-z0-9_.\-]+)\s*(?:[=<>~!]=?\s*([\w.*]+))?/) ?? [];
      const hit = name ? PY_KNOWN.find(([re]) => re.test(name)) : undefined;
      if (hit) stack.push({ layer: hit[1], tech: hit[2] || name!, version: ver ?? "", file: f });
    }
  }
  for (const f of await find(["pom.xml", "**/pom.xml"])) {
    const x = await read(f);
    const boot = x.match(/<artifactId>spring-boot-starter-parent<\/artifactId>\s*<version>([^<]+)<\/version>/);
    if (boot) stack.push({ layer: "Backend", tech: "Spring Boot", version: boot[1]!, file: f });
    const arts = [...x.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)].map((m) => m[1]!).filter((a) => /spring|mybatis|hibernate|jpa|postgres|mysql|flyway|liquibase|junit|lombok/i.test(a));
    if (arts.length) lines.push(`${f}: artifacts ${[...new Set(arts)].join(", ")}`);
    for (const a of ["flyway", "liquibase"]) if (x.includes(a)) stack.push({ layer: "Migrations", tech: a === "flyway" ? "Flyway" : "Liquibase", version: "", file: f });
  }

  // ---- containers
  for (const f of await find(["Dockerfile", "**/Dockerfile", "**/*.Dockerfile", "Containerfile"])) {
    const from = [...(await read(f)).matchAll(/^FROM\s+(\S+)/gim)].map((m) => m[1]!);
    if (from.length) {
      lines.push(`${f}: container image built FROM ${from.join(", ")}`);
      stack.push({ layer: "Container", tech: "Docker", version: from.join(", "), file: f });
    }
  }
  for (const f of await find(["docker-compose*.y*ml", "compose*.y*ml", "**/docker-compose*.y*ml"], 3)) {
    const text = await read(f);
    const images = [...text.matchAll(/^\s+image:\s*["']?([^\s"']+)/gm)].map((m) => m[1]!);
    if (images.length) lines.push(`${f}: services use images ${images.join(", ")}`);
    for (const img of images) {
      const db = img.match(/^(postgres|postgis\/postgis|mysql|mariadb|mongo|redis|rabbitmq|mcr\.microsoft\.com\/mssql\/server)(?::([\w.\-]+))?/);
      if (db) stack.push({ layer: /redis|rabbitmq/.test(db[1]!) ? "Cache / queue" : "Database", tech: db[1]!.replace(/^.*\//, ""), version: db[2] ?? "", file: f });
    }
  }

  // ---- CI and deployment
  for (const f of await find([".github/workflows/*.y*ml", ".gitlab-ci.yml", "azure-pipelines*.yml", "bitbucket-pipelines.yml", "Jenkinsfile", "**/Jenkinsfile", ".circleci/config.yml"], 3)) {
    const text = await read(f);
    const name = text.match(/^name:\s*(.+)$/m)?.[1]?.trim();
    const runs = [...text.matchAll(/^\s*-?\s*run:\s*(.+)$/gm)].map((m) => m[1]!.trim().slice(0, 100)).slice(0, 12);
    lines.push(`${f}: CI pipeline${name ? ` "${name}"` : ""}${runs.length ? `; runs ${runs.join(" | ")}` : ""}`);
    stack.push({ layer: "CI/CD", tech: ciName(f), version: "", file: f });
  }
  for (const f of await find(["**/*.tf", "**/k8s/**/*.y*ml", "**/helm/**/Chart.yaml", "**/kubernetes/**/*.y*ml", "serverless.y*ml", "vercel.json", "netlify.toml", "Procfile", "app.yaml"], 4)) lines.push(`${f}: deployment config`);

  // ---- data and migrations
  for (const f of await find(["knexfile.*", "**/knexfile.*", "**/prisma/schema.prisma", ".sequelizerc", "**/.sequelizerc", "ormconfig.*", "**/flyway.conf", "**/liquibase.properties", "alembic.ini", "**/alembic.ini"], 4)) {
    lines.push(`${f}: migrations / data access config`);
    const tool = /knex/.test(f) ? "Knex migrations" : /prisma/.test(f) ? "Prisma Migrate" : /sequelize/.test(f) ? "Sequelize migrations" : /ormconfig/.test(f) ? "TypeORM migrations" : /flyway/.test(f) ? "Flyway" : /liquibase/.test(f) ? "Liquibase" : "Alembic";
    stack.push({ layer: "Migrations", tech: tool, version: "", file: f });
  }
  const migDirs = [...new Set((await find(["**/migrations/**/*.{js,ts,sql,py}", "**/db/migration/**/*.sql"], 6)).map((f) => f.replace(/\/[^/]+$/, "")))];
  for (const d of migDirs.slice(0, 5)) lines.push(`${d}/: migration scripts`);

  // ---- config key names (never values; never .env itself)
  for (const f of await find([".env.example", ".env.sample", ".env.template", "**/.env.example", "**/.env.sample"], 3)) {
    const keys = (await read(f)).split(/\r?\n/).map((l) => l.match(/^\s*([A-Z][A-Z0-9_]*)\s*=/)?.[1]).filter((k): k is string => !!k);
    if (keys.length) lines.push(`${f}: config keys ${keys.join(", ")} (names only)`);
  }

  return { stack: dedupe(stack), lines };
}

/** The tech stack table for the TDD. */
export function stackTable(stack: StackItem[]): string {
  if (!stack.length) return "";
  const order = ["Language", "Runtime", "Frontend", "Frontend state", "Component library", "Localisation", "Backend", "Validation", "Security", "Database access", "Database", "Migrations", "Cache / queue", "Cache / queue / jobs", "Observability", "Testing", "Container", "CI/CD"];
  const rank = (l: string) => (order.indexOf(l) < 0 ? order.length : order.indexOf(l));
  const rows = [...stack].sort((a, b) => rank(a.layer) - rank(b.layer) || a.tech.localeCompare(b.tech) || a.file.localeCompare(b.file));
  return [
    "| Layer | Technology | Version | Found in |",
    "|---|---|---|---|",
    ...rows.map((s) => `| ${s.layer} | ${s.tech} | ${s.version.replace(/\|/g, "\\|")} | \`${s.file}\` |`),
    "",
    "_Read from the repository's manifest files by `kbx discover -p docs`. Why each was chosen is in \"Why this stack\"._",
  ].join("\n");
}

function clean(v: string) {
  return v.replace(/^[\^~>=<\s]+/, "").trim();
}

function ciName(f: string) {
  if (f.startsWith(".github/")) return "GitHub Actions";
  if (f.includes("gitlab")) return "GitLab CI";
  if (f.includes("azure")) return "Azure Pipelines";
  if (f.includes("bitbucket")) return "Bitbucket Pipelines";
  if (f.includes("circleci")) return "CircleCI";
  return "Jenkins";
}

function dedupe(items: StackItem[]): StackItem[] {
  const seen = new Map<string, StackItem>();
  for (const s of items) {
    const k = `${s.layer}|${s.tech}|${s.version}`;
    const prev = seen.get(k);
    if (!prev) seen.set(k, { ...s });
    else if (!prev.file.split(", ").includes(s.file)) prev.file = `${prev.file}, ${s.file}`;
  }
  return [...seen.values()];
}
