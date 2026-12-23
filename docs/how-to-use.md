# How to use kbx

This guide is for the people who run kbx on a real project: developers, SDETs, business analysts and tech leads. It covers both starting points, an application that already exists and one that does not yet. Then it goes through every feature: what it gives you, the commands, the settings, and where the result lands.

For a first walk-through on the sample app, see [Getting started](getting-started.md). For machines that only have Kiro, see [Describe an application with kbx and Kiro](kiro-setup.md). The format of the knowledge base itself is in the [KB Format Specification](spec/kb-format.md).

- [1. The idea in one minute](#1-the-idea-in-one-minute)
- [2. Set up once](#2-set-up-once)
- [3. The flow for an existing application](#3-the-flow-for-an-existing-application)
- [4. The flow for a new application](#4-the-flow-for-a-new-application)
- [5. Every feature, how to use it](#5-every-feature-how-to-use-it)
- [6. Settings reference](#6-settings-reference)
- [7. Data and safety](#7-data-and-safety)

## 1. The idea in one minute

kbx keeps a **knowledge base (KB)** of your application in the repository: one Markdown page per thing (a feature, a page, an API endpoint, a table, a business rule, a test), linked to each other. Tools write their parts of a page; people write theirs, and neither overwrites the other.

The KB is filled from evidence (the code, the running app, recorded workflows, tests, documents, interviews, designs) and checked against independent evidence before anything is called verified. From it, kbx renders the documents (BRD, TDD, functional spec, HLD, LLD, traceability, test strategy, UI spec, OpenAPI). Changes start as edits to the KB (a change request), become planned work, are built by people or agents, and are verified against the code before they are accepted.

```
existing app:  code ─► discover ─► verify ─► review ─► documents
               running app ─► crawl / record / journey tests ─► verify
new app:       documents, interviews, designs ─► proposed KB ─► review ─► documents
both:          change request (KB edit) ─► approve ─► plan ─► build ─► verify ─► accept
```

## 2. Set up once

**Install** (nothing is published to a registry; you build the tarballs):

```bash
git clone <this repository> kbx && cd kbx
pnpm install && pnpm build && pnpm test
pnpm pack:all && npm i -g ./packs/*.tgz     # a global `kbx`
kbx version                                 # kbx version, its commit, and the version of each step
```

**In your project:**

```bash
cd path/to/your/app          # or an empty folder for a new app
kbx init                     # kbx.config.json and kb/kb.yaml; options: --repo <path> --kb <dir> --product <name>
kbx doctor                   # what is set up, what is missing, what to do next
```

- **Commit** `kb/` and `kbx.config.json`.
- **Keep out of git:** `.kbx/` (work files, logs, recordings, test results). `kbx init` adds it to `.gitignore`.

**Pick a model** (only some steps need one; everything else works without):

| Option | When | How |
|---|---|---|
| Local model (default) | Data must stay on the machine | Ollama with `qwen2.5:7b` (writer) and optionally `qwen2.5:14b` (critic); `llm.providers.local` points at `http://localhost:11434/v1` |
| Kiro | The machine has Kiro and no model API | `kbx kiro init`, then `kbx kiro models --set` ([guide](kiro-setup.md)) |
| A cloud model | Allowed for this project | a provider with `"kind": "anthropic"`; set `llm.localOnly` to false or approve it per profile |

Each task has a route: `llm.routes.summarize`, `generate`, `critique` and `code`.
- **Profiles:** `llm.profiles` holds named setups, chosen per run with `--llm <profile>` or `KBX_LLM`.
- **Kiro model, one run only:** `--kiro-model <id>`.
- **Parallel model calls:** `-j <n>` runs that many calls at once in a step.
- **A slow step:** `--debug` writes a timed log to `.kbx/logs/`.

## 3. The flow for an existing application

You have code (and maybe a running test environment). kbx describes what is there, and you confirm it.

kbx builds the KB in eight steps, one command each. **`kbx status`** shows where each one stands and the command to run next, so you can stop and come back at any time.

| # | Command | What it does | You get |
|---|---|---|---|
| 1 | `kbx connect` | Writes `kbx.config.json` and `kb/kb.yaml` (first time), checks the models and the browser | The settings; what works and what is missing |
| 2 | `kbx map` | Reads the code (`discover -p static services`) | Pages, components, user actions, form checks, API endpoints, data entities and the database, linked; the codebases and what calls what. No model |
| 3 | `kbx watch --auto --role <role>`, then `kbx watch "Create project" --role <role>` | Walks the running app module by module, then records the workflows that matter (`kbx record`). The only step that logs in | One walk per module with the pages it could not reach; a UserFlow page per workflow: steps, API calls with timings, messages, screenshots, diagrams. Run again after code changes: it walks only what is missing |
| 4 | `kbx group` | Proposes features, modules and capabilities (`discover -p features modules capabilities`), judged against the code and the recordings | Proposals for you to approve (`kbx review`) |
| 5 | `kbx understand` | A model reads the code of each workflow of the approved capabilities (5.23) | Claims with file and lines, each checked against the code; a "How it works in the code" section per workflow and capability |
| 6 | `kbx verify` | Checks every page against the code and the recordings | A Verification section per page; problems to the review queue |
| 7 | `kbx ask`, `kbx ask <docs…>` | The questions the code cannot answer (`interview`); your documents (`intake`) | Roles, capabilities, acceptance criteria, rules |
| 8 | `kbx book` | The glossary (`discover -p glossary`), summaries and use cases (`discover --enrich`), BRD and TDD sections (`discover -p docs`), documents, OpenAPI | Composed documents in `kb/_docs`; TBD with a question where nothing states it (`kbx check --docs` lists them) |

Then: decide with `kbx review` or `kbx studio` (nothing becomes "verified" without evidence); tests for workflows that change data with `kbx journeys generate <FEAT>` and `kbx journeys run --role <role>`; share with `kbx studio` or `kbx export confluence`. The older commands named in brackets still work.

From then on, every change goes through a change request ([section 5.8](#58-change-requests-spec-first)). After code changes, run `kbx map && kbx verify` again (in CI if you like), and `kbx status` for the rest. Pages whose code changed show up as `changed` in the review queue.

**Order matters a little:**
- The autopilot (step 3) walks the modules and pages the scan found, so map first. On an app with more than 40 pages, group the modules before the walk (`kbx group --only features modules`): without modules it walks only 40 pages. `kbx status` says so when it applies.
- Capabilities (step 4) are judged against your recordings, so record the main workflows first.
- Journey tests need features, and get much better with a recorded workflow of the same feature: the recording gives the model the way into pages with an id, the real labels, and the messages the app shows.

## 4. The flow for a new application

There is no code yet. The KB starts from what people know, and every item is `proposed` until someone approves it.

| # | Step | Command | You get |
|---|---|---|---|
| 1 | Start | `kbx init --product "Shop"` in an empty repository | The KB skeleton |
| 2 | Documents and meetings | `kbx intake brd.docx notes.md meeting.vtt` | Proposed capabilities, features, flows, requirements, rules, acceptance criteria, NFRs, people, terms; every item quotes its source, unquoted claims are rejected |
| 3 | Ask what is missing | `kbx interview` | Questions about gaps (who uses it, what they need, how we know it works); answers become proposed nodes |
| 4 | Designs | `kbx discover -p figma` (with `FIGMA_TOKEN`) | Proposed pages and components from the Figma file, with screen images and navigation |
| 5 | Decide | `kbx review`, `kbx review approve 'FEAT-*'` | Approved scope |
| 6 | BRD and TDD | `kbx discover -p docs`, `kbx docs`, `kbx check --docs` | Capability BRDs and a TDD from your templates; empty sections listed for approvers |
| 7 | Plan the build | `kbx cr new "First release"` … `kbx cr approve` | Epics, stories and tasks from the approved KB, with acceptance criteria |
| 8 | Track | `kbx export sync jira` (or azure, linear, github) | Work items mirrored in the tracker |
| 9 | Build | `kbx work start STORY-…` or `kbx agent run STORY-…` | A branch and a context pack per story; an agent can build it under your tests |
| 10 | Close | `kbx work submit`, `kbx sync`, `kbx discover && kbx verify`, `kbx cr accept` | Done work rolled up; the KB verified against the new code |

Once the first code exists, the project is an existing application. Add `"static"` (and later `"runtime"`) to `discovery.plugins` and follow [section 3](#3-the-flow-for-an-existing-application). Designs and code meet on the same pages: a Figma screen and the code page with the same name become one page.

## 5. Every feature, how to use it

### 5.1 Describe the code (static discovery)

`kbx discover` runs the plugins in `discovery.plugins` (default `static`) and writes what they find into the KB.

- **Finds:** routes and pages, components and what they render, user actions (with the handler, the call chain, the API called, the checks on form fields and the messages they show), API endpoints (Express, Nest, Next.js, Spring, .NET and more), the server's checks, entities and the database schema.
- **Writes:**
  - pages under `kb/` (`ux/pages`, `ux/components`, `ux/interactions`, `api`, `data/entities`, `business/modules`);
  - the composed documents under `kb/_docs` (skip them with `--no-docs`).
- **Settings:** `discovery.options.static.exclude` (globs) for generated code, demos and fixtures.
- **Rerunning** updates only what kbx wrote. Your text in a page stays. A thing that is no longer found is marked `stale`, never deleted.
- `kbx plugins` lists all plugins; `-p <name>` runs only the ones named.

### 5.2 Name the features (features from code)

`kbx discover -p features` asks the `generate` model to group each module's parts into user-facing features ("Upload a document").

- **Checks:** every suggestion is checked against the KB (the parts must exist, belong together, and the wording must match them).
- **Result:**
  - accepted features are `proposed`, with `implements` links;
  - rejected suggestions are listed with the reason on the module page.
- **Reruns:** answers are cached, so unchanged code costs nothing. The prompt holds code facts only (no model-written summaries), so `--enrich` does not change it; new links (`-p services` run for the first time) do, so run services first. A feature you rejected is not proposed again.
- Add `"features"` to `discovery.plugins` to run it on every discover.

**Tidying (on by default):** small models split one goal into pieces and call screens that only lead somewhere features. kbx then tidies the list:

- **Kind, from the code** (`kind` on each feature; helpers the screen imports are followed into your own packages):

  | Kind | Code signal | Feature? |
  |---|---|---|
  | access | writes through sign-up, log-in, password APIs | yes |
  | workflow | an action API (`/send`, `/sign`, `/approve`) or a status changes | yes |
  | change | a form, or a POST/PUT/PATCH/DELETE | yes |
  | system | only webhooks or jobs, no screen | yes |
  | read | lists, details, downloads | yes |
  | navigation, display | links only, or one widget | no: part of its page |
  | technical | health, errors, test endpoints | no: part of the service |

- **Merges:** the code suggests merges (a part or write API only a few features share, or nearly the same title), and the model proposes features that are one goal of one actor (add + delete recipients → "Manage recipients"; request link → new password → "Reset a forgotten password"; the same thing twice). A merge is kept when:
  - the code ties the pieces strongly: a part or write API only a few features share, or nearly the same title (shared data, a shared screen or one recorded session is capability evidence, not one goal);
  - it has at most 4 pieces;
  - it does not mix a person's action with a system's;
  - the recorded sessions do not argue against it (both pieces used in sessions, never in the same one);
  - the `critique` model accepts it.
- **Result:** the merged feature says what it was made from and its evidence. Pieces and not-features are withdrawn from the review queue and listed on the module page.
- **Rechecked by sessions:** after `kbx record` and `kbx journeys run` import new sessions, features and capabilities are judged again. The model answers come from the cache (sessions are never in a prompt), so no new model call is made unless the code changed. Proposals follow the evidence; approved features are only flagged. Use `--no-recheck` to skip.
- **Options** (`discovery.options.features`): `refine: false` (no tidying), `critic: false`.

### 5.2b Group the code's areas into modules

The static scan cuts the code into **areas** by URL (`login`, `signup`, `sessions`, `password-reset-tokens`). That's too many, too small pieces to group documents by. `kbx discover -p modules` groups them into **modules**, the parts of the product that own their data and screens ("Authentication"). Run it after `-p features`.

- **The repo first:** modules the code declares are used as they are, with no model, when they hold most of the code:
  - NestJS or Angular `*.module.ts`;
  - Django apps;
  - folders under `modules/`, `features/` or `domains/`.
- **Otherwise the code groups the areas** by weighted ties:

  | Tie | Weight |
  |---|---|
  | a feature spans both areas, or one calls the other's API | 3 |
  | they share a screen, or one owns data the other uses | 2 |
  | their screens link to each other | 1 |
  | both names are about access (login, password, session…) | 1 |

  - Data most areas use (a `User` table) counts little.
  - Average linkage: groups join only when their areas are tied on average, so one link does not chain everything together.
  - Areas with only data (no screens or APIs) join the group they're most tied to.
- **The model only names each group.** A name its areas don't support falls back to the biggest area's name. The `critique` model may reject a group.
- **Technical areas** (error pages, health checks, test endpoints) go to one **Platform** module. They belong in the service's technical design, not in a business document.
- **Result:**
  - each area gets a `part_of` link to its module;
  - a module named like one of its areas ("Documents") is that area's page;
  - the module page shows its areas and the evidence;
  - the product page lists every module and the areas left on their own.
- **People's decisions stick:** an approved module keeps its areas and name, and new areas tied to it join it without a model call.
- **Rechecked after new sessions**, like features and capabilities.
- **Options** (`discovery.options.modules`):
  - `mode`: `auto` (default), `declared` or `grouped`;
  - `critic: false`.

### 5.2c Find the services (any repo shape)

`kbx discover -p services` finds the codebases in the repo, whatever the shape: one app, web plus API, a monorepo, or several languages. No model.

- **Units:** a folder with a manifest (package.json, pyproject/requirements, go.mod, pom/gradle, Cargo, csproj, Gemfile, composer, pubspec, Dockerfile). A workspace root is not a service. One package over `client/` and `server/` folders is split by folder.
- **Role** from the framework and the code: web, api, fullstack, worker, function, cli, mobile, library, database (a package holding only the data model).
- **Profile:** framework, language, scripts and ports, deployment (Dockerfile, Compose, Render, Vercel, Netlify, Fly, Procfile, serverless, App Engine, Railway), data stores, integrations, config key names from `.env.example` (never values).
- **Contents:** screens, components, endpoints and data each one holds, by module.
- **Connections:** workspace packages it uses (declared or imported), and other services whose APIs its screens call.
- **Product page:** a container diagram (Mermaid) and a table of services.
- Run it after `-p static` and `-p modules`, so contents are grouped by module.

### 5.2a Group features into capabilities

`kbx discover -p capabilities` groups features by business purpose ("Document signing", "Billing"). Capability BRDs hang off these groups. Run it after `-p features`, and ideally after recording a few real workflows.

- **Proposer:** the `generate` model groups the features, and may name a feature found twice.
- **Judges** (each grouping):
  - **code:** every feature must share data, an API, a screen or a module with another feature of the group (others are left out);
  - **runtime:** recorded journeys show which features people use together (the autopilot's walks do not count);
  - **critic:** the `critique` model accepts or rejects it with both numbers;
  - **title:** it must use words the features use.
- **Repair:** what was rejected goes back to the model once, with the reasons.
- **Result:**
  - capabilities are `proposed`, with `realizes` links from their features;
  - each capability page shows its code and journey support;
  - duplicates are noted on both features when their code overlaps;
  - the product page lists what was proposed, rejected and left out.
- **Too big for one page:** a proposed capability whose features take part in more than 9 recorded or tested workflows goes back to the model once, to be split into 2 to 4 capabilities. One still that big, or one a person approved, gets a "Could be split" section, and the book's next steps name it.
- **Business areas:** with 10 or more capabilities, the model groups them into areas ("Sales", "Finance"). Each area needs 2 or more capabilities, a title that is not a capability's, and there must be at least 2 areas. Areas are `proposed` pages (`business/areas/AREA-…`) for the review queue; their capabilities get a `part_of` link. The book's appendix A and the overview of the capability map show them.
- **Options:** `discovery.options.capabilities`: `critic: false` (no critic call), `repair: false`, `splitAbove` (default 9), `areasFrom` (default 10; 0 turns areas off).

### 5.3 Plain-language summaries (enrich)

`kbx discover --enrich` has the `summarize` model write:
- a short summary per page (not for a screen's actions or for tests, which documents show by name only);
- a use case per feature;
- the system overview;
- a "How it works" per screen.

All of it is written from facts kbx collected. An answer naming a button, message, path or status code the facts do not contain is refused. `--force-enrich` rewrites summaries kbx wrote before. A summary you edited is yours and is never rewritten.

On a laptop with no GPU, a local model takes about half a minute a summary and a minute or two a use case; each line of the output says how long its part took. A refused summary (a guess, cut off mid-sentence) is asked again once, with the reason.

### 5.4 Crawl the running app (runtime discovery)

`kbx discover -p runtime` opens the running app in a browser, follows links, and records:
- pages, navigation and forms;
- the API calls each page makes.

These become runtime evidence on the pages the code scan found, plus anything new.

- **Settings:** `discovery.options.runtime`:
  - `baseUrl`, `start` (a command that starts the app), `roles` or `auth` (a login per role);
  - `browser`, and `explore: true` (click each other button once, to learn which API each action calls).
- **Safety:** it only reads. It never submits forms or clicks logout-like buttons, and changing requests are blocked (recorded, not sent) unless `allowMutations` is set together with `testEnvironment: true`.
- **Browser:** Edge or Chrome on the machine is used; otherwise `npx playwright install chromium`.

### 5.5 Record workflows (kbx record)

Records what a person does in the running app and turns it into a UserFlow page.

```bash
kbx record "Create project" --role admin    # a browser opens with the kbx panel: Start, do the workflow, Stop
kbx record --list                           # sessions, and which are in the KB
kbx record --import                         # import sessions (all, or the ones named) without a browser
kbx record --open 2026-12-17-create-project # the raw trace in the Playwright trace viewer
```

- **The panel:** Start, Pause, Mark (name the next step), Stop. Keyboard: Ctrl+Alt+R to start and stop, Ctrl+Alt+M to mark. Ctrl+C in the terminal stops and keeps what was recorded.
- **Moving it:** drag it by its title line (collapsed, by the dot). It stays inside the window and in the same place on the next page and in new tabs. It is shown over the app's own dialogs and popups, and its clicks and keys never reach the app. It is never put inside the app's own elements, so the app's page looks as it does without kbx. While the app shows a modal dialog the browser keeps clicks inside that dialog: press Ctrl+Alt+R to start or stop then.
- **What is kept:**
  - which element you used (label, role, test id) and what you typed, selected or ticked;
  - what the screen did after it: dialogs opened or closed, field errors, fields the app filled in, table row counts, buttons enabled or disabled;
  - every API call with status and duration, attached to the step that caused it, with what it sent and returned;
  - the messages the app showed (toasts, alerts);
  - a screenshot after each step (password fields masked);
  - polling, listed apart as background calls.
- **Several browser tabs:** if the workflow opens a new tab or popup window, just carry on there, switch back and forth, or close it. The flow page says which tab each step was in ("open /invoice in a new tab (tab 2)", "close tab 2, back to tab 1"). The panel is in every tab and controls the same recording.
- **Other sites:** when the app sends you to another site (payment, single sign-on), only the site's name is recorded. If that site is part of your app, add it to `appOrigins`: `["https://billing.example.com"]`.
- **Where real data goes:**

  | | Real values | Masked values | API data | API field names and types | Screenshots |
  |---|---|---|---|---|---|
  | `.kbx/recordings/` (your machine) | yes | yes | yes | yes | yes |
  | The KB (committed) | no | yes (`j***@x.com`) | no | yes | no |
  | The model (`kbx journeys generate`) | no | only in clicked row text and messages | no | no | no |

  - Passwords and payment fields are never kept. If you use one while recording, kbx drops the trace and HAR, because they would hold it.
  - Text in clicked table rows and messages is masked where the API returned it or you typed it. Data kbx cannot recognize (for example, a name in a heading of a server-rendered page) can remain: read a flow page before you commit it.
  - `valuesInKb: "real"` puts real values and screenshots in the KB. Use it only with made-up test data.
- **The flow page** (`kb/functional/flows/FLOW-<title>.md`) has:
  - a timed step table linked to the pages, actions and endpoints from the code, with values and screen changes (and screenshots, if `screenshotsInKb` is on);
  - a "Data exchanged" table: the fields each call sent and returned;
  - a sequence diagram (user → page → API with times and messages);
  - a screen-flow diagram;
  - the background calls.
- **Raw files:** the real values and API data (`details.json`), trace, HAR and video stay in `.kbx/recordings/<session>/raw/` on your machine. They contain real screen content and request data; never commit them (`kbx check` warns if you do). Add `--no-raw` to keep none.
- **Options:**
  - `--url`, `--path` (first page), `--role`;
  - `--start <cmd>` (start the app first, stop it after);
  - `--no-import`;
  - `--yes` to record an app that is not on this machine.
- **Settings:** `discovery.options.record` (falls back to `runtime`):
  - `baseUrl`, `start`, `roles`, `apiOrigins` (an API on another port or host), `appOrigins` (other sites that are part of the app);
  - `values` (`false`: read no values or API bodies), `valuesInKb` (`masked`, `real` or `none`), `screenshotsInKb` (off by default);
  - `maskSelectors`, `correlateMs` (1500), `video`, `trace`, `har`.
- **Not recorded yet:** what happens inside iframes, WebSocket messages, GraphQL operation names. Generated journey tests use one tab.

**Example:** a recorded Documenso session, as written to the flow page:

| # | When | Step | API | Status | ms |
|---|---|---|---|---|---|
| 6 | 0:05 | click "Add Signer", shows "Saved." | POST /api/documents/:id/recipients | 200 | 34 |
| 11 | 0:09 | click "Save", shows "Saved!" | PATCH /api/users | 200 | 13 |

The full example, with screenshots and diagrams, is in [reports/recorder-documenso-2026-12-17.md](reports/recorder-documenso-2026-12-17.md).

### 5.6 Let kbx walk the app (autopilot)

`kbx record --auto [MOD-…]` walks every module the KB knows (or the ones named), page by page, and records one session per module. You only log in.

**It walks only what is missing.** A page is left out when a run in the same role already shows it and its code has not changed since. Your own recordings, earlier walks and journey tests all count. It walks:
- a page never recorded in this role;
- a page whose code changed since (its own files, its components and its actions);
- a page it could not reach last time, or where a call failed. "Redirected" and "needs an id" are not tried again until the code or `sampleIds` changes;
- actions nobody tried yet on a page that is otherwise covered.

| Command | What it does |
|---|---|
| `kbx record --auto --dry-run` | Lists the pages it would walk and why, and those already covered. No browser |
| `kbx record --auto` | Walks those pages |
| `kbx record --auto --full` | Walks everything again |

- **Use `--full`** after a change kbx cannot see in the page's code: data, settings, permissions, or server code.
- **One flow per module:** a new walk is merged into the module's flow page, each page as last walked. Your own recordings are never merged; recording the same title again replaces the flow, as before.
- **Keep `.kbx/recordings/`:** a merged flow is built from all of its walks. If one is missing on this machine, that module is walked again.
- Recordings made with an older kbx (record step before 2.1.0, see `kbx version`) have no code version, so the first walk covers everything once.


- **Login:**
  - with a configured role login, it logs in by itself;
  - otherwise it pauses on the login page with a banner and you log in, then press Continue.
  - a login on **another site** (Microsoft, Google, Okta, your company's) works the same way, also in a popup. See "Login on another site" below.
- **Saved login:** kept in `.kbx/auth/` (`<role>.json` and `<role>.session.json`) and reused while it works, by `kbx record "…"` too. These files are as good as a password: `.kbx` must stay out of git.
- **What it does on a page:** opens it, scrolls, opens tabs, menus and dialogs once.
- **Never:**
  - submits a form or sends a changing request (they are blocked, and shown as blocked). Let through all the same: logging in and keeping the login with the app's own backend (`/auth/…`, `/token`, `/session`, `/refresh`, `/authenticate`), and POSTs that only read (search, list, query, a GraphQL query, `GetOrders`). Each blocked call is printed once; if the app needs one to read its data or keep the login, allow it: `"allowPosts": ["/api/bootstrap", "/api/*/me/**"]`;
  - clicks anything that matches `avoid` (delete, logout, pay, …).
- **Pages with an id** (`/documents/:id`): the id comes from a link on a page walked before, or from the app's own list answers (`GET /api/documents`), or from `sampleIds` in the settings.
- **The report lists every page it could not reach and why:** redirected, needs an id, HTTP error, turned away to the login.
- **Settings:** `loginPaths`, `authDir`, `sampleIds`, `maxPagesPerModule`, `maxActionsPerPage`, `pageTimeoutMs`, `avoid`, `fullPage`, `settleMs`, `readySelector`, `busySelectors`.
- **Waiting for a page:** before it clicks, scrolls or takes a screenshot, kbx waits until the page has loaded and painted: the scripts, chunks, images and API calls it needs are done (a long poll is not waited for), no loading indicator shows (`aria-busy`, progress bars, spinners, skeletons), and nothing on it has changed for 400 ms. At most `settleMs` (default 10000). If your app's loader is not one of the usual ones, name it: `"busySelectors": [".app-loader"]`. If a page is ready only when something shows, name that: `"readySelector": "text=Dashboard"`. A page that polls all the time waits the whole `settleMs`: lower it.
- `--headless` for CI, with a configured login or a saved one.

**Login on another site.** Usually nothing needs setting. If it does, in `discovery.options.record`:

| Problem | Setting |
|---|---|
| kbx goes on before you are logged in, or keeps waiting after | `"loggedIn": "text=Sign out"`: something shown only when logged in (or a path such as `"/home/**"`) |
| You must log in on every run, or your company only accepts a known browser | `"browser": { "name": "msedge", "profile": true }`: a browser profile of kbx's own, one per role, that stays logged in |
| A login site of your own is blocked | `"loginOrigins": ["https://login.mycompany.com"]` |
| The app goes on to another site that belongs to it | `"appOrigins": ["https://admin.mycompany.com"]` |

- When Microsoft refuses the login, kbx prints its code (`AADSTS…`); the page in the browser says why. A device or access rule of your company cannot be solved by a kbx setting: ask your IT team.
- Generated journey tests load cookies and local storage only. An app that keeps its login in session storage needs a login step in the tests.

**Browser settings.** `browser` is a name (`"msedge"`, `"chrome"`, `"chromium"`) or an object; all fields are optional:

```json
"record": {
  "browser": {
    "name": "msedge",
    "profile": true,
    "viewport": { "width": 1440, "height": 900 },
    "locale": "en-GB",
    "timezone": "Europe/London",
    "proxy": { "server": "http://proxy:8080", "username": "${PROXY_USER}", "password": "${PROXY_PASSWORD}" },
    "ignoreCertificateErrors": true,
    "args": ["--start-maximized"],
    "slowMo": 200
  }
}
```

- `path`: a browser program, instead of `name`.
- `profile`: `true` keeps it in `.kbx/browser-profile/<role>`; or give a folder. Never your everyday browser profile: it is in use, and browsers refuse it. Only one kbx window can use a profile at a time.
- `viewport`: a fixed page size, e.g. `{ "width": 1440, "height": 900 }`. Without it a window you see opens maximized and its page is the window's size, as in your own browser (zoom works as usual); a headless run is 1280×800. `"window"` is the window's size in both.
- `${NAME}` in the proxy's user name and password is read from the environment.

### 5.7 Tests and recordings you already have (journeys)

`kbx discover -p journeys` reads what already exists, scrubs it, and turns it into flows and test cases:
- **e2e tests:** Playwright and Cypress specs;
- **recordings:** HAR files and Playwright traces;
- **recorded sessions:** from `kbx record`.

- **Tests:** each test becomes a TestCase that `verifies` its flow, actions and APIs; this fills the Tests column of the traceability matrix.
- **Recordings and traces** become flows. Typed values and bodies are never read.
- **Settings:** `discovery.options.journeys`:
  - `tests` and `recordings` (globs);
  - `sessions` (folders, default `.kbx/recordings`);
  - `traces` (folders of test results, default `.kbx/test-results`).

### 5.8 Generated journey tests (kbx journeys)

For the workflows that create or change data, kbx writes Playwright tests from what the KB knows.

```bash
kbx journeys generate FEAT-update-user-profile   # or flow or module ids; all features with screens when empty
kbx journeys run --role user                      # run them with tracing, then import the runs
```

- **What the model gets:**
  - the feature's pages and routes, actions with labels, form fields, test ids;
  - field checks and their messages;
  - the APIs called;
  - the acceptance criteria;
  - the recorded walk-throughs that reach the feature (the way into pages with an id, the real labels, the messages the app showed).
- **What kbx checks:** every label, route, API and message in the plan must be in the KB.
  - A test that uses anything else is refused, and the model is asked once more.
  - An invented message is left out of a test that still checks something else.
  - A field cannot be clicked as a link or button.
- **Output:** one file per feature in `e2e/kbx/<feature>.spec.ts`, plus `e2e/kbx/playwright.config.ts` (written once, then yours).
  - Generated tests carry a `// covers: AC-…` line per test.
  - They come back into the KB as TestCases that verify the feature and the criteria.
- **Your edits are kept.** Each file has a stamp: unchanged KB facts skip the model, and a file you edited is never overwritten (`--force` asks again only for unedited files). Review every generated test before relying on it.
- **Plans are kept** in `.kbx/journeys/plans/`, by prompt. When the facts are the same, a file that is missing (or written by an older kbx) is written again from the kept plan, with no model call (a plan that passed only on the second ask is kept for the first one too); `--force` asks the model again.
- **How elements are found:** a role only where the code gives one (a `<button>`, a `<Button>` component, a link); a click known only from a recording (a table row showing a document's title) as a link, a button or its text; a field by its label, or by the field right after an untied `<label>`. A field that saves when it loses focus is left (blurred) before the test waits for the save, and before a test expects its check message. Of same-named elements the newest is used (a dialog's "Send" over the screen's own).
- **Page by page:** each step must use an element of the page the test is on; a link, a click a recording shows, or a table row moves it on. A plan that clicks "Add Signer" while still on /documents is refused and asked again. Buttons inside a dialog are marked so, with the action that opens it.
- **Negative tests** come from the field checks the code holds (react-hook-form `register(…, { required, pattern, … })`, Angular validators, schemas) with the message the form shows for them: a check with no message in the code gets no test.
- **Running:**
  - needs `@playwright/test` in the app;
  - needs `"testEnvironment": true` in `discovery.options.record` (the tests create data).
  - It uses the role's saved login (or its `storageState`) and the browser kbx finds (Edge, Chrome).
  - Results and traces go to `.kbx/test-results/`, and the runs are imported as "Test run: …" flows, each with its outcome (passed, failed, timed out, with the error).
  - Playwright's own HTML report is written to `.kbx/playwright-report/index.html` (open it with `npx playwright show-report .kbx/playwright-report`). In `kbx studio`, **Runtime** lists test runs, recorded sessions and autopilot walks with their outcome, steps and calls, and links the report.
  - Options: `--headed`, `--grep <text>`, `--url`, `--no-import`.
- **Model:** the `generate` route. A 7B model on a CPU takes about 10 minutes per feature, and on Documenso its plans were refused by the checks; qwen2.5:14b (a `big` profile, `--llm big`) wrote plans that passed.

### 5.9 Verify (the discriminator)

`kbx verify` checks every page against independent evidence and writes a Verification section on it. It never marks anything verified by itself; it raises confidence or sends the page to the review queue.

- **What it checks:**
  - code evidence (the file and line still say this);
  - code and runtime agreeing;
  - the thread from a screen action to the API, the server's checks and the tables it touches;
  - recordings against the code: recorded actions and calls the scan did not find, 4xx/5xx answers, slow calls (`record.slowMs`, a warning when an NFR target is linked), an action calling a different API than the code says.
- **Options:**
  - `--probe [baseUrl]` sends GET requests to parameter-free endpoints;
  - `--critique` has the `critique` model check machine-written text and BRD/TDD sections against their facts; `--strict-critique` also sends pages the critic finds only partly supported to review (instead of an advisory note);
  - `--dry-run` reports without writing;
  - `--no-thread` skips the traceability thread check.
- `kbx check` validates the KB against the format specification. `kbx check --docs` lists BRD/TDD sections that are still TBD.

### 5.10 The review queue

Everything that waits for a person is in one place:
- proposed pages (from intake, interview, features, colleagues);
- verified pages whose code changed;
- pages flagged by verify;
- stale pages.

```bash
kbx review                          # the queues, with the actions that apply
kbx review approve 'FEAT-*'         # ids or globs; also reject, verify, flag, deprecate
kbx review --drafts -t Page         # include discovery drafts; one type only
```

The same queue is in the studio. Rejected proposals become `deprecated` and are not proposed again.

### 5.11 Documents from your documents (intake)

`kbx intake <files…>` copies documents into `kb/_assets/sources/`, then the `generate` model proposes business nodes from them.
- **Accepted files:** BRDs, PRDs, notes (`.md`, `.txt`, `.docx`, `.pdf` with text), meeting transcripts (`.vtt`, `.srt`), recordings.
- **Quotes:** every proposed item must quote its source word for word; items whose quote is not in the text are rejected and listed with the model's open questions on the Source page.
- **Recordings** are transcribed by a local command (`discovery.options.intake.transcribe`); only the transcript is kept.
- **Long documents** are sent in parts (`chunkChars`).

### 5.12 The guided interview

`kbx interview` asks what the KB is still missing and turns answers into proposed nodes, without a model: product, people, capabilities, features, acceptance criteria, rules, NFRs and more.

- **Answering:** one item per line; `Title: description` adds a description; `skip` comes back later; `quit` stops.
- **Options:** `--list` shows open questions; `--section <name>` asks only one section.
- **Answers** are kept in `kb/_assets/interview/answers.md`. Edit them there and rerun to update the KB.

### 5.13 Designs from Figma

Set `discovery.options.figma.files` to a Figma file URL and `FIGMA_TOKEN`, then `kbx discover -p figma`.

- **What becomes what:**
  - screens become Pages, components become Components;
  - instances become `renders` links, prototype links become `navigates_to`;
  - the screen text is kept on its page.
- `images: true` stores a PNG per screen.
- When a page with the same name exists (from code or a person), the design is attached to it instead of creating a duplicate. The API is only read.

### 5.14 Documents: BRD, TDD, specs, SDLC tree, OpenAPI

**The book** (`kb/_docs/book.md`) is the document to read first. It tells the whole application in one narrative of a few pages, read from start to end, and keeps the data in its appendix:

| Part | What it holds | Written by |
|---|---|---|
| 1. What the application is for | who it serves and the problem it solves | the model, from your documents and interview answers |
| 2. What people can do with it | the capabilities, one after another, with their screens and main rules | the model, from the KB and the claims `kbx understand` checked |
| 3. How it is built | the parts, the data, the outside services | the model, from the KB and the repository's config files |
| 4. How well it works | what shows each capability working (tests, recordings, walks, checked claims); the speed, technical debt and security reports' open findings by level | kbx, from the KB and `kb/_reports` (security: counts only) |
| 5. What is not known yet, and what to do next | gaps per capability; next steps (critical and high findings, capabilities to approve or record, questions to answer) | kbx |
| Appendix A to D | capabilities with their workflows, screens, APIs and rules; requirements; design; open questions | kbx |
| Appendix E | the glossary: the words of the product and what they mean in it | the model, from the KB; your own words as you wrote them |

**The glossary.** `kbx book` first finds the words of your domain, without a model: the data the application keeps (its tables, by name; not machinery such as sessions, tokens or migrations) and the roles people have, at most 60, the most used first. The writer defines each in one or two plain sentences from what the KB shows about it: its fields, the screens and features that use it, and what their summaries say. Each is a Term page (`kb/business/glossary/`); correct one there. A word the KB does not explain gets no entry. Words you define yourself (`kbx ask` with a document that has a glossary, the interview's terms question, or a Term page in the studio) are kept as you wrote them and never asked again. Settings in `discovery.options.glossary`: `max` (default 60) and `skip` (words never in it). `kbx book --no-glossary` skips it.

**Written for its readers.** Business pages (capabilities, features, workflows, screens, roles, rules, the BRD, the book and capability pages) are written for people who never saw the code: what a person can do and what happens, with no class, file, table or column names, API paths or HTTP methods; an answer that has them is asked for once more. Pages about the code (components, APIs, data, modules, services) and the TDD, HLD and LLD are written for developers, with exact names so they can find them. Every writer gets the glossary words its facts use, with their definitions, so a word means the same on every page. In your own template, `for: business` or `for: technical` in a fill sets its readers.

**Sources for every statement.** Each fact a section written from the KB is given carries a label (`[K3]` for a KB page, `[C1]` for a config file), and the writer ends every sentence, or every list item, with the labels it used. A label that is not one of the facts refuses the answer; a sentence that cites nothing is refused the first time and dropped from the second answer. On the page the labels become links before the full stop, to the KB pages, and for developers to the config files; in `kb/_docs` and on Confluence they open the same pages. Sections from your documents (`from: sources`) keep their word-for-word quotes instead.

**House style.** `style:` in `kb.yaml` is followed by every writer: `spelling` (british or american), `tone` (formal, plain, or your own words), `prefer` (`{ customer: client }`), `avoid` (a list of words) and `notes`. An answer with a word it rules out is asked for once more; names of KB pages are left as they are.

**Limits.** `discovery.options.docs` in `kbx.config.json` sets what a section's writer gets: `maxFacts` (characters, default 10000, Kiro 30000), `perKind` (pages of one kind, default 60, Kiro 150) and `answerTokens` (default 1200, Kiro 2000). `discovery.options.understand.maxLines` (or `kbx understand --max-lines`) sets the lines of code per workflow (default 700, Kiro 1500).

Each capability has its own page, `kb/_docs/capabilities/<id>/index.md`, always with the same seven parts: **overview**, **workflows** (the claims checked in the code, the workflows people or tests took, screen flow and sequence diagrams), **requirements**, **design** (APIs, data model, states), **proof**, **health** (its open speed and technical debt findings; security stays in its own report) and **gaps**. Its BRD sits next to it.

**The business book and the developer book.** Next to the book, `kbx book` writes two sets of documents from the same rows, one per reader, so the two never disagree and a document for the business never leaks routes, files or security detail when exported:

- `kb/_docs/business/`: **Start here** (reading paths per role, how complete the book is, the evidence legend), **The product on a page** (what it is for, its capabilities, roles, its parts, three things to know), **Capabilities and features** (and the features no capability claims yet), **People and access** (roles, what each role can do, and for each action who the screen shows it to against who the system allows), **Business objects and words** (each object, whether it holds personal data, its statuses and how it moves, words that do not match the code), **Screen guide** (the menu once, then every screen, its parts and whose each is, their actions), **Asked for and built** (the business view of the findings), **Changes and new work** (where new work goes, and what a change touches), **Health and risk** (counts only; no evidence means unknown), **What needs a decision** (the queue), and a **Feature brief** per feature (`business/features/<id>.md`: its process, its steps, rules, where people do it, its open findings). No route, file, handler, API path, HTTP code, table or command appears in them.
- `kb/_docs/developer/`: **Start here** (reading paths for developer and tester, the questions in your layer), **Run it** (each unit's folder, runtime, port, manifest and configuration names, never values; code with no manifest blocks running), **System map** (units, what calls what, how many APIs check access), **Roles and access checks** (each check with its file and line, the screen's condition against the server's, writes with no check found), **Words to code** (tables, fields, status values and the code that writes each move), **Screen atlas** (routes, components, actions with their code), **Findings** (every row with its evidence), **Change impact** (`kbx impact`, the pull-request block), **Test map** (coverage per feature, a scenario per API from its checks, each action shown on a condition), **Reference** (APIs and data) and **Quality** (security, debt, speed). The feature, module and service TDDs are the per-ticket and month-one documents.

The studio lists them under **Business book** and **Developer book** in the Read section. Every KB gets the book, these pages and the two books; `book: false` in `kb.yaml` turns them off. Run `kbx sla`, `kbx debt`, `kbx security` and `kbx understand` before `kbx book` so the book has their results.

- `kbx docs` renders the composed documents into `kb/_docs`. `kbx discover` and `verify` also do it unless `--no-docs`.
  - **Composed documents:** BRD, functional spec, HLD, LLD, WBS, traceability matrix (also `traceability.csv`), test strategy, UI spec.
  - **Options:** `--only <name>` renders one template; `--list` lists the templates.
- **From your templates:**
  - `brd-capability` writes one BRD per capability (`kb/_docs/capabilities/<id>/brd.md`), `tdd` the technical design, `cr` one document per change request.
  - A template's `fill` blocks declare the sections it needs; `kbx discover -p docs` writes them.
  - Business sections come only from your documents and interview answers (quoted); the rest from the KB and the repository's config files.
  - What no source states is TBD with an open question.
  - Edit templates in `kb/_templates/` (or in the studio: Edit template).
- **The document set, grouped by module** (built in; a `kb.yaml` that lists its documents adds `brd-product`, `tdd-application`, `tdd-service`, `brd-module`, `tdd-module`, `brd-feature`, `tdd-feature`):

  ```
  kb/_docs/
    application/brd.md, tdd.md          short product BRD (with the map of every document), application TDD
    services/<id>/tdd.md                one per codebase (kbx discover -p services)
    capabilities/<id>/brd.md            one per capability
    modules/<id>/brd.md, tdd.md         one per module (kbx discover -p modules); its areas are sections
    modules/<id>/features/<id>/brd.md, tdd.md
  ```

  - A feature's TDD is full (APIs with requests, responses and checks, data with fields, rules) for workflow, change and system features, short (parts, APIs, data) for access and read ones.
  - Pages no longer found in the code (stale) get no document. A feature that moves module moves its documents.
  - `kbx discover -p docs` writes the model sections: the product summary, each module's purpose and design overview.
  - Run `kbx discover -p services` before, so screens are linked to the APIs they call through shared helpers, and entities get their states.
  - **Diagrams** (Mermaid, drawn from the KB, no model): capability map in the product BRD; use cases and screen flow in the BRDs; a sequence (user → screens → APIs → data and outside services) and the states a feature moves in its TDD; data model and states in module TDDs; deployment in the application TDD. A move between states marked "assumed" has no check in the code: it is taken from the order the states are declared in. Record journeys (`kbx record`) to get the moves between screens.
  - **Big diagrams are cut.** A diagram with more than 15 boxes becomes an overview and one diagram per part: the capability map one per capability (areas in the overview), use cases one per capability, the screen flow by module and then by what links the screens (the overview counts the moves between parts), the sequence up to 4 screens and 8 APIs a diagram, the data model by module (each part lists its links to the others).
- **Workflows on capability pages** list each workflow's business steps: "1. Sign in · 2. Upload document · 3. Add recipient" (see the workflow report in 5.15).
- **Word and PDF:** `kbx export book` writes the book with its capability pages as chapters; `kbx export doc brd.md tdd.md` any documents from `kb/_docs`, in the order given; `kbx export report FLOW-…` a workflow report (`--developer` adds every event and API call; `--real` the real values, only on the machine that recorded it). `--format pdf`, `docx` or `both` (default), `--out` a file or folder; default `.kbx/exports`, outside the KB. Diagrams are drawn in a headless browser (the one set in `record.browser`) and are pictures in Word; links between chapters stay links, links to other KB pages become their text. Run `kbx book` first. Nothing is sent anywhere.
- **SDLC tree:** `kbx docs --layout sdlc` (or `layouts: [sdlc]` in `kb.yaml`) writes `kb/_sdlc/`, folders 00 to 15, filled from the KB. Folders only people can write get a template and a sample, and are never overwritten.
- **OpenAPI:** `kbx export openapi` writes `kb/_docs/openapi.json` from the KB. `--compare <file>` checks an existing spec against the code.

### 5.15 The studio

`kbx studio` (port 4321) opens the local editor. Its menu has four parts:

| Part | Holds |
|---|---|
| **Read** | Home, **the book**, the **capability pages** (seven parts each), the other documents, the documentation trees |
| **Reports** | **Speed**, **Technical debt** and **Security**, each with its own levels; a red count shows critical and high findings still open |
| **Explore** | the **graph** (colour by kind of page, or by what shows each feature and capability working: tested, recorded, walked only, test failing, no runs; a capability takes its least shown feature's colour), the Business, Technical and Runtime lenses, every page by kind |
| **Work** | the review queue, the board, change requests, the interview, whiteboards |

A report page lists its findings by level, with why, the suggested fix, where, and the workflows. Set a finding's **status** (open, accepted, fixed, ignored), give it **a level of your own** or back to the measured one, and add a **note**: they are kept in `kb/_reports/decisions.json` by finding id, as `kbx <report> set` keeps them, and the next run of the report uses them. Select several findings to set their status at once. **Security** shows where the signs of risk are only in a studio running on the machine that ran `kbx security`; a studio shared with `--host` shows its counts (or the report someone shared with `kbx security --share`).

Also in the studio:
- WYSIWYG pages, composed documents with live Mermaid, templates editable in place;
- diagrams with zoom (buttons, or Ctrl+wheel), drag to move, **Fit** and **Full screen** (Esc closes);
- the SDLC tree;
- three lenses on the same KB: **Business** (capabilities, their features, and how well each feature is shown by runs: tested, test failing, recorded, walked, no runs), **Technical** (services and what they depend on; modules, their areas, and the features, screens, components, APIs and data in each), **Runtime** (test runs, recorded sessions and autopilot walks, with the Playwright report);
- a **workflow report** for each run (**Report** in Runtime): the **Business** view tells the workflow in business steps, with the information entered and screenshots. Steps you named while recording are kept; without them kbx finds the steps, with no model: a step ends when data is sent, a form is submitted or a dialog with work in it closes, and is named after its button ("Upload document"), else what the data sent does ("Send document"), else the fields entered. Each says what happened in a line, and in red what did not work. `kbx export report` writes it as Word or PDF; the **Developer** view lists every event with its element, screen changes and API calls. On the machine that recorded it you can switch between real and masked values. A studio shared with `--host` shows masked values only, and no recording screenshots;
- Excalidraw whiteboards, the graph, a Kanban board;
- the review queue, change requests (diff, approve, planned work), the interview.

For a team server: `--host 0.0.0.0` (needs an access token; `--token`, or one is generated) and `--user <name>`.

### 5.16 Find things

```bash
kbx ls -t Endpoint            # nodes, by type
kbx show FEAT-upload          # a node and its links
kbx search "reset password"   # titles and content
kbx impact ENT-user           # what changing it touches: screens, parts, actions, workflow steps, features, rules, findings, tests
kbx impact "DELETE /api/orders/:id" --developer   # also a file, a function, a route or a table; --pr prints the block for a pull request
kbx findings                  # what the code says against what it does, and what needs a decision (--developer: all, with evidence)
kbx findings set FND-cancel-order-removes-order --status accepted --note "why"   # asked again when the code under it changes
kbx impact --diff master --pr # every file this branch changes, as one block for the pull-request description
kbx signoff --list            # what can be signed: screens, parts of screens, features, capabilities, rules, objects
kbx signoff PAGE-orders --layer business --note "checked with sales"   # or --layer code (a developer); --remove takes it back
kbx signoff                   # every sign-off, and what to check again (--developer: both layers)
```

The studio's **Decisions** page shows the same queue, with buttons to decide or answer, the sign-offs, and the impact of a change.

**Sign-off per layer.** A thing is signed at one of two layers. The **business layer** (a business analyst or product owner) is what it says to the business: the words of its actions, who may use them, what they do to the data, what they need, the statuses, whose each part is. The **code layer** (a developer) is how it is built: the handlers, the checks as written, the data calls, the files. Each sign-off keeps its own layer's facts (`kb/_signoffs/signoffs.json`) and is asked again only when they change: a handler moved to another file asks the developer, not the business; a reworded button asks the business, not the developer; a handler that only moves down its file asks nobody. `kbx verify` lists the sign-offs to check again with what changed, and `kbx impact` (with `--pr` or `--diff`) names the ones a change reaches, with their layer.

### 5.17 Change requests (spec first)

Every change starts as an edit to the KB on a branch.

| Step | Command | What happens |
|---|---|---|
| Open | `kbx cr new "Order notes"` | Branch `cr/order-notes` and a CR page; edit the KB there (studio or editor) |
| See | `kbx cr diff`, `kbx cr list` | The spec changes; CRs with status and progress |
| Submit | `kbx cr submit` | Changed nodes become proposed; a pull request lists every change and what is linked to it |
| Approve | `kbx cr approve` (or `--by <name>` with plain git) | Approvals read from the pull request; the planner writes epics, stories and tasks |
| Re-plan | `kbx cr plan` | After more KB edits; your edits to work items are kept |
| Accept | `kbx discover && kbx verify && kbx cr accept` | Implementation verified; the CR's nodes become verified |

`kbx plan --base <rev>` plans any KB diff without a CR (for example a to-be branch); `--dry-run` prints only.

### 5.18 Build the work

- `kbx work start STORY-…` creates branch `work/<story>`, state `in-progress`, and a **context pack**: the story, its criteria, the changed spec, neighbouring nodes and the code they point at.
- `kbx work pack STORY-…` prints the pack again.
- `kbx work narrate [ids…]` adds "As a …, I want …, so that …" to stories.
- `kbx work submit STORY-…` sets `in-review` and opens the pull request.
- `kbx sync` marks merged work done and rolls it up to story, epic and CR.
- `kbx agent run STORY-…` does the build under supervision:
  - **builders:** the built-in local loop, Claude Code, Aider, or any CLI agent (`kbx agent builders`);
  - **checks:** your `agent.checks` (tests), then rediscovery and `kbx verify` on the spec nodes;
  - **cloud:** a builder that sends code off the machine needs `--allow-cloud` while `llm.localOnly` is true.

Git hosts: GitHub, GitLab, Azure DevOps, Bitbucket or plain git. The host comes from the `origin` remote, and its token from an environment variable.

### 5.19 Trackers and Confluence

- `kbx export sync [tracker] [ids…]` mirrors epics, stories, tasks and bugs in Jira, Azure Boards, Linear or GitHub Issues.
  - `--dry-run` reads and writes nothing.
  - `kbx export status` works offline.
- `kbx export confluence` publishes pages and documents to a space, one way, only what changed.
  - The root page starts with **Start here**: what business readers and developers read first.
  - Documents, from `kb/_docs` and its folders, go in three branches in reading order: **Business documents** (book, BRD, each capability's page with its BRD under it, module BRDs, specs), **Technical documents** (TDD, HLD, service and module TDDs, LLD) and **Testing and planning**.
  - KB pages: by default only the kinds readers open (capabilities, features, workflows, rules, roles, glossary, screens, APIs, data, services…), not components, tests, config, sources, stakeholders or security controls. `"types": ["all"]` publishes every kind. Pages a publish no longer sends are reported, not deleted.
  - Diagrams are pictures attached to their pages, with the Mermaid code folded under each one (`"diagrams": "picture+code"`, the default). `"picture"`, `"code"`, or `"macro"` with `"mermaidMacro"` (the macro of the Mermaid app installed in your Confluence) change it. Pictures are drawn once in the headless browser and kept in `.kbx/confluence-diagrams`.
  - A page edited in Confluence is reported as a conflict, never overwritten without `--force`.
  - `--dry-run` needs no token.
- Credentials come only from environment variables (see the README).

### 5.20 Speed report (kbx sla)

```bash
kbx sla
```

It reads the recordings in `.kbx/recordings` and writes `kb/_reports/sla.md` (and `sla.json` beside it). Each problem is one finding, ranked on the report's own scale:

| Level | When |
|---|---|
| Critical | a call failed (5xx, no answer) or timed out in a workflow recorded by a person |
| High | over twice the target, or a failure during a walk |
| Medium | over the target |
| Low | close to the target (from 80% of it) |

Targets: an API call within 1 s, a screen ready within 2 s after a step. An NFR linked to an endpoint ("p95 < 3 s") is that endpoint's target. To change the defaults, add to `kbx.config.json`: `"sla": { "apiMs": 800, "screenMs": 1500 }` (also `closeRatio`, `shift`, `longTaskMs`).

What it measures, per step of a recording: how long until the screen was ready (the step's calls answered and the screen stopped changing), each API call's time, a full page load (first byte, first paint, largest paint), the files downloaded, long tasks (the page's script blocking the browser), and how much the screen moved by itself (layout shift). For a slow step it lists the likely causes it measured: calls made one after another, a slow server answer, the same call asked several times (for example `GET /api/users/me` four times on each settings screen), large or slow downloads, a busy script, drawing that went on after the data arrived. Each finding has a suggested fix and the recording steps that show it.

**It is a local measurement:** the app ran on this machine or a test system, with the recorder running. It shows where the time goes; production can be faster or slower. Only the newest recording of each workflow counts, and for each screen the newest walk that shows it. Recordings made before this version have API times only: walk again (`kbx watch --auto --full`) for screen times.

To keep a decision about a finding (it is kept in `kb/_reports/decisions.json` for the next runs):

```bash
kbx sla set SLA-3f2a9c1b --status accepted --note "known, fixed in the next release"
kbx sla set SLA-3f2a9c1b --level low          # your own level; --level measured goes back
kbx sla set SLA-3f2a9c1b --status fixed       # or ignored, open
```

The report holds route templates, button labels (masked like the flow pages), call names and times: no values, no API data, no screenshots.

### 5.21 Technical debt report (kbx debt)

```bash
kbx debt
kbx debt --online   # also outdated and deprecated packages, from the npm registry
```

It reads the code and the package files, with no model and without the network, and writes `kb/_reports/debt.md` (and `debt.json` beside it). Each problem is one finding, ranked on the report's own scale:

| Level | When |
|---|---|
| Critical | a framework the app is built on gets no more fixes (AngularJS 1.x, Vue 2) |
| High | a deprecated package (request, node-sass, tslint, protractor); a very large file or circular imports in code that changes often |
| Medium | large files (over 1000 lines), circular imports, copied blocks of 40 lines or more, workflows that change data and have no test, one package at different major versions |
| Low | packages no file imports, TODO and FIXME notes, endpoints nothing calls, reading workflows without a test |

It checks: packages in `package.json` that no file imports (in a workspace, an import from any of its packages counts), one package at several versions across the packages, packages and frameworks that are no longer supported, files over 1000 lines, files that import each other in a circle (`import type` does not count), blocks of 12 or more lines copied between files, TODO, FIXME, HACK and XXX notes per folder, features without a test (from the KB), and endpoints no screen, recording or test calls (webhooks, callbacks and health checks are left out).

**Ranked by what fixing costs.** Each finding has an effort (small, medium, large) and, in a git repository, how often its files changed in the last 12 months. Code that changed 12 times or more moves one level up; code nobody changed in a year moves one level down. Within a level, what changes most comes first.

**Outdated packages, only when you ask:** `kbx debt --online` asks the npm registry for each package's latest version and whether it is deprecated. Only public package names are sent: scoped packages (`@company/name`) only when `package-lock.json` says they come from the public registry. A later run without `--online` keeps what the registry said, with its date.

Decisions work as in the speed report: `kbx debt set DEBT-1a2b3c4d --status accepted --note "…"`, `--level low`, `--status fixed`. Python, Java and other languages are read for large files, copies and notes; their packages are not checked yet.

### 5.22 Security report (kbx security)

```bash
kbx security
kbx security --online                 # also known vulnerabilities from OSV.dev
kbx security --import results.sarif   # add your scanner's results
```

It reads the code, the package files and the lockfile on this machine, with no model and without the network. **The full report stays on this machine**, in `.kbx/reports/security.md` (not committed): it says where problems are. The KB gets only the counts, in `kb/_reports/security-summary.json`. Secrets are reported as their kind, file and line, never their value. It is not an antivirus and not a penetration test: it points at what a person should look at.

| Level | When |
|---|---|
| Critical | a secret or private key (AWS, GitHub, Stripe live, Google, Slack, npm, private key blocks…) in a file git tracks; an install script that downloads or runs something from outside |
| High | a package name one letter off a popular one (`lodahs`); a download over plain http; code that runs a decoded string (`eval(atob(…))`); an endpoint that changes data with no access check in its handler; a `.env` file in git; a known vulnerability |
| Medium | packages that run a script when installed; packages from git or a tarball; a secret in a file git does not track; long encoded strings in code |
| Low | packages from a registry other than npm's; endpoints that read data with no access check; password-like values in tests and example files |

Access checks: an endpoint is judged only when the scan found checks in other endpoints' handlers. A check in a middleware or router is not seen: accept such a finding with a note.

**Known vulnerabilities, only when you ask:** `kbx security --online` asks OSV.dev about the exact versions in the lockfile. Only public package names and versions are sent; packages from your company's registry are not. Later runs keep the answers, with their date.

**Your company's scanner:** `kbx security --import results.sarif` adds the results of Snyk, Semgrep, CodeQL, Trivy or any tool that writes SARIF, and `npm audit --json > audit.json` files. They are kept on this machine and replaced when the same tool is imported again.

`kbx security --share` also writes the full report to `kb/_reports/security.md`, to commit it. Do it only if everyone who can read the repository may know where the problems are. Decisions work as in the other reports (`kbx security set SEC-… --status accepted --note "…"`) and are kept by id only.

### 5.23 How it works in the code (kbx understand)

```bash
kbx review approve 'CAP-*'     # only approved capabilities are read
kbx understand                 # every approved capability
kbx understand CAP-billing     # one capability (or a workflow id)
```

For each workflow of an approved capability (the journeys you recorded or tested that touch its features; the features' code when there is none yet), kbx picks the code the workflow touches: its screens, the actions on them, the components, the APIs they call and the data those read or write. A file that only passes code on (a re-export like `export { handler as default } from '@acme/lib/…'`) is followed to the code it imports, also into the repository's own packages; database migrations are left out. It sends numbered excerpts (700 lines at most, `--max-lines`) to the code model, and the model answers with claims: a step, a rule or check, data stored or read, who may do it, what fails, an outside service. Each claim names a file and lines and copies the code it rests on.

**Every claim is checked.** kbx keeps a claim only when the code it copies is on the lines it names, in a file that was shown. Layout and quote marks do not count, and `...` may stand for code left out when every other part is there in order. A miscounted line is moved to where the code is; guesses ("probably", "typically") are dropped. The critic (route `critique`) then drops claims their lines do not support, unless its reason names numbers or code those lines do not hold; `--no-critic` skips it. Dropped claims are counted on the page.

**What the model sees.** Excerpts of the application's code, with secret-shaped values replaced by `[masked]` (the patterns of the security report). The model may ask once for up to three more files; kbx sends them only from inside the repository, and never `.env` files, keys and certificates, tests, dependency or build folders, or the KB. The model gets no tools and cannot open files itself.

Answers are cached in `.kbx/understand`. Cached claims are checked against the code again on every run, so a claim whose code changed is dropped, and a workflow whose code changed is asked again. The results are in `kb/_understand/understanding.json` and `understanding.md`, and in a "How it works in the code" section on each workflow and capability page; `--proposed` includes capabilities not approved yet.

### 5.24 Versions and logs

- `kbx version` prints the tool version, its commit, and each step's version.
- Every run is logged in `.kbx/runs.jsonl`; `--debug` writes a step-by-step log to `.kbx/logs/`.
- Include both when you report a problem.

## 6. Settings reference

A `kbx.config.json` for an existing app with a test environment, a login and a local model (only `repo`, `kbDir`, `workDir` and `discovery.plugins` are needed; everything else is optional):

```json
{
  "repo": ".",
  "kbDir": "kb",
  "workDir": ".kbx",
  "discovery": {
    "plugins": ["static", "features", "journeys"],
    "options": {
      "static": { "exclude": ["**/*.md", "docs/**"] },
      "record": {
        "baseUrl": "http://localhost:3000",
        "testEnvironment": true,
        "roles": [
          {
            "name": "user",
            "login": {
              "path": "/login",
              "fill": { "input[name=email]": "${APP_EMAIL}", "input[name=password]": "${APP_PASSWORD}" },
              "submit": "button[type=submit]",
              "waitFor": "/dashboard"
            }
          }
        ],
        "sampleIds": { "/projects/:id": ["demo-1"] },
        "slowMs": 1000
      }
    }
  },
  "llm": {
    "providers": {
      "local": { "kind": "openai-compatible", "baseUrl": "http://localhost:11434/v1", "model": "qwen2.5:7b" },
      "critic": { "kind": "openai-compatible", "baseUrl": "http://localhost:11434/v1", "model": "qwen2.5:14b" }
    },
    "routes": { "summarize": "local", "generate": "local", "critique": "critic", "code": "local" },
    "localOnly": true
  }
}
```

- `${NAME}` in a login is read from the environment: keep passwords out of the file.
- `discovery.options.runtime` takes the same `baseUrl`, `start` and `roles`; `record` falls back to it.
- `testEnvironment: true` says the app is a disposable test environment: journey tests need it, and so does `allowMutations` (crawler or autopilot allowed to send changing requests). Never set it for a shared or production system.

## 7. Data and safety

- **The KB holds descriptions, never data.** No real values, request bodies, cookies or tokens:
  - recordings put masked values and API field names in the KB; the real ones stay in `.kbx/`;
  - URLs have ids replaced by `:param`;
  - messages have emails and long numbers scrubbed.
- **Raw recordings stay local.** Traces, HAR files and videos stay in `.kbx/` and contain real data; never commit them. Use a test account.
- **Local by default.** With `llm.localOnly: true`, nothing goes to a cloud model; a step that would is refused or must be approved. Kiro and other cloud profiles say when data leaves the machine.
- **Read-only by default.** The crawler and the autopilot never send changing requests. Journey tests change data, so they need `testEnvironment: true`. An app that is not on this machine needs `--yes` to be recorded.
- **Nothing is deleted automatically.** What discovery no longer finds becomes `stale`; a rejected proposal becomes `deprecated`.
