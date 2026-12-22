# Test plan: discovery to spec

> **Audience:** developers and testers working on kbx.
> **Scope:** everything up to an approved spec. That covers reading code, documents, meetings and designs, the proposals a model makes, the checks on those proposals, review, and the generated documents. Writing code from the spec (planner, agent) is out of scope here and gets its own plan.

## 1. What "working" means

A spec produced by kbx must be:

1. **Grounded.** Every page points at evidence: a file and line range, a quote from a source document, or something observed in the running app. A model's proposal without evidence is rejected with a reason, never written.
2. **Reviewable.** Nothing a model writes becomes `approved` on its own. It lands as `proposed` or `draft` and waits in the review queue.
3. **Stable.** Running discovery again on unchanged code and documents changes no file. Human edits and review decisions survive every rerun.
4. **Private.** With `llm.localOnly` (the default), no code or document leaves the machine.
5. **Robust.** A model that is slow, wrong or answers garbage can make a step fail, but it cannot corrupt the KB.

## 2. Test levels

| Level | What | Where | How to run | When |
|---|---|---|---|---|
| L1 Unit | One module, fake model, small fixtures | `packages/*/test/*.test.mjs` | `pnpm test` | every change |
| L2 Pipeline | Whole path on `examples/sample-app` with a scripted model: scan, documents, features, summaries, verify, generated documents, rerun | `packages/cli/test/pipeline.test.mjs` | `pnpm test` | every change |
| L3 Benchmark | Real local models on real code and documents, scored against answer keys | `bench/` | `node bench/run.mjs --models …` | model or prompt changes, before a release |
| L4 Exploratory | A person runs kbx on an unfamiliar repo and reviews the KB | public repos, own projects | `kbx init && kbx discover` | before a release |

L1 and L2 need no model and no network and run in about a minute. L3 needs Ollama and takes from minutes (small models) to hours (14b on a CPU).

## 3. Test cases

Status: ✅ automated and passing · 🟡 covered by the benchmark only · ⬜ not yet automated (see section 6).

