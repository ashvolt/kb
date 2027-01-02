# kbx: a knowledge base of your application, kept true to its code

`kbx` reads an application (its code, the running app, and the documents people wrote about it) and builds a **knowledge base (KB)** that everyone can read and correct: business owners, managers, business analysts, developers and testers. From that KB it writes the documents teams usually write by hand, checks every page against the code, and keeps them current as the code changes.

The KB is plain Markdown in git. The same KB can then drive delivery: a change request starts as an edit to the KB, and work items, code and verification follow from it.

## What you get

| | |
|---|---|
| **The book** | The whole application in one readable narrative: what it is for, what people can do, how it is built, how well it works, what is not known yet. Every number in it comes from the KB, never from a model |
| **Business documents** | A BRD for the product, each capability and each module; functional and UI specifications; a glossary of the domain's words |
| **Technical documents** | A TDD for the application, each service and each module; HLD, LLD, traceability matrix, test strategy, and an OpenAPI 3.1 description of every API |
| **Evidence on every page** | Each page links to the code it describes (`file#Lx-Ly`). Each sentence of a BRD or TDD links to the KB pages it comes from. Business pages are written without code names; technical pages name things exactly |
| **Recorded workflows** | Walk a workflow in the running app once; kbx turns it into a page with business steps, timings, API calls and diagrams. Real values stay on your machine |
| **Reports** | Technical debt, security (secrets, risky packages, missing access checks) and speed, ranked and with fixes. No model involved |
| **The studio** | A browser editor to read, correct, review and approve the KB, with graph, business, technical and runtime views |
| **Exports** | Word and PDF with the diagrams drawn; Confluence pages in reading order; Jira, Azure Boards, Linear and GitHub Issues for work items |

## How it works

kbx builds the KB in eight steps, one command each. `kbx status` shows where each step stands and what to run next.

| Step | Command | What it does | Model |
|---|---|---|---|
| 1 | `kbx connect` | Settings and KB folder; checks the models and the browser | |
| 2 | `kbx map` | Reads the code: screens, user actions, APIs, server checks, data, services | none |
| 3 | `kbx watch` | Walks the running app (`--auto`), or records a workflow you perform | |
| 4 | `kbx group` | Proposes features, modules and capabilities, each checked against the code and the recordings | writer, critic |
| 5 | `kbx understand` | A model reads the code of each approved workflow; every claim names its file and lines and is checked | writer, critic |
| 6 | `kbx verify` | Checks every page against the code and the recordings; `--critique` adds a second model | (critic) |
| 7 | `kbx ask` | Asks what the code cannot show (goals, rules, acceptance criteria); with files, reads your documents | (writer) |
| 8 | `kbx book` | Writes the glossary, summaries, use cases, BRD and TDD sections, and every document | writer |

**Principles.**

- **Private by default.** With `llm.localOnly`, nothing goes to a cloud model you have not approved. Screenshots, recordings and secrets never leave the machine.
- **Facts check the models.** Models propose and write; deterministic checks and a second model judge. An answer that names something the facts don't contain is refused, and what no source states is marked **TBD**, never guessed.
- **People decide.** Nothing becomes `verified` without a person, and nothing a person wrote is overwritten.
- **Reproducible.** Running again on unchanged code leaves every file byte-identical, so a git diff of `kb/` is a reliable change signal.

## Get started

| You want to | Read |
|---|---|
| Describe an existing application on a machine with Kiro, step by step | [Describe an application with kbx and Kiro](docs/kiro-setup.md) |
| Use kbx on a project: every feature, command and setting | [How to use kbx](docs/how-to-use.md) |
| See the whole loop on a sample app in about 20 minutes | [Getting started](docs/getting-started.md) |

Install from source (Node.js 22 or newer):

```bash
git clone https://github.com/ashvolt/kb && cd kb
pnpm install && pnpm build
pnpm pack:all && npm i -g ./packs/*.tgz    # a global `kbx` from local tarballs (nothing is published)
```

Try it on the bundled samples: `pnpm demo`, then open `examples/sample-app/kb/index.md` (React + Express + Mongoose, FastAPI + SQLAlchemy, Spring + JPA). `examples/angular-express-pg` is a second sample (Angular + Express + PostgreSQL).

## Commands

**Build the KB** (in this order):

```bash
kbx connect                          # 1 settings, KB folder, models and browser checked
kbx map                              # 2 read the code
kbx watch --auto                     # 3 walk the running app; kbx watch "Create project" records a workflow
kbx group                            # 4 features, modules, capabilities to approve
kbx understand                       # 5 each approved workflow's code read and checked
kbx verify --critique                # 6 every page checked against code and recordings
kbx ask                              # 7 questions the code cannot answer; kbx ask <files…> reads documents
kbx book                             # 8 glossary, summaries, BRD and TDD sections, documents
kbx status                           # where each step stands, and what to run next
```

**Reports, review and sharing:**

| Command | Does |
|---|---|
| `kbx debt` · `kbx security` · `kbx sla` | Technical debt, security and speed reports (`set <id> --status …` keeps a decision) |
| `kbx review` | What waits for a decision: `approve 'FEAT-*'`, `reject`, `verify`, `deprecate` |
| `kbx studio` | The browser editor at http://localhost:4321 (`--host 0.0.0.0 --token …` to share on your network) |
| `kbx check` · `kbx check --docs` | Validate the KB; list document sections still TBD |
| `kbx ready` [`--feature <id>`] [`--cr <id>`] [`--rebuild`] [`--ci`] | Is a feature complete enough to build from the KB alone? Items 0 (its scope, confirmed with `--confirm-scope`) to 13, each with what it lacks; a change that lowers a feature it touches stops `kbx cr accept` |
| `kbx check --current` [`--strict`] | Is the KB true to the code now? The code steps run again on a copy; any fact that differs fails (CI, no browser, no model). `kb/_meta/pin.json` holds the commit and file fingerprints behind "Facts from the code as of commit …" on every document and pack |
| `kbx export book` · `export doc` · `export report` | Word and PDF |
| `kbx export openapi [--compare file]` | OpenAPI 3.1, and its differences from an existing spec |
| `kbx export model` | The data model as JSON Schema 2020-12 (`model.schema.json`): neutral types, keys, references, lifecycle, no framework words |
| `kbx export confluence [--dry-run]` | Publish the documents and pages to a Confluence space |
| `kbx export sync jira` | Mirror work items in a tracker; state syncs both ways |

**Spec-first delivery:**

| Command | Does |
|---|---|
| `kbx cr new "<title>"` · `cr submit` · `cr approve` | A change request as a KB edit on a branch, reviewed as a pull request; approval plans the work |
| `kbx work start STORY-…` · `work submit` | A branch and a context pack for a developer, then a pull request |
| `kbx agent run STORY-… --submit` | Or let an agent build it, supervised by your tests and `kbx verify` |
| `kbx sync` · `kbx cr accept` | Merged work becomes done; verified pages become verified |

**Utilities:** `kbx ls -t Endpoint` · `kbx show PAGE-orders` · `kbx search export csv` · `kbx impact ENT-order` (what a change affects) · `kbx findings` (what needs a decision) · `kbx signoff` (sign a layer) · `kbx doctor` · `kbx version` · `kbx kiro models --set`.

Older command names still work and print the step they now belong to: `kbx discover` (map, group), `kbx record` (watch), `kbx intake` and `kbx interview` (ask), `kbx docs` (book).

## Modules

Each module reads and writes one format, so each can be used on its own.

| Package | Use it for |
|---|---|
| [`@kbx/spec`](packages/spec) | The KB format: node types, schemas, file store, graph index (impact analysis), reconciliation, validation |
| [`@kbx/discovery`](packages/discovery) | Pluggable discovery. Built-in plugins: `static` (code scan), `services`, `runtime` (crawler), `journeys` (e2e tests and recordings), `intake` (documents and transcripts), `features`, `modules`, `capabilities`, `glossary`, `docs` (BRD and TDD sections), `figma`. Load your own by package or path |
| [`@kbx/verify`](packages/verify) | Code-evidence checks, code and runtime corroboration, safe GET probes, second-model critique; confidence and the review queue |
| [`@kbx/docs`](packages/docs) | The document engine and 21 built-in templates (book, BRD, TDD, HLD, LLD, specs…), each overridable per KB |
| [`@kbx/llm`](packages/llm) | Model adapters (Kiro, Ollama, LM Studio, vLLM, any OpenAI-compatible server, Anthropic, any CLI), per-task routing, the local-only guard |
| [`@kbx/studio`](packages/studio) | The browser editor: pages, live documents with diagrams, reports, graph and views, board, review queue, interview, change requests, whiteboards |
| [`@kbx/planner`](packages/planner) | KB diff → epics, stories and tasks; context packs for builders |
| [`@kbx/flow`](packages/flow) | Change requests, approvals, branches and pull requests on GitHub, GitLab, Azure DevOps, Bitbucket or plain git |
| [`@kbx/export`](packages/export) | Word and PDF, Confluence, and work items in Jira, Azure Boards, Linear and GitHub Issues |
| [`@kbx/agent`](packages/agent) | Build work items from context packs: a built-in loop, or Claude Code, Aider or any CLI agent |
| [`kbx`](packages/cli) | The CLI, plus every module re-exported as an SDK |

## The KB format

Every module reads and writes one format: **[docs/spec/kb-format.md](docs/spec/kb-format.md)**.

- **The graph is the documentation.** Each page is one Markdown file: its frontmatter is the graph (type, links, evidence), its body the readable page.
- **40 page types** across business, functional, UX and API, architecture, quality, operations, delivery and provenance, linked by **23 kinds of link**.
- **Two lifecycles.** *Truth* (`proposed → approved → verified`, plus `draft`, `changed`, `stale`…) is separate from *work* (`todo → in-progress → done`).
- **Ownership.** Tools rewrite only their own generated blocks and the links they made, recorded in a committed ledger. Nothing is ever deleted automatically.

---

# Reference

## Documents

All documents are Markdown templates with query blocks, rendered from the KB into `kb/_docs/`. Override any of them in `kb/_templates/`, or edit one in the studio (**Edit template**).