### 3.1 Static code scan (no model)

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| S-01 | Express routers mounted in another file (`app.use("/api/orders", router)`) | full path `/api/orders/...` | static.test: express | ✅ |
| S-02 | FastAPI `include_router(prefix=…)` across modules, aliases, nesting, relative imports | full paths; non-literal prefixes ignored | static.test: fastapi | ✅ |
| S-03 | Flask blueprints with `url_prefix` | full paths, one endpoint per method | static.test: flask | ✅ |
| S-04 | Spring `@RequestMapping` on the class plus `@GetMapping` and friends | prefixed paths | static.test: spring | ✅ |
| S-05 | React Router routes, page components, `fetch` calls | ui-route, component (page), api-call | static.test: express | ✅ |
| S-06 | Entities: Mongoose, Prisma, JPA (SQLAlchemy, Django and SQLModel in the extractor) | entity with fields | static.test: express, spring | ✅ |
| S-07 | Test files and folders (`*.test.*`, `test/`, `tests/`, `__tests__/`, `test_*.py`, `conftest.py`) | not scanned | static.test: test files | ✅ |
| S-08 | RealWorld API in Express, FastAPI, Spring | 19 of 19 endpoints, no extras | bench: static | ✅ 100% |
| S-09 | Sample app (Express, Python billing, Java inventory) | 12 of 12 endpoints | bench: static; pipeline.test | ✅ |
| S-10 | KB folder and `.kbx` never scanned | not in facts | plugin.ts (by construction) | ⬜ |
| S-11 | Next.js pages router API methods: `defaultHandler({ GET, POST })` keys, `req.method !== "POST"`, `switch (req.method)` | one endpoint per method; `ANY` when none found | static.test: next.js | ✅ |
| S-12 | Next.js `_app`, `_document`, `_error` | not pages | static.test: next.js | ✅ |
| S-13 | Several routes rendered by components with the same name | titled by route ("Settings › Billing") | static.test: next.js | ✅ |
| S-14 | Error pages (`/404`, `/500`) | one shared `errors` module, not a module each | static.test: next.js | ✅ |
| S-15 | Documenso (Next.js 13 + Prisma, 143 files) | all 20 API files covered, 9 of 9 entities | manual: [Documenso report](reports/documenso-2026-12-07.md) | ✅ |
| S-16 | API interface from the handler's code: path, query and body fields, status codes, access checks (Express, Next.js, FastAPI, Flask, Spring); definitions and log strings are not access checks | as described | pipeline.test (sample app); probe on Documenso | ✅ |
| S-17 | Angular: routes with `children` and lazy `loadComponent`; components with selector, `@Input`/`@Output` (and `input()`/`output()`), templateUrl or inline template; child components from the template | as described | thread.test: angular | ✅ |
| S-18 | User actions become Interactions: React `onClick`/`onSubmit`, Angular `(click)`/`(ngSubmit)`, `routerLink`, child output events; labels from visible text or the form's submit button | one Interaction per action, titled by component and label | thread.test | ✅ |
| S-19 | Call graph: handler → component methods → injected services (`constructor(private x: T)`, `inject(T)`) → HTTP client, across files; object-literal wrappers, hooks, CommonJS controllers; path-taking helpers (`ApiService.get(path)`, `requests.del(url)`) take each caller's path | the Interaction and the component call the right endpoints; chain listed in order | thread.test; React + Express RealWorld pair | ✅ |
| S-20 | Form rules before sending: Angular `Validators.*` in `fb.group`/`FormGroup`, template attributes (`required`, `minlength`, `type="email"`), messages under `*ngIf`/`@if` conditions and `mat-error` | rules with their messages on the submit Interaction | thread.test: angular | ✅ |
| S-21 | What the user sees after: `router.navigate`/`navigateByUrl`/`navigate()`, snack bar / toastr / toast / alert messages, `this.error = "…"`, `@Output` emits; success vs error branch (`error:` callback, `catchError`, `.catch`, catch clause) | reactions with their branch; `navigates_to` the matching Page | thread.test: angular | ✅ |
| S-22 | API → data from the handler's code: route → controller → service chain, model calls (`Order.find`, `prisma.order.create`, `repo.save` on `Repository<Order>`); URL heuristic only when none is found | `handlerChain`, `dataAccess`, `reads`/`writes` edges | thread.test; Express RealWorld (19/20 endpoints) | ✅ |
| S-23 | SQL in code: `pool.query("…")`, SQL in module constants and `` sql`…` `` templates; INSERT/UPDATE/DELETE/MERGE, SELECT with JOINs and CTEs; knex chains (`db('t').insert({…})`, `.select().from('t')`); inline route handlers | `dataAccess` with table, op and columns; `reads`/`writes` to the table's Entity; queried-but-undeclared tables flagged `declared: false` | data.test | ✅ |
| S-24 | Schemas: SQL `CREATE TABLE` / `ALTER TABLE ADD COLUMN` (`.sql` files), knex `createTable` migrations, Sequelize `define`/`init`; joined with the ORM model of the same table | one Entity per table with column type, required, key, references, default, check | data.test | ✅ |
| S-25 | Server validation: express-validator chains (inline or in a constant), Joi / Zod / Yup schemas (in the route file or imported, via `validate(schema)` / `celebrate`), `if (!x) return res.status(4xx).json({ error })` in the handler | Endpoint `validation` with messages and status; "Checked by the server" table | data.test | ✅ |
| S-26 | The database: `pg`, `postgres`, `mysql2`, `sqlite3`, `mssql`, `oracledb`, `mongoose`, `redis`, knex `client`, Sequelize `dialect`; only files that open a connection | one database Integration with env var **names** (never values); Entities `depends_on` it | data.test | ✅ |
| S-27 | NestJS DTOs: `@Body() dto: CreateOrderDto` / `@Body("order")` / `@Query()` with class-validator decorators (`@IsEmail`, `@Min`, `@Length`, `@IsIn`, `@IsOptional`…, messages), DTO imported directly or through a barrel; `@Param("id", ParseIntPipe)` | Endpoint `validation` with field (prefixed for keyed bodies), rule, `in`, message | data.test; nestjs-realworld (`POST /users`, `/users/login`) | ✅ |
| S-28 | TypeORM beyond repository calls: `createQueryBuilder(…).getMany()`, `getRepository(Order)`, `.insert().into(Order)`, `.delete().from(Order).execute()`, a builder held in a local (`const qb = …; qb.getMany()`), `manager.save(Order, x)`, camelCase repository fields | `dataAccess` read/write on the entity; only the call that runs the query counts | data.test; nestjs-realworld (20/21 endpoints, the other is `GET /`) | ✅ |
| S-29 | Redux and React classes: `this.props.onX()` / `props.onX()` resolved to the `mapDispatchToProps` entry; `class X extends React.Component` as a component; handler factories (`onSubmit={this.submitForm(a, b)}`, `this.submitForm = …` in the constructor) | Interaction `reach` chain to the API call | thread.test; react-redux-realworld (12/15 actions reach an API; of the other 3, two call none and one calls a callback passed down from the parent component, not followed) | ✅ |
| S-30 | Patterns from a real Angular + Express + PostgreSQL app: routers built by factories (`app.use("/x", express.json(), gifts(env, db))`) and routers passed to `registerX(router)`; zod `safeParse(req.body|query)` in handlers and zod 4 formats; HTTP helpers taking the method from the caller, injected request functions (parameter or class field), helpers wrapping helpers, path builders (`path(id)`), fields from `new X()`; `await a.b<T>()`; several actions on one template line; `CHECK (… IS NOT NULL)` not read as NOT NULL | full paths, validation with `in`, interaction reach to the API with the right method | thread.test; the app: 64/64 endpoints with full paths, 54/64 linked to the UI code that calls them (was 5) | ✅ |

### 3.2 Runtime crawl (Playwright)

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| R-01 | Concrete URLs map to route templates (`/orders/42` → `/orders/:id`) | template match | runtime.test | ✅ |
| R-02 | Crawl of a running app: runtime evidence on static nodes, runtime-only pages found, nothing clicked that changes data | as described | runtime.test | ✅ |
| R-04 | Crawl per role (login from env vars, storage state, anonymous): Role nodes, `access` (opened by, turned away: sent to login / 401 / 403) per page, `guarded_by` the roles that got in, calls per role; turned-away visits record nothing of the login page | as described; no credential values in the KB or crawl log | runtime.test: roles | ✅ |
| R-05 | `allowMutations` without `testEnvironment: true` | refused before the browser starts | runtime.test | ✅ |
| J-01 | Playwright and Cypress specs read as journeys: describe titles, `beforeEach`, `storageState` role, steps in source order (a waited-for response after the action that causes it), regex URLs as templates; skipped tests and unit tests left out | as described; typed values never read | journeys.test | ✅ |
| J-02 | HAR and Playwright trace (zip / folder) imported scrubbed: method, route template, status only; assets and other origins dropped; actions and requests interleaved by time | no header, cookie, body, query, token, email or typed value in the result | journeys.test | ✅ |
| J-03 | Steps linked to pages (route), the current page's actions (label/test id/handler), APIs (method + path); action inferred from a mutating request in a recording; unmatched steps kept and marked | as described | journeys.test | ✅ |
| REC-01 | Session from raw capture: route changes → open/see (duplicates merged), one fill per field, click+submit merged, calls attached to the step within `correlateMs`, polling (steady pace, or seen outside any step, or before Start) as background, marks at the next step; real values, foreign origins, assets, ids and query values never in the session; same capture → same bytes | as described | record.test | ✅ |
| REC-02 | Real browser, driven: panel in a closed Shadow DOM leaves app styles alone, panel clicks ignored, fill value only in the local details file, check-name and POST calls on their steps with status and time, polling as background, screenshots, raw trace | as described | record.test (skipped without a browser) | ✅ |
| REC-03 | Import: UserFlow with step table, sequence and screen-flow diagrams, background calls, raw-trace hint; edges to pages/actions/endpoints; screenshots as assets; newest session of the same workflow wins; a second import changes nothing | as described | record.test | ✅ |
| REC-09 | Values, screen changes and API data: masking; data told from the app's labels; Enter/double-click as one step; dialogs, field errors, auto-filled fields, row counts, enabled buttons on the step that caused them; field names and types per call; real values only in `raw/details.json`; passwords nowhere, trace and HAR dropped; `valuesInKb` masked/real/none, model text masked in all; screenshots out of the KB by default | as described | record.test (browser part skipped without a browser) | ✅ |
| REC-10 | Several tabs: open, popup window, Ctrl+click behind, switch by mouse or action, close; calls, changes and screenshots per tab; actions matched on that tab's page; another site by name only, a password typed there drops the trace | as described | record.test (browser part skipped without a browser) | ✅ |
| REC-11 | Workflow report: parts by mark or screen, sentences, entered values, data sent and loaded; real values, bodies and screenshots only from this machine's matching recording; masked on request; a shared studio never serves them; no file outside the recording | as described | studio server.test | ✅ |
| REC-12 | Walk only what is missing: a person's recording, a walk or a test covers a page in its role; changed code, no code version, a failed call, not reached or an untried action brings it back; settled reasons are not retried; a second run opens no browser; a changed page alone is walked and merged, the other pages stay; `--full` walks all; merged reports read each step's own recording | as described | record.test (browser part skipped without a browser); studio server.test | ✅ |
| REC-13 | Login on another site (email first, code, token exchange, tokens in session storage): recognised, waited for, kept, reused when the site has forgotten us, renewed during a walk, no window = error; a browser profile per role stays logged in; browser settings reach the page and wrong ones are refused; no password, cookie or token in the HAR | as described | login.test (browser part skipped without a browser) | ✅ |
| REC-14 | Step timing: ready after the step's calls answered and the screen is quiet; still changing when the next step came is marked; a page load with its first byte, paints, document ready; long tasks, layout shift, downloads (path on the app's origin, host elsewhere, no query); typing not waited for; in a real browser with a slow call, a chained call, a busy script and an image | as described | record-perf.test (browser part skipped without a browser) | ✅ |
| REC-04 | CLI: `kbx record --list` / `--import` / `--open`; refuses without a base URL, for a non-local app without `--yes`, and for an unknown role, before a browser opens; `discover -p journeys` reads the recordings folder | as described | cli record.test | ✅ |
| REC-05 | Autopilot plan: one walk per module from the KB, pages without ids first; only actions with no changing call, not submits, not matching `avoid` | as described | record.test | ✅ |
| REC-06 | Autopilot, real browser: login wall found and waited for (nothing recorded, credentials never in a session), login saved and reused on the next run; ids filled from links; safe tab opened with its call; no changing request reaches the app (login page excepted); unreachable id route listed; sessions import as "Walk" flows tagged autopilot | as described | record.test (skipped without a browser) | ✅ |
| REC-07 | Verify with recordings: unknown recorded actions and calls warn; 4xx/5xx warn, blocked calls ignored; slow calls noted against `slowMs`, warned on the endpoint against a linked NFR target; an action calling a different API than the code says warns; confirmed pages/actions/endpoints pass; `recordings: false` turns it off | as described | verify.test | ✅ |
| REC-08 | Journey tests: facts per feature (pages, actions, checks, messages, APIs, ACs); a plan with an unknown label, route, API or message is refused and asked again once; the rest rendered as Playwright code that parses; stamp skips unchanged facts and keeps edited files; config written once; generated tests link to their feature and covered ACs; run command carries base URL, login and results folder; `journeys run` refused without `testEnvironment` | as described | journey-tests.test; cli record.test | ✅ |
| J-04 | Each e2e test → TestCase `verifies` flow, actions, APIs (fills the RTM Tests column); role `performs` its flows; evidence `file#Lnn` passes verify | as described | journeys.test; Angular sample | ✅ |
| R-03 | No browser available | clear message from `kbx doctor` and discover | (manual) | ⬜ |