- **The book** (`book.md`) and a page per capability in seven parts: overview, workflows (with the claims checked in the code), requirements, design, proof, health and gaps. The book's appendix holds the glossary and the data.
- **The business book and the developer book** (`business/`, `developer/`; branch `book-v2` until merged): the same rows written once per reader. Business: start here, the product on a page, capabilities and features, people and access (shown to against allowed to), business objects and their statuses, the screen guide, asked for against built, changes and new work, health and risk, what needs a decision, and a brief per feature, with no code, routes or commands. Developer: start here, run it, system map, roles and access checks, words to code, screen atlas, findings, change impact, test map, reference, quality. `kbx findings` compares the code with itself (no model), `kbx signoff` signs the business or the code layer, asked again only when that layer changes, and `kbx impact --diff --pr` gives the block for a pull request.
- **A document set grouped by module.** A short product BRD with a map of every document; the application TDD (services, modules, data, deployment); a TDD per service; a BRD and a TDD per module and per feature. Each carries diagrams drawn from the KB: capability map, use cases, screen flow, sequence, entity states, data model and deployment. Diagrams over 15 boxes are cut into an overview and parts.
- **Whole-product documents:** BRD, TDD, functional specification, UI specification, HLD, LLD, WBS, test strategy, and a traceability matrix that reads both ways (requirement → feature → screen and API → server checks → table → test), also as `traceability.csv`.
- **Sections that write themselves.** A template's `fill` blocks declare the sections it needs, and `kbx book` writes them onto the capability or product page:
  - business sections only from your documents and interview answers, quoted word for word;
  - the rest from the KB and the repository's config files, every sentence linked to the KB pages it comes from.
  - What no source states is written **TBD** with an open question; `kbx check --docs` lists those gaps.
  - `for: business` or `for: technical` in a fill sets its readers. `style:` in `kb.yaml` sets the team's spelling, tone and words.
- **Component specs** say in plain words what a user can do on each component ("“Create order”: checks customer email (required, a valid email), quantity (1 to 100); sends POST /api/orders; on success goes to /orders/:id"), then the events, handlers, call chains, form checks and their messages, for developers.
- **OpenAPI 3.1** (`openapi.json`): request bodies and parameters from what the server checks, the status codes the code returns, entity schemas from the data model; nothing guessed. `kbx export openapi --compare swagger.yaml` lists operations missing on either side and required fields the server doesn't check.
- **Word and PDF:** `kbx export book` (the book and every capability page), `kbx export doc <files>`, `kbx export report FLOW-<id>`, with the diagrams drawn in a headless browser on your machine.
- **Documentation tree (optional).** For teams that expect a fixed folder structure, `kbx docs --layout sdlc` (or `layouts: [sdlc]` in `kb.yaml`) also arranges the same content into a 00–15 folder tree in `kb/_sdlc/`, with templates for the parts only people can write.

## Recorded workflows

`kbx watch "Create project"` opens the running app with a small Start/Stop panel. Walk the workflow; kbx records each step (which element, what was entered, masked; what changed on the screen; each API call with status, time and field names; a screenshot) and turns it into a workflow page: business steps, a timed step table, a sequence diagram and a screen-flow diagram, linked to the screens, actions and APIs found in the code. Real values, API data, screenshots and the raw trace stay on your machine (`kbx watch --open`).

`kbx watch --auto` does the same without a person: it walks every module from the KB, asks only for the login, never changes data, and lists the screens it could not reach. For workflows that change data, `kbx journeys generate` writes Playwright tests from what the KB knows (every label, route and message checked against it), and `kbx journeys run` runs them against a test environment.

## Real customer data

Set `"data": "real"` in `kbx.config.json` when the app holds real customer data. It is also assumed when the app is not on this machine or people log in with Microsoft. `kbx privacy` says which mode applies and why. On real data, recordings keep no trace, HAR, video or real values, and block requests that change data (`record.allowPosts` lets a path through). Saved logins are kept outside the repository for 8 hours, screenshots are deleted after `privacy.keepRawDays` (7), and a synced folder such as OneDrive gets a warning.

Everything kbx sends or hands over goes through one check first. That covers model calls, Confluence and tracker requests, work packs, Word and PDF files, and OpenAPI files. A secret stops it (a private key, a JWT or bearer token, a cloud or Git token, or a password in a connection string). So does any value a recording saw, which kbx keeps only as salted hashes in `.kbx/canary.json`. On real data, e-mail addresses, phone numbers, IBANs, card numbers and Microsoft tenant, app and group ids are masked, keeping their shape. Work packs never quote `.env` files, keys or saved logins, and on real data they leave out seed, fixture and dump files. Each hand-over appends a line to `.kbx/egress/<day>.jsonl`: when, to whom, what for, its size and SHA-256, and what was masked or stopped. The log holds no values.

`kbx privacy log` prints the log. `kbx privacy scan [paths]` checks the KB as if it were sent, and exits 1 on a secret or recorded value, so it can run in CI. `kbx privacy canary add <value>` adds a value that must never leave. `kbx privacy purge` deletes raw files and screenshots, and `kbx privacy logout` deletes saved logins. Text that is the app's own and safe to share goes in `privacy.allow`.

## Writing a discovery plugin

```js
// my-plugin.js
import { definePlugin } from "@kbx/discovery";

export default definePlugin({
  id: "discovery.openapi",           // producer id: names its provenance ledger, never change it
  mode: "brownfield",
  description: "Endpoints from openapi.yaml",
  async discover(ctx) {              // ctx: repo, kb (read-only use), workDir, options, llm, log
    return {
      drafts: [{ id: "API-get-orders", type: "Endpoint", title: "GET /orders",
                 attrs: { method: "GET", path: "/orders" }, evidence: { code: ["openapi.yaml#L10-L30"] },
                 blocks: { openapi: { heading: "OpenAPI", content: "…" } } }],
      warnings: [],
    };
  },
});
```