### 3.3 Documents and meetings (intake)

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| I-01 | Transcript cleanup (VTT/SRT): timestamps go, speakers stay | clean text | intake.test | ✅ |
| I-02 | DOCX text and headings | markdown text | intake.test | ✅ |
| I-03 | Quote check: verbatim passes, paraphrase and invention fail | support score | intake.test | ✅ |
| I-04 | Grounded items become proposed nodes with source links; invented ones are rejected | as described | intake.test | ✅ |
| I-05 | Missing quotes get one repair round; a made-up repair still fails | as described | intake.test | ✅ |
| I-06 | Grouping named by several features becomes a capability; one mention does not | as described | intake.test | ✅ |
| I-07 | Open decisions stay questions ("Who approves refunds?") | question on the source page, no requirement | intake: pipeline.test; bench: intake | ✅ / 🟡 |
| I-08 | Real model on the sample BRD and meeting | recall and precision against `bench/gold/shop.json` | bench: intake | 🟡 |
| I-09 | Audio through a local transcriber | text, audio stays local | (needs whisper.cpp) | ⬜ |
| I-10 | An item whose quote is an open decision ("we still need to decide…", "TBD", a question) is never a requirement, rule or feature | moved to the source's questions | intake.test | ✅ |
| I-11 | One title returned as Feature, Requirement and acceptance criterion becomes one item; "Capability: Capability: X" becomes "X" | one node, evidence merged | intake.test | ✅ |
| I-12 | People and roles named in the text become Role/Stakeholder items | all five roles of the sample BRD | bench: intake | 🟡 |
| I-13 | A failing model call fails the step and changes nothing; only the failed call is retried | as described | intake.test | ✅ |
| I-14 | A question about something the text never mentions is dropped (listed on the source page) | as described | intake.test | ✅ |
| I-15 | A repeated JSON key or a broken object around a valid list does not lose the items | items kept | intake.test | ✅ |
| I-16 | Same input, same model: identical proposals (temperature 0, fixed seed) | identical | bench (qwen2.5:7b intake twice) | 🟡 |
| I-17 | PDF sources without dependencies: Flate, ASCII85 and hex streams; WinAnsi text; two-byte fonts through ToUnicode maps; TJ word gaps and line moves; scans, encrypted files and non-PDFs refused with a message | text as written | intake.test (generated PDFs); a ReportLab plan PDF (28 k characters) | ✅ |
| I-18 | A part whose answer loops is split in half and asked again (down to about 1,200 characters) before the step fails | both halves answered, nothing lost | intake.test | ✅ |

### 3.4 Guided interview and Figma

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| V-01 | Questions come from gaps in the KB; answers become proposed nodes; replay is stable | as described | interview.test | ✅ |
| V-02 | Studio interview: required answers, choices stored as names | as described | studio-interview.test | ✅ |
| F-01 | Figma frames, components, prototype links become pages, components, navigation; code nodes linked, not duplicated | as described | figma.test (fake API) | ✅ |

### 3.5 Features from code

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| FT-01 | Proposals need real members, verbatim evidence, connected parts and title words found in the facts | rejects listed with reasons on the module page | features.test | ✅ |
| FT-02 | Proposals map onto existing features (from documents or people) instead of duplicating them | link, no new node | features.test | ✅ |
| FT-03 | Coverage round: parts no feature claims are asked about once more | attached or new feature | features.test | ✅ |
| FT-04 | Same-file endpoints count as connected; the HTTP method grounds the title verb | accepted | features.test: judge | ✅ |
| FT-05 | Rejected (deprecated) features are not proposed again; approved ones keep their links | as described | features.test | ✅ |
| CAP-01 | Capabilities: a grouping the code and recorded journeys support is proposed with `realizes` links and its evidence; one whose title says nothing its features say is rejected and asked about again; a feature tied to nothing in its group is left out; the critic can reject; duplicates only where code overlaps; everything listed on the product page | as described | capabilities.test (fake models) | ✅ |
| FT-07 | Tidying: kinds from the code (helpers followed through workspace barrels); navigation and technical features withdrawn and listed; pieces of one goal merged when the code ties them and the critic accepts; sessions that never use the pieces together undo a proposed merge from the cache, with no model call | as described | refine.test | ✅ |
| FT-08 | A person's action and a system's are never merged | rejected | refine.test: judgeMerge | ✅ |
| FT-09 | Code-suggested merges; a widget many features use, a shared screen or a read API is not a strong tie; a stale block is removed when its producer stops writing it | as described | refine.test: strongTie; reconcile.test | ✅ |
| MD-01 | Modules: areas grouped by weighted code ties (helpers and rendered components followed), average linkage, data-only areas attached; a model only names groups (a group's own name preferred over an area's); technical areas to Platform; a module named like an area is that area | as described | modules.test | ✅ |
| MD-02 | An approved module keeps its name and areas; a new area tied to it joins with no model call | as described | modules.test | ✅ |
| MD-03 | Declared modules (modules/ folders, NestJS, Django) used as they are, with no model | as described | modules.test | ✅ |
| SV-01 | Services: a polyglot monorepo (React web, Express API with Docker and Compose, shared library, Python worker) gives the right roles, ports, deployment, stores, integrations and config key names (no values); the workspace root is not a service; the web calls the API; the product page has a container diagram | as described | services.test | ✅ |
| SV-02 | One package over client/ and server/ is split; Go/Gin, Spring Boot, ASP.NET Core, Rails, Flutter, FastAPI and axum get their roles | as described | services.test | ✅ |
| SV-03 | Documenso: web (Next.js fullstack, Docker and Render), 5 libraries, prisma as the database package on PostgreSQL | as described | manual run 2026-12-17 | ✅ |
| MD-04 | Real model on Documenso: 15 areas -> Authentication, Documents, Account Settings, Platform; Stripe and Accounts alone | as described | manual run 2026-12-17 | ✅ |
| FT-06 | Real model on the sample app and the Express RealWorld app | recall and precision against the answer keys | bench: features | 🟡 |

### 3.6 Summaries and the critic

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| SU-01 | Only placeholder summaries are written; a summary a person wrote is never replaced | as described | pipeline.test (rerun) | ✅ |
| SU-02 | Junk answers (JSON, lists, refusals, too short or long) are not written | placeholder stays, failure reported | pipeline.test: garbage | ✅ |
| SU-03 | Real model: roles and login named when the code has them, nothing invented | per-summary checks | bench: summaries | 🟡 |
| VE-01 | Evidence and corroboration set confidence; problems go to the review queue | as described | verify.test | ✅ |
| VE-02 | Critic rejecting a summary sends it to review; verdicts cached | as described | verify.test | ✅ |
| VE-03 | Complaints about what a summary leaves out do not count | pass | verify.test | ✅ |
| VE-04 | Real model: passes true summaries, catches planted errors (incl. wrong relations) | `bench/gold/critique.json` | bench: critique | 🟡 |
| SU-04 | Summaries with guessing words (likely, probably, typically, appears to be) are not written | "answer not used" | pipeline.test: shape check | ✅ |
| SU-05 | Source documents and the Product page are not summarised by a model | placeholder stays for a person | enrich (by construction); E2E | 🟡 |
| VE-05 | A "partly supported" verdict is an advisory note by default; `--strict-critique` sends it to review | info / warn | verify.test | ✅ |
| VE-06 | `--critique` checks model-written BRD/TDD sections against the facts their writer saw and the section's ask; TBD and hand-edited sections are skipped | section check fail → needs-review | verify.test, docs.test | ✅ |
| VE-06 | A critic "problem" that only repeats a fact ("Reads: Order") is dropped | pass | verify.test | ✅ |
| VE-07 | The critic gets relations by page name in both directions, not bare ids | names in the prompt | verify.test: criticFacts | ✅ |
| VE-08 | Thread check: unresolved API call, form rules with no server check, write to an undeclared column, INSERT without a required column (defaults and primary keys excepted), undeclared table → warn; per-field form/server gap, no error feedback, API no screen calls, unused entity or database → note; complete thread → pass | as described; the warn sends the page to review | verify.test: thread | ✅ |
| VE-09 | Thread check on the Angular + Express + PostgreSQL sample | every action thread complete; 2 notes (no error feedback on list actions) | manual | ✅ |