Add `"./my-plugin.js"` to `discovery.plugins` in `kbx.config.json`. The runner reconciles your drafts under your producer id. Your plugin cannot overwrite humans or other plugins, and it can merge into nodes that other plugins also produce.

## Static discovery coverage

| Area | Detected |
|---|---|
| Backend routes | Express/Koa (incl. cross-file `app.use` mounting), NestJS, Next.js app & pages routers, FastAPI / Flask (prefixes, blueprints), Django `urls.py`, Spring `@*Mapping` |
| UI | React components (function and class) and render tree, react-router routes, Next.js pages; Angular components (selector, inputs, outputs, template), routes with children and lazy `loadComponent` |
| User actions | Clicks and submits on screens (React `onClick`/`onSubmit`, Angular `(click)`/`(ngSubmit)`, `routerLink`, child-component output events), each an **Interaction** page: the handler, the functions it runs, the APIs it reaches, the form rules checked first (Angular `Validators`, `required`/`minlength`/… attributes) with the messages the template shows, and what the user sees after (navigation, snack bar / toast messages, error text) |
| FE → BE | `fetch`, axios, Angular `HttpClient`, `api.*`/`http.*` clients matched to endpoints, also through services, hooks and wrappers in other files (call graph), and Redux `connect`: `props.onX()` / `this.props.onX()` followed into `mapDispatchToProps` |
| API → data | The handler's path through controllers and services, and the model calls it makes there (`Order.find`, `prisma.order.create`, `repo.save`, TypeORM query builders and `manager.save(Order, …)`); the URL's resource name only when none is found |
| API → server checks | express-validator chains, Joi / Zod / Yup schemas passed to validation middleware, NestJS `@Body()`/`@Query()` DTOs with class-validator decorators and `Parse*Pipe` params, and `if (!x) return res.status(400)…` checks in the handler, with their messages ("Checked by the server") |
| Data | Mongoose, TypeORM, Prisma, Sequelize, SQLAlchemy, SQLModel, Django, JPA; SQL tables from `.sql` files (`CREATE TABLE`, `ALTER TABLE`) and knex migrations, with column types, keys, references, defaults and checks; SQL and knex queries in code give the tables and columns each endpoint reads and writes |
| Database | The database the code connects to (PostgreSQL, MySQL, SQLite, SQL Server, Oracle, MongoDB, Redis) and the **names** of the environment variables it is configured with; values are never read |

## Runtime discovery (crawler)

`kbx discover --plugin runtime` opens the running app in a real browser (playwright-core ships with kbx and drives an installed Edge/Chrome, or `npx playwright install chromium`; `kbx doctor` checks it can start one) and records, per page: the route, a screenshot, the API calls made while loading, links, forms with their fields, and the actions offered. Results merge into the nodes static discovery made (same ids) and add what static analysis cannot see: runtime-built URLs, `window.open` downloads, menu-driven pages, endpoints outside the scanned code.

It is **read-only by design**: it follows links, never submits forms, blocks every POST/PUT/PATCH/DELETE (recorded, not sent) unless `allowMutations` is set, which is only accepted together with `testEnvironment: true` (a disposable environment), and never clicks logout-like buttons. With `explore: true` it clicks each other button once on a fresh page to learn which endpoint each UI action calls.

```jsonc
"discovery": { "options": { "runtime": {
  "baseUrl": "http://localhost:5173",
  "start": "npm run dev",           // optional: started and stopped by kbx
  "explore": true,
  "auth": { "login": { "path": "/login", "fill": { "#email": "${KBX_USER}", "#password": "${KBX_PASS}" }, "submit": "button[type=submit]" } }
} } }
```

**Per role.** With `roles`, the app is crawled once per role, each in its own browser session. Each role becomes a Role page; each page records which roles opened it and which were turned away (sent to the login page, or refused with 401/403), and is `guarded_by` the roles that got in when some did not. API calls are recorded per role. A role without `login` or `storageState` crawls anonymously. Credentials are read from environment variables named in `fill`; their values are never written to the KB or the crawl log.

```jsonc
"roles": [
  { "name": "admin",    "login": { "path": "/login", "fill": { "#email": "${KBX_ADMIN_USER}", "#password": "${KBX_ADMIN_PASS}" }, "submit": "button[type=submit]" } },
  { "name": "customer", "storageState": ".kbx/customer.json" },
  { "name": "anonymous" }
]
```

## User journeys (e2e tests and recordings)

`kbx discover --plugin journeys` turns the end-to-end paths users take into UserFlow pages. It reads:

- **e2e tests**: Playwright (`page.goto`, `getByRole`/`getByLabel`/`getByText`/`locator`, `click`/`fill`/`check`/`selectOption`, `expect(page).toHaveURL`, `toBeVisible`, `waitForResponse`, `request.post`) and Cypress (`cy.visit`, `cy.get`/`cy.contains`, `type`/`click`, `cy.intercept`, `cy.url().should`). `describe` titles, `beforeEach` steps and `test.use({ storageState })` (the role) are followed. Each test also becomes a TestCase that `verifies` the flow and the actions and APIs it exercises, so the traceability matrix fills its Tests column. Unit tests are skipped.
- **recordings**: HAR files (browser dev tools, Playwright `recordHar`) and Playwright traces (`trace.zip` or an unzipped trace folder). When a recording only has the request, the step names the one action on the current page that sends it (marked as inferred).