### 3.7 KB, review and documents

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| K-01 | Rerun on unchanged input is byte-identical | no file changes | reconcile.test; pipeline.test | ✅ |
| K-30 | Word and PDF: the book with its capability pages as chapters (kbx comments gone, title once); links to chapters and to a capability's KB page kept, other KB links as text, web links kept; Markdown escapes and italic notes with code; a .docx with styles, numbering, footer, a bookmark per chapter on its first paragraph (Word drops empty ones, and an updated contents field drops them too, so it is not marked for update), links, tables with a repeated header, the picture scaled to the page; a diagram that fails is its text; `kbx export book`, `report` (masked; `--real` refused without the recording), bad paths and formats refused | as described; checked in Word 16 (21 pages, 19 pictures, every internal link to an existing bookmark) | export document.test; cli doc-export.test | ✅ |
| K-29 | Business areas and splitting: a capability in more than `splitAbove` workflows sent back once, then marked "Could be split"; one a person approved only marked; areas from `areasFrom` capabilities, checked (known ids, each once, 2 or more each, not a capability's title, at least 2); a capability from a document gets the link only; areas shown in the book and the Business view | as described | capabilities.test; docs book.test | ✅ |
| K-28 | Big diagrams cut at 15 boxes: capability map (overview with areas, one per capability), use cases, screen flow (by module, then by links; moves between parts counted), sequence (4 screens and 8 APIs a diagram), data model (by module, links to other parts named) | as described | docs diagrams.test | ✅ |
| K-27 | Business steps of a run without marks: cut where data is sent, a form submitted or a dialog with work closes, or at a new screen after work; named by the button, else the call that sent data, else the fields; repeats merged; what failed; marks still win; in the studio report, the book's workflows and the exported report | as described; real Documenso runs read as "Add Signer · Add recipient to document · Send document" | docs workflow.test; studio server.test | ✅ |
| K-26 | Studio: menu Read / Reports / Explore / Work; report pages with levels, status, own level and back, notes, several at once; decisions in kb/_reports/decisions.json; full security report only in local mode, counts when shared; bad status or id refused; graph coverage of features and capabilities | as described | studio server.test; checked in a real browser on Documenso | ✅ |
| K-25 | Book: narrative sections 1 to 5 and appendix A to D; capability pages with seven parts; health per capability (open speed and debt findings by workflow, API, page, KB id or file; fixed and ignored left out); whole-app health with security as counts only (the full report never read); proof, workflows, checked claims, gaps (questions apart from empty document sections), next steps from the data; stale capabilities left out; written unless `book: false` | as described | docs book.test; fills.test | ✅ |
| K-24 | Understand: approved capabilities only, their journeys (or their features' code); code picked from the workflow's pages, actions, components, APIs and data; secrets masked, line count kept; .env, keys, tests, dependency folders and paths outside the repo never shown or sent when asked; a claim kept only when its quote is on its lines (moved when miscounted), guesses dropped; critic drops unsupported claims; answers cached and claims checked again (changed code drops them); sections on workflow and capability pages; `kbx status` step 5 | as described | understand.test; cli steps.test | ✅ |
| K-23 | Security: secrets by kind and line only (placeholders, variables, examples aside; tracked critical, untracked medium, tests low), never a value in any output; .env in git; typosquats; http, git, tarball and other-registry sources; install scripts from the lockfile or the installed package, risky ones critical; obfuscation; access checks (login left out); OSV for public versions only and its answers kept; SARIF and npm audit imported; summary with counts only; `kbx security`, `--import`, `--share`, `set` | as described | security.test; cli report.test | ✅ |
| K-22 | Technical debt: imports read (type-only left out, require.resolve), relative files and Python modules resolved; circles; copied blocks (whitespace, comments, repeated lines aside); unsupported and deprecated packages; unused packages (a workspace library's import counts); several versions; large files; notes; untested features; endpoints nothing calls (webhooks left out); level moved by changes; decisions and the registry's answers kept; the registry never asked about scoped names without a lockfile; `kbx debt` and `kbx debt set` | as described | debt.test; cli report.test | ✅ |
| K-21 | Speed report: levels from the targets (an NFR wins); a failure in a person's workflow is critical; causes (chained calls, slow server, repeats, downloads, busy script, drawing after the data, layout shift); one finding per repeated call over all screens; only the newest recording and the newest walk of a screen; decisions (status, level, note) kept, decided findings no longer measured kept as not seen; `kbx sla` and `kbx sla set` | as described | sla.test; cli report.test | ✅ |
| K-20 | Step commands and `kbx status`: older commands count for their step; each step's state (done, partly, to do, again) and the next command from the KB, the recordings, open questions and the run history (a failed run does not count); an app over 40 pages without modules groups them before the walk; `connect` + `map` in a new folder; an older command run by hand names its step on stderr, one run by a step does not | as described | cli steps.test | ✅ |
| K-02 | Human content and edges survive regeneration | as described | reconcile.test | ✅ |
| K-03 | Vanished things become stale, never deleted; flow statuses never changed by discovery (except a tool's unreviewed guess, K-04) | as described | reconcile.test | ✅ |
| K-04 | A tool's unreviewed guess (proposed, inferred) is withdrawn when no longer made, even if others link to it; made again, it returns to review; its confidence follows the producer until reviewed | as described | reconcile.test | ✅ |
| RV-01 | Review queue: approve, reject, verify, flag, deprecate with globs; CR pages left to the CR | as described | review.test | ✅ |
| D-01 | Generated documents: tables, trees, traceability matrices, warnings instead of crashes | as described | render.test | ✅ |
| D-02 | Traceability thread: one row per action × API (screen via renders, feature via implements, requirement via satisfies, tests via verifies); requirements no action reaches still listed; gaps per row; `traceability.csv` with ids, BOM, formula-safe cells | as described | render.test: thread; Angular sample (10 rows) | ✅ |
| D-02 | Documents from a discovered KB: features and rules in the functional spec, stakeholders in the BRD, endpoints in the LLD | as described | pipeline.test | ✅ |
| D-03 | Rejected (deprecated) pages are left out of documents unless a template asks for that status | as described | render.test | ✅ |
| D-04 | Open questions from sources appear in the BRD with a link to their source; BRD lists users and roles | as described | render.test; pipeline.test | ✅ |
| D-10 | `sdlc` layout: the 00–15 tree in `_sdlc/`, READMEs rendered from the KB with links that resolve from nested folders, BRD/FRD/HLD/LLD/WBS/RTM rendered in place (RTM with its CSV), human-only folders with template and sample; the store never reads it as nodes | as described | layout.test | ✅ |
| D-15 | Per-node document links: the `docs` column links a node to its capability BRD / CR page (not to the page itself) from `_docs/` and the SDLC tree; the studio opens them by path and lists them under their template | as described | fills.test, server.test | ✅ |
| ST-T1 | Studio template editing: documents and tree READMEs saved as the KB's override (revision checked, front matter checked, no path escape); a document-only README edits its document; back to built-in removes the override | as described | server.test | ✅ |
| D-12 | Component spec: what the user can do in plain words (checks, API, success and error results, "no message when it fails"), events table (handler, chain, API, after), form checks with messages, stylesheets (Angular `styleUrl(s)`/`styles`, React imports) | as described | thread.test | ✅ |
| D-13 | OpenAPI 3.1 from the KB: path/query parameters and body from server checks (required, types, limits, enum, messages), status codes, entity schemas, `x-kbx-id`; ANY and deprecated endpoints left out; compare with a Swagger 2 / OpenAPI file (operations both ways, required fields not checked) | as described | openapi.test; Angular sample | ✅ |
| D-16 | Document set: product BRD with a document map, application TDD, a TDD per service, BRD and TDD per top module (areas are sections) and per feature under its module's folder; full TDD for workflows, short for reads; stale pages left out; a feature that moves module moves its documents and the empty folder goes | as described | docset.test | ✅ |
| D-17 | Documenso: 2 application documents, 6 service TDDs, 6 module BRDs and TDDs, 2 documents for each of 19 features; module TDDs with dependencies; feature TDDs with the APIs their screens call through shared helpers | as described | manual run 2026-12-17 | ✅ |
| D-18 | Diagrams from the KB: capability map, use cases (roles of the flows, else a user), screen flow (recorded moves with what was clicked, outside screens dashed, screens gone left out), sequence (states moved shown), states (scoped, assumed marked), deployment (platform, bundles, stores), scoped ER | as described | diagrams.test | ✅ |
| D-19 | Documenso: 116 Mermaid diagrams in the document set all parse in a browser (mermaid 12); Document.status DRAFT → PENDING (send) → COMPLETED (sign), Recipient sendStatus, signingStatus, readStatus | as described | manual run 2026-12-18 | ✅ |
| SV-05 | Entity states: Prisma enum values and default; what code sets and checks first (where clause, condition object, ternary, `!==`); kinds (Field.type) are not states; unchecked moves assumed from declared order | as described | states.test | ✅ |
| SV-04 | Calls through helpers: the API a screen calls via a helper in another package, with the call's method and a path built in pieces; the most specific path wins | as described | refine.test (callsIn) | ✅ |
| D-11 | Layout ownership: templates, samples and pages people add are never overwritten; added pages listed in the folder README; `_templates/layouts/` overrides a README; `kb.yaml` layouts render with `kbx docs`; a second run writes nothing | as described | layout.test | ✅ |
| D-05 | Every document opens with document control (status of the content, sources) and an introduction (purpose, scope by module, how to read it) | as described | pipeline.test | ✅ |
| D-06 | Functional spec describes each feature in full: use case, screens, APIs (🔒 when the code checks access), data, rules, acceptance criteria | as described | pipeline.test | ✅ |
| D-07 | LLD: API details per module (parameters, body, responses, access checks, callers) and a data dictionary | as described | pipeline.test | ✅ |
| D-08 | Test strategy lists scenarios that follow from status codes, access checks and use-case flows | as described | pipeline.test | ✅ |
| D-09 | Use cases: invented roles become "User"; APIs or routes not linked to the feature, quoted screen elements not in the facts, status codes no linked API returns, guessing words or steps unrelated to the feature reject the answer; unchanged inputs are not rewritten; hand edits are kept | as described | pipeline.test: use case checks | ✅ |
| D-14 | Component spec prose (`discover --enrich`, "generate" route): a "How it works" description per component and screen with actions, from its actions, checks and messages only; quoted names, paths and status codes not in the facts, lists, code or guessing words reject the answer (one repair round); unchanged inputs are not rewritten; hand edits are kept; `verify --critique` checks it against the actions found in the code; the UI spec includes it | as described | pipeline.test: component specs | ✅ |

### 3.8 Models, privacy and robustness

| ID | Case | Expected | Automated in | Status |
|---|---|---|---|---|
| L-01 | `localOnly`: cloud providers refused for every task | error naming the setting | ollama.test: privacy | ✅ |
| L-02 | Ollama gets a real context window (16k), not its 4096 default | `num_ctx` sent | ollama.test | ✅ |
| L-03 | Streaming replies (Ollama, OpenAI SSE, plain JSON) | text assembled | ollama.test | ✅ |
| L-04 | Caches keyed by model: switching models never reuses answers | different keys | ollama.test | ✅ |
| L-05 | `kbx init` picks an installed model | model in config | ollama.test: pickLocalModel | ✅ |
| L-06 | A plugin that fails does not stop the others or mark their nodes stale | as described | run.test | ✅ |
| L-07 | A model answering garbage: no proposals, no junk in the KB, code scan intact | as described | pipeline.test: garbage | ✅ |
| L-08 | A model stuck repeating itself is stopped early, not run to the token limit | error "started repeating itself", answer discarded | ollama.test: isLooping; bench (llama3.2) | ✅ |
| L-09 | A slow model call has a time limit (`llm.providers.*.timeoutMs`, bench `--timeout`) | call fails, step reports it | bench | 🟡 |
| L-10 | Summaries that are code, JSON, lists, refusals or the wrong length never replace the placeholder | "answer not used" | pipeline.test | ✅ |
| L-11 | A critic that gives no verdict does not fail verify | info result, not cached | bench: critique (llama3.2:1b, 10 no-verdicts) | 🟡 |
| L-12 | Connection drop or HTTP 5xx before the answer (local runner restarting) | retried once; a second failure or a timeout is reported | ollama.test | ✅ |
| L-13 | Kiro via `kiro-cli` (no API): prompt on stdin, answer from stdout, colour codes and spinner frames removed, runs in `.kbx/kiro`, no `--trust-*` flags | clean answer; failures and timeouts reported, never used as an answer | command.test; kiro.test (stand-in kiro-cli) | 🟡 real Kiro not tried |
| L-14 | LLM profiles: `--llm <name>` / `KBX_LLM` switch routes per run; a config without profiles behaves as before; unknown profile is an error | as described | command.test; kiro.test | ✅ |
| L-15 | A profile's `cloud: ["kiro"]` approves only Kiro; every other cloud provider is still refused; the run says where data goes | as described | command.test | ✅ |

## 4. Benchmark (L3)

`bench/run.mjs` runs each stage for each model on fresh copies and scores the result against answer keys, without asking a model to judge:

| Stage | Corpus | Answer key | Score |
|---|---|---|---|
| static | sample app, RealWorld Express, FastAPI, Spring | `gold/shop.json`, `gold/realworld.json` | endpoint F1 |
| intake | sample app BRD + meeting transcript | `gold/shop.json` → `intake` | F1 of typed recall and precision (−10% if an open decision becomes a requirement) |
| features | sample app, RealWorld Express | feature groups by endpoint | F1 of group recall and grounded precision |
| summaries | 6 endpoints per corpus | rules over the code | share of checks passed |
| critique | 5 true, 10 planted-error summaries | `gold/critique.json` | balanced accuracy |

Overall: 25% intake, 25% features, 20% summaries, 20% critic, 10% reliability. The report (`bench/results/report.md`) ranks the models and lists every miss, so a score can always be traced to concrete items.

The answer keys are judgments written by hand. When a model finds something real that the key lacks, fix the key, and say so in its `note`.

## 5. Exit criteria for "spec ready"

- L1 and L2: all pass.
- Static scan: 100% on the four benchmark corpora.
- With the recommended local model: intake and features F1 ≥ 70%, summaries ≥ 85%, no stage errors.
- The critic: only an "unsupported" verdict moves a page to review by default; "partly" is an advisory note on the page. On the real sample app, qwen2.5:7b's "partly" verdicts were mostly wrong (23 of 23 pages flagged before this rule), although it scores 89% on the planted test. Use `--strict-critique` only with a critic that scores ≥ 90% and is a different model from the writer.
- Reruns: the same input and model give the same KB (temperature 0).

## 6. Not yet covered

| Gap | Why it matters | Next step |
|---|---|---|
| Runtime crawl without a browser, and on a real app in CI | Playwright is central to brownfield discovery | add a CI job with Chromium; doctor message test |
| Audio transcription | meetings are a main source for greenfield | test with a short clip and whisper.cpp when available |
| Large repositories (thousands of files) | time and memory | benchmark on a big open-source app |
| Frameworks not scanned: Vue, Angular templates, GraphQL, gRPC, .NET, Go | many real apps | add extractors when needed; the benchmark shows the gap |
| Repo docs as input (README, /docs) for brownfield | part of the original plan, not built | see the end-to-end report |
| S-10 (KB never scanned) | by construction only | small unit test |