Each step links to what the KB already knows: the page (by route), the action on that page (by label, test id or handler), the API (by method and path). Steps nothing matches stay in the list, marked “not found in the KB”. Flows `navigates_to` their pages, `performs` their actions and `calls` their APIs; a role `performs` the flows it was seen in.

**Scrubbed on import** (HAR files and traces; for `kbx watch` sessions see [how to use kbx](docs/how-to-use.md)). Only the method, the path reduced to a route template (ids, emails and tokens become `:param`; origin, query and hash dropped) and the status of each request are read. Headers, cookies, request and response bodies, other origins and the values a test or user typed are never read into the KB, and nothing raw is copied.

```jsonc
"discovery": { "options": { "journeys": {
  "tests": ["e2e/**/*.spec.ts"],                // default: *.spec/test/e2e.* and *.cy.* files that use Playwright or Cypress
  "recordings": ["recordings/*.har", { "path": "test-results/**/trace.zip", "role": "admin" }]
} } }
```

## Greenfield intake

`kbx intake <files…>` copies BRDs, PRDs, notes (`.md`, `.txt`, `.docx`, `.pdf` with a text layer) and meeting transcripts (`.vtt`, `.srt`) into `kb/_assets/sources/`, then the `generate` model proposes capabilities, features, user flows, requirements, business rules, acceptance criteria, NFRs, people, terms and integrations. Every item must quote its source: quotes that are not in the text are **rejected** and listed on the Source page with the model's open questions. Accepted items are `proposed` and link to their sources. Recordings are transcribed by a local command (`discovery.options.intake.transcribe`, e.g. whisper.cpp); only the transcript is kept.

## Guided interview

No documents yet? `kbx interview` asks what the KB is still missing and turns each answer into `proposed` nodes, without a model:

- the product's purpose, who uses it (roles), what the business must be able to do (capabilities);
- for each capability without features: what users can do; for each feature: who can do it, how we know it works (acceptance criteria, `Given … when … then …` is understood), and its rules or limits;
- performance and security targets (NFRs), other systems (integrations), and words that need a definition.

Questions follow the gaps, wherever the nodes came from: a feature found by intake or in the code that has no acceptance criteria gets that question too. Answer a list one item per line (`Title: description` adds a description); `skip` comes back later, `quit` stops, and `kbx interview` picks up where you left off (`--list` shows what is open). The answers are kept as a readable transcript in `kb/_assets/interview/answers.md`; every run rebuilds the nodes from it, so editing an answer there (or answering again) updates the KB. Nodes that intake or a person created are only linked, never rewritten. Answers can also be piped in for scripted setups.

**In the studio**, *Interview* asks the same questions one at a time, so people who never open a terminal can answer: roles are picked as chips, "Skip for now" and "Nothing to add" work as in the terminal, and each answer shows the pages it added. It writes the same transcript, also on a team server.

## Designs from Figma

```jsonc
// kbx.config.json
"discovery": { "options": { "figma": { "files": "https://www.figma.com/design/AbC123/Shop", "images": true } } }
```

`kbx discover -p figma` (with `FIGMA_TOKEN` set to a personal access token) reads the file and proposes the to-be UX: each screen (a top-level frame, also inside sections) becomes a `Page`, each component or component set (variants) a `Component`; instances become `renders` links and prototype connections `navigates_to` links. The text on each screen is kept on its page, so the product's own words are there for features, the interview and reviews. With `images`, a PNG of each screen is stored in the KB. Pages named like *Components*, *Archive* or *Cover* are skipped (`pages` picks them by name).

When a page or component with the same name already exists (found in the code, or written by a person), its design is attached to it (a *Design* section and a link) instead of creating a duplicate: that is how design and code meet. **Data:** read-only; the request carries only the token and the file key, and the token is never sent to the image download host.

## Features from code

A scanned codebase has pages, components and endpoints, but nothing says which **features** they add up to. `kbx discover -p features` asks the `generate` model (local by default) to group each module's parts into user-facing features ("Export orders to CSV"), and checks every suggestion against the KB before it is proposed:

- it must cite pages, components, forms or endpoints of that module (unknown ids are dropped);
- its evidence (a route, a field, a label) must appear word for word in those parts' facts or code;
- its parts must be connected in the graph (a page that calls the endpoint, a component it renders);
- its title must use words found there.

Accepted features are `proposed`, with an `implements` link from each part, and wait in the studio's review queue. When the code implements a feature the KB already has (from intake or a person), the parts are linked to it instead of creating a duplicate. Suggestions that fail a check are listed with the reason on the module page. A rejected proposal (deprecated) is not suggested again; approved features keep their links on later runs. Answers are cached, so rerunning on unchanged code changes nothing. Add `"features"` to `discovery.plugins` to run it with every `kbx discover`.

**Tidying.** Each feature then gets a kind from its code (access, workflow, change, system, read; navigation, display and technical are not features and stay part of their page or service), following imported helpers into the app's own packages. The model proposes merges of pieces of one goal ("Request password reset" + "Reset password" → "Reset a forgotten password"); a merge is kept only when the code ties the pieces, it does not mix a person's action with a system's, the recorded sessions do not argue against it, and the critic accepts it. New sessions (`kbx watch`, `kbx journeys run`) recheck features and capabilities from the cached answers, with no new model call.

## Modules from areas

The static scan cuts the code into areas by URL (`login`, `signup`, `sessions`…): too small to group documents by. `kbx discover -p modules` groups them into modules ("Authentication"). Modules the code declares (NestJS/Angular modules, Django apps, `modules/` folders) are used as they are. Otherwise the code groups the areas by weighted ties (features spanning them, calls into each other's APIs, data one owns and the other uses, linked screens), and a model only names each group; a critic may reject it. Technical areas (errors, health, test endpoints) go to a Platform module. On Documenso the 15 areas became Authentication, Documents, Account Settings and Platform; Stripe and Accounts stay modules on their own.

## Services from any repo shape

A repo may hold one app, a front end and an API, a monorepo of many, or code in several languages. `kbx discover -p services` finds each codebase from its manifest (package.json, pyproject or requirements, go.mod, pom/gradle, Cargo, csproj, Gemfile, composer, pubspec, Dockerfile) and gives it a role: web, api, fullstack, worker, function, cli, mobile, library or database. A workspace root is not a service; one package over `client/` and `server/` folders is split by folder. Each Service page lists its framework, language, how it runs (scripts, ports), how it is deployed (Docker, Compose, Render, Vercel, Fly, Procfile, serverless…), its data stores and integrations, the names of its config keys (never their values), the screens, endpoints and data it holds by module, and its connections: the packages it uses and the APIs of other services its screens call. The product page gets a container diagram. No model is used. On Documenso: one Next.js full-stack app, five libraries and a Prisma database package on PostgreSQL, deployed with Docker and Render.

## Capabilities from features

Features say what users can do; **capabilities** group them by business purpose ("Document signing", "Billing"), and the capability BRDs hang off them. An existing app has none in its code. `kbx discover -p capabilities` asks the `generate` model to group the features, and judges each grouping with two independent sets of evidence, like a discriminator judges a generator:

- **the code**: each feature must share data, an API, a screen or a module with another feature of the group, or sit near one in the graph; a feature tied to nothing in its group is left out;
- **the running app**: recorded journeys (kbx watch, e2e tests and their runs, traces; not the autopilot's walks, which only follow the modules) show which features people use together;
- **a critic model** (the `critique` route) accepts or rejects each grouping with both numbers in front of it;
- the title must use words its features use.

What was rejected goes back to the model once, with the reasons. Accepted capabilities are `proposed`, with `realizes` links from their features, and say on their page how strongly the code and the journeys support them. The model may also point out a feature found twice ("Sign up" / "Sign up for an account"): kbx notes it on both pages only when their code overlaps. Groupings onto a capability the KB already has (from documents or a person) only link to it. Everything proposed, rejected and left out is listed on the product page.

## Verification (the discriminator)

`kbx verify` checks every page against independent evidence and writes a **Verification** section on it:

| Check | Pass | Problem |
|---|---|---|
| code | `file#Lx-Ly` still exists | file gone, lines past end → fail |
| corroboration | seen in code *and* in the running app | only at runtime → warn; never reached → note |
| thread | each link from the screen to the table holds: action → endpoint → server checks → data → declared columns | action calls an API that does not exist, form-only checks with no server check, a write to an undeclared column, an INSERT missing a required column, an undeclared table → warn; no error feedback, API no screen calls, unused entity → note |
| probe (`--probe`) | parameter-free GET answers (401/403 count as present) | 404/405 → fail |
| critique (`--critique`) | a second model agrees the summary matches the code | partly → warn, unsupported → fail |
| recording | recorded flows agree with the code: no unknown actions or calls, no 4xx/5xx, the API the code says, fast enough (NFR or `record.slowMs`) | unknown action/call, error, different API, NFR missed → warn; slow, call not in the code → note |
| section (`--critique`) | a second model agrees each BRD/TDD section written by `discover -p docs` is supported by its facts and answers what the section asks | partly → warn, unsupported → fail |

The thread check reads only the KB (no model, no re-scan); turn it off with `--no-thread`. Confidence is computed from those results. Drafts with problems move to `needs-review` (the studio's review queue); a failing `verified` page goes back to review. Verify never marks anything `verified`: that is a human decision.

### Review queue

Whatever waits for a person is listed by `kbx review` (and in the studio's Review queue): `proposed` pages (from intake, the interview, feature proposals or a colleague), verified pages whose code `changed`, pages flagged `needs-review`, and `stale` pages discovery no longer finds. `--drafts` adds pages discovery wrote that nobody confirmed yet.

```bash
kbx review                         # the queues, with the actions that apply to each
kbx review approve 'FEAT-*'        # ids or globs; also reject, verify, flag, deprecate
kbx review verify PAGE-orders      # the code changed, the page still describes it
```

Pages that belong to an open change request are approved with the request (`kbx cr approve`), which also plans the work; work items and change requests are not reviewed here. Rejected proposals become `deprecated` and are not proposed again. Commands that add or flag pages (`discover`, `intake`, `interview`, `verify`) end with a one-line summary of the queue, and `kbx doctor` suggests what to do next.

## Spec-first delivery (change requests)

A change starts in the KB, not in the code. Everyone edits the same pages, and git keeps the history.

| Step | Command | What happens |
|---|---|---|
| 1. Open | `kbx cr new "<title>"` | Branch `cr/<slug>` and a CR page with **Asked** (the request in the asker's words), **Acceptance criteria** and **To be**. Edit the KB on that branch (studio or any editor): add a requirement, change a rule, plan an API, deprecate a page. |
| 2. Submit | `kbx cr submit` | Each `- AC-n: Given …, when …, then … [RULE-x, API-y]` line becomes an AcceptanceCriteria node that `verifies` the ids in brackets (a line taken out deprecates its node). Changed nodes become `proposed`. The CR page and the pull request list every change in plain language, plus what else is linked to it. |
| 3. Approve | `kbx cr approve` | Reads the approvals from the pull request (or `--by` with plain git). Refuses if the spec changed after submission. Nodes become `approved`, the diff base is pinned, and the **planner** writes the epic, stories and tasks. Merge the pull request. |
| 4. Build | `kbx work start STORY-…` | Branch `work/<story>`, state `in-progress`, and a **context pack**: the story, acceptance criteria, the spec with what changed, neighbouring nodes and the code they point at. Hand it to a developer or an agent. |
| 5. Review | `kbx work submit STORY-…` | State `in-review`, pull request with the spec and acceptance criteria. |
| 6. Sync | `kbx sync` · `kbx work done STORY-… --commit <sha>` | Merged pull requests, and work branches merged by hand, mark items `done`; done rolls up task → story → epic → CR. Work built without a branch (or in another repository) is marked done with the commit it is in. |
| 7. Accept | `kbx map && kbx verify && kbx cr accept` | Writes the change back into the KB. **Automatic:** "What was asked and changes made" (with the work's commit) on the features, requirements and rules it touched; each criterion linked to the test lines that name it (`[AC-1]`, a range `[AC-1..3]` in a test the change touched, or the criterion's id anywhere); work items done. **To check:** pages one link from the change, and other APIs that change the same data, listed on the CR under "Check these after the change". **Blocks:** an implementation page without a passing verification, a planned page the code does not show, a criterion no test names, a value a person wrote that the code contradicts, and code under the change's pages that changed since it was read (this one cannot be forced). `--force` needs `--reason`, kept on the CR. Then the CR's nodes become `verified`. |

**In the studio**, *Change requests* does steps 1–3 and 7 without the command line: open a CR, switch to its branch, see each spec change as a line diff, preview the work approval will plan, submit, approve (approvals come from the pull request; with plain git you type the approver), follow the stories' progress and accept. CRs that live on other `cr/*` branches are listed too. These actions commit and push as you, so they run only in local mode; a team server shows them read-only.

**Planning rules** (deterministic, re-runnable, human edits kept): a changed Feature, UserFlow, Requirement, NFR, BusinessRule or Role becomes a story. A changed Page, Endpoint, Entity, Form… becomes a task under the story it serves (found through the graph). Existing implementations of a changed business node get "adapt" tasks. Every story gets a test task covering its acceptance criteria, and a warning when it has none. Glossary and people changes need no work. `kbx plan --base <rev>` plans any KB diff without a CR (for example a to-be view).

**Story narratives** (optional): `kbx work narrate [ids…]` asks the `generate` LLM route (local by default) for a short user story, "As a …, I want …, so that …", written in a *Story* section at the top of each planned story. The model only sees the story's own content and the CR's reason; technical stories are skipped. Re-running rewrites only stories whose plan changed, and a narrative you edited is never overwritten. Trackers show it first when `export.body` is `summary`. The plan itself stays deterministic.

`kbx work pack STORY-… [--base <rev>]` prints the context pack again at any time; what changed is shown against the revision the CR was approved on.

**Git hosts.** The host is detected from the `origin` URL; `flow.host` in `kbx.config.json` overrides it (`kind`, `apiUrl` for self-hosted servers, `tokenEnv`). Tokens are read from environment variables only: `GITHUB_TOKEN`/`GH_TOKEN`, `GITLAB_TOKEN`, `AZURE_DEVOPS_TOKEN`, `BITBUCKET_TOKEN` (or `BITBUCKET_USERNAME` + `BITBUCKET_APP_PASSWORD`). With plain git (or `flow.host.kind: "git"`) nothing leaves the machine: reviews are files under `.kbx/flow/reviews/` and "merged" means the branch is in its target. Pull-request descriptions contain KB titles and change summaries and are sent only to the host you push to.

## Agents

`kbx agent run <STORY|TASK|BUG>` does step 4 for you, under supervision:

1. `kbx work start`: branch, `in-progress`, context pack.
2. The **builder** implements the pack.
3. Any edit to the KB is reverted: the KB is the approved spec, not the builder's to change.
4. Your checks run (`agent.checks`, e.g. `npm test`). Then the code is rediscovered and `kbx verify` runs on the spec nodes.
5. On failure, the test output and verification failures go back to the builder (`agent.maxAttempts`, default 3).
6. Only a passing run is committed (code and KB in separate commits). With `--submit` a pull request opens. A failing run leaves its changes uncommitted on the work branch for a person, and the work item gets an **Agent runs** table either way.

| Builder | What it is | Data |
|---|---|---|
| `builtin` | A read / edit / search / run loop over the `code` LLM route. Files are confined to the repository outside the KB; only allow-listed commands run (`agent.commands`, default: the checks). Transcripts in `.kbx/agent/`. | local by default |
| `claude-code` | `claude -p --permission-mode acceptEdits`, prompt on stdin | cloud |
| `aider` | `aider --yes-always --no-auto-commits --message-file …` | depends on its model |
| your own | `agent.builders.<name>: { command, args, stdin, local }`; `{promptFile}` and `{packFile}` are replaced (e.g. OpenHands, a team script) | you declare it |

While `llm.localOnly` is true, builders that send code off the machine need `--allow-cloud` for each run. People can always take the same work item with `kbx work start`.

## Issue trackers and Confluence

`kbx export sync [tracker] [ids…]` mirrors epics, stories, tasks and bugs in the team's tracker. Nothing is exported until a tracker is configured:

```json
{
  "export": {
    "trackers": {
      "jira": { "kind": "jira", "url": "https://acme.atlassian.net", "project": "SHOP" },
      "boards": { "kind": "azure", "url": "https://dev.azure.com/acme", "project": "Shop", "process": "agile" },
      "linear": { "kind": "linear", "team": "ENG" },
      "gh-issues": { "kind": "github" }
    },
    "body": "full"
  }
}
```

| Tracker | Hierarchy | State | Dependencies | Credentials (env) |
|---|---|---|---|---|
| Jira Cloud / Server / DC | epic → story (`parent`, or `epicLinkField` on Server) → sub-task | workflow transitions by status name, falling back to status category | `Blocks` issue links | `JIRA_EMAIL` + `JIRA_API_TOKEN` (Cloud), `JIRA_TOKEN` (Server PAT) |
| Azure Boards | Epic → User Story / PBI / Issue / Requirement → Task (per `process`) | `System.State` per process template | Predecessor links | `AZURE_DEVOPS_TOKEN` or `AZURE_DEVOPS_EXT_PAT` |
| Linear | parent / sub-issues | team workflow states, by name or state type | `blocks` relations | `LINEAR_API_KEY` |
| GitHub Issues | sub-issues | open + `kbx:<state>` label; done / cancelled close as completed / not planned | "Depends on" line | `GITHUB_TOKEN` or `GH_TOKEN` (repo from the `origin` remote) |

- **Content goes one way.** The KB is the spec, so titles and descriptions flow KB → tracker, with KB links rewritten to tracker items or to the page on the git host (`export.kbUrl`, derived from the remote). Each description ends with a note to edit the KB instead.
- **State goes both ways.** It is merged three ways against the last sync: whichever side moved wins; if both moved, it is a conflict until you fix one side or pass `--prefer kb|tracker`. Map names with `statusMap` / `typeStatusMap` when your workflow differs.
- **Assignees come back** into `attrs.assignee`.
- The mapping is `kb/_meta/export/<tracker>.json` plus `external.<tracker>` on each page. Commit them so the team shares one mapping.
- `--dry-run` reads the tracker and writes nothing. `kbx export status` works offline.
- **Data:** a tracker receives what `export.body` allows: `full` pages, their `summary`, or `title` only. Self-hosted Jira and Azure DevOps Server keep it in-house.

### Confluence

`kbx export confluence` publishes the KB's pages and composed documents (BRD, HLD, LLD, test strategy…) to a Confluence space, one way:

```jsonc
// kbx.config.json
"export": { "confluence": { "baseUrl": "https://acme.atlassian.net/wiki", "space": "SHOP", "parentId": "123456" } }
```

- **Page tree:** *<product> knowledge base* (with a **Start here** guide for business readers and developers) → *<product> · Documents*, in three branches in reading order (*Business documents*: book, BRD, each capability's page with its BRD under it, module BRDs, specs; *Technical documents*: TDD, HLD, service and module TDDs, LLD; *Testing and planning*), and one page per KB folder (*Business*, *Functional*, *API*…) → a page per node. By default the node pages are the kinds readers open (`DEFAULT_TYPES`: no components, tests, config, sources, stakeholders or security controls); `"types": ["all"]` publishes every kind, or list your own. Work items stay in the trackers (`"work": true` adds them); `"docs": false` skips the documents.
- **Links between KB pages become Confluence page links.** Mermaid diagrams are drawn as pictures in the headless browser and attached to their pages, with the code folded under them; `"diagrams"` picks `picture+code` (default), `picture`, `code`, or `macro` with `"mermaidMacro"` (the macro of a Mermaid app installed in Confluence). Other images and whiteboards are not uploaded; the page names the KB file instead.
- **Edits belong in the KB.** A page edited in Confluence since the last publish is reported as a conflict and left alone; `--force` replaces it. Pages of nodes removed from the KB are reported, not deleted. Titles are unique per space: a page kbx did not create with the same title is a conflict, never overwritten.
- Only changed pages are sent. The mapping is `kb/_meta/publish/confluence.json`; commit it. `--dry-run` lists the pages without reading or sending anything (no token needed). The KB's git remote, when there is one, adds "view source" links.
- **Credentials:** Cloud uses `CONFLUENCE_EMAIL` + `CONFLUENCE_API_TOKEN` (or the `ATLASSIAN_*` names); Data Center uses a personal access token in `CONFLUENCE_API_TOKEN` alone. **Data:** the space receives the full text of every published page; a self-hosted Data Center keeps it in-house.

