# Getting started

This guide walks through the whole kbx loop on the bundled sample app, on your own machine:

1. **Describe** an existing app: scan its code, crawl it while it runs, and check the result.
2. **Fill the gaps** a scan cannot see (who uses the app, what it is for) with a guided interview.
3. **Change** the app spec-first: change the knowledge base (KB), get it approved, then build stories that were planned from it.
4. **Close the loop**: the code is scanned again, checked against the spec, and the change is accepted.

Steps 1 to 4 need no model and no accounts. Everything runs locally, and nothing leaves your machine. The steps that use a local model (summaries, documents → requirements, feature proposals, the coding agent) are covered [at the end](#with-a-local-model).

Takes about 20 minutes. For your own project afterwards, [How to use kbx](how-to-use.md) has the flow for an existing and a new application, and every feature with its commands and settings.

## What you need

- **Node.js 22** and **pnpm**
- **git**
- **Edge or Chrome**, for the runtime crawl (kbx drives the browser you have; `kbx doctor` checks it can start one). No browser? `npx playwright install chromium`, or skip the crawl: everything else works, and step 5 flags fewer pages.

## 1. Install kbx

```bash
git clone <kbx repository> kbx
cd kbx
pnpm install && pnpm build
```

Then install the `kbx` command from the packages you just built:

```bash
pnpm pack:all                 # checks and packs every package into ./packs
npm i -g ./packs/*.tgz        # PowerShell: npm i -g (Get-ChildItem packs\*.tgz).FullName
kbx --version
```

Or, to run straight from the checkout without installing (handy while changing kbx itself):

```bash
alias kbx="node $(pwd)/packages/cli/dist/bin.js"                              # bash / zsh
$kbxBin = "$PWD\packages\cli\dist\bin.js"; function kbx { node $kbxBin @args }  # PowerShell
```

## 2. Get a copy of the sample app

The sample is a small shop: a React front end, an Express + Mongoose API, a FastAPI billing service and a Spring inventory service. `runtime-demo.mjs` is a dependency-free stand-in for the running app, so kbx has something to crawl.

Work on a copy in its own git repository: kbx versions the KB with git, and the change-request flow creates branches.

```bash
cp -r examples/sample-app ~/shop       # PowerShell: Copy-Item -Recurse examples\sample-app ~\shop
cd ~/shop
rm -rf kb .kbx                         # left over if you ran `pnpm demo`; PowerShell: Remove-Item -Recurse -Force kb, .kbx -ErrorAction Ignore
git init -b main
git add -A && git commit -m "sample app"
```

The sample already has a `kbx.config.json`. For your own app you run `kbx init` instead (see [Your own app](#your-own-app)).

## 3. Check the setup

```bash
kbx doctor
```

```
✓ config: ~/shop/kbx.config.json
  kb:   ~/shop/kb (no kb.yaml yet: the first kbx discover, intake or interview creates it)
  discovery plugins: static, runtime
  runtime crawler: ready (msedge)
  localOnly: true (code never leaves this machine)
  summarize  local (local) unreachable
  …
  → "local" (http://localhost:11434/v1, model qwen2.5-coder:7b) is not running: scanning, checks,
    the interview and the studio work without it; summaries, intake, feature proposals, story
    narratives and the agent wait for it.
  git: ~/shop (branch main)
  nodes: 0

Next:
  kbx discover           describe an existing app from its code
  kbx intake <files…>    or start from BRDs, PRDs, notes or meeting transcripts
  kbx interview          or answer guided questions about a new product
```

"unreachable" is expected without a local model. `kbx doctor` is worth rerunning whenever you are unsure what to do next: its **Next** list follows the state of your KB.

## 4. Describe the app

```bash
kbx discover
```

```
    starting app: node runtime-demo.mjs
    browser: msedge
✓ discovery.static brownfield files=15/15 endpoints=12 uiRoutes=3 components=6 apiCalls=6 entities=4
    created 32 · updated 0 · unchanged 0 · stale 0
✓ discovery.runtime brownfield pages=5 newPages=2 apiCalls=7 newEndpoints=1 blocked=2 forms=1 errors=0
    created 4 · updated 9 · unchanged 0 · stale 0
    ⚠ blocked 2 mutating request(s) during crawl (set allowMutations to permit): PATCH /api/users/u1 …
✓ documents: 8 written, 0 unchanged (kb/_docs)
```

Two plugins ran:

- **static** read the code: endpoints, pages and routes, components, API calls, data entities, across all four stacks.
- **runtime** started `runtime-demo.mjs`, opened it in a headless browser and followed every link. It found two pages the code scan cannot see, because they only exist in the running app. It blocked the two requests that would have changed data: the crawl is read-only.

Have a look at what was written:

- `kb/index.md`: the entry point, with links to everything.
- `kb/api/`, `kb/ux/pages/`, `kb/data/entities/`, …: one Markdown page per thing, with YAML front matter (type, status, links to other pages) and the evidence it was found from (`file#Lx-Ly`).
- `kb/_docs/`: composed documents (BRD, functional spec, HLD, LLD, WBS, traceability, test strategy), rebuilt from the pages every time.

Everything discovery writes is a `draft`: machine-written, not yet confirmed by a person.

## 5. Check it and review

```bash
kbx verify
```

```
✓ checked 36 pages, 50 checks: 40 passed · 3 warnings · 0 failed · 7 notes
  draft→needs-review API-get-api-reports-summary
      ⚠ corroboration: observed in the running app but not found in the scanned code
  draft→needs-review PAGE-home
      ⚠ corroboration: observed in the running app but not found in the scanned code
  draft→needs-review PAGE-reports
      ⚠ corroboration: observed in the running app but not found in the scanned code
3 page(s) moved to the review queue.
Review queue: 3 needs review → kbx review (or kbx studio)
```

`kbx verify` checks every page against independent evidence: is the cited code still there, was it seen both in the code and in the running app? It never marks anything `verified`; that is a person's decision. Here it flags the pages that exist only at runtime. In the sample that is deliberate (the reports page is menu-driven, not in the React router), so confirm them:

```bash
kbx review
kbx review verify PAGE-home PAGE-reports API-get-api-reports-summary
```

Then commit the KB. It belongs in the repository, next to the code it describes:

```bash
git add kb && git commit -m "kb: discovered"
```

## 6. Browse it in the studio

```bash
kbx studio            # http://localhost:4321
```

The studio is a local web app on the same files: pages you can edit (WYSIWYG), the composed documents with diagrams, the graph of how things connect, the board, the review queue, change requests, the interview, and the SDLC documentation tree (under **Documentation trees**). Documents and tree pages have **Edit template** / **Edit layout**, which saves the KB's own copy of the template in `kb/_templates/`. Edits in the studio and edits in a text editor are the same thing: Markdown files in `kb/`.

## 7. Fill the gaps with the interview

Code says *what* the app does, not *who* it is for or *why*. The interview asks about exactly what the KB is missing:

```bash
kbx interview
```

```
What is the product for? (6 open)
> Lets a small shop take, track and bill its orders.
  ~ PRD-sample-app
Who uses the product? (5 open)
› Store manager: runs the shop day to day
› Customer: places and follows orders
›
  + ROLE-customer, ROLE-store-manager
What must the business be able to do with it? (4 open)
› Order management
›
  + CAP-order-management
What can users do for "Order management"? (4 open)
› Cancel an order
›
  + FEAT-cancel-an-order
Who can use "Cancel an order"? (6 open)
  1. Customer
  2. Store manager
› 2
›
How do we know "Cancel an order" works? (5 open)
› Given an order that has not shipped, when the store manager cancels it, then it is marked cancelled
›
  + AC-cancel-an-order-given-an-order-that-has-not-shipped-when
Are there rules or limits for "Cancel an order"? (4 open)
› quit
✓ 6 answer(s) saved in kb/_assets/interview/answers.md
Review queue: 5 proposed → kbx review (or kbx studio)
```

Lists end with an empty line. An empty answer to a question that needs one skips it (`kbx interview` asks again next time); `quit` stops. Your answers are kept as a readable transcript, and every node built from them is `proposed`: it describes intent and waits for approval.

```bash
kbx review
kbx review approve 'ROLE-*' 'CAP-*' 'FEAT-*' 'AC-*'
git add kb && git commit -m "kb: interview"
```

`kbx review reject <id>` turns a proposal down instead; rejected proposals are not proposed again.

## 8. Change the app, spec first

A change starts in the KB, not in the code. Say store managers want to add a note to an order.

**Open a change request.** This creates a branch and a CR page:

```bash
kbx cr new "Order notes"
```

```
✓ CR-order-notes on branch cr/order-notes kb/delivery/crs/CR-order-notes.md
  Edit the KB on this branch (kbx studio, or any editor), then: kbx cr submit
```

**Edit the spec.** In the studio, or in any editor:

- In `kb/data/entities/ENT-order.md`, add a field to the list under `attrs.fields`:

  ```yaml
      - name: note
        type: String
  ```

- Add a requirement, `kb/business/requirements/REQ-order-notes.md` (the studio's **New page** button does the same):

  ```markdown
  ---
  id: REQ-order-notes
  type: Requirement
  title: Store managers can add a note to an order
  status: draft
  confidence: 1
  origin: human
  attrs:
    priority: should
  edges:
    part_of:
      - MOD-orders
  ---

  # Store managers can add a note to an order

  ## Summary
  A short free-text note on each order, for things like delivery instructions.
  ```

**Check the diff, submit it for review, approve it:**

```bash
kbx cr diff
kbx cr submit
kbx cr approve --by Ann
```

```
  ~ ENT-order Entity fields: + note (String)
  + REQ-order-notes Requirement added (draft)
✓ 2 spec change(s) submitted; 2 node(s) now proposed
✓ review: .kbx/flow/reviews/cr_order-notes.md
✓ approved by Ann: 2 node(s) approved
✓ EPIC-order-notes: Order notes
  STORY-order-notes-mod-orders Technical changes: Orders
    · Update Entity "Order"
    · Test "Technical changes: Orders"
  STORY-order-notes-req-order-notes Add "Store managers can add a note to an order"
    · Implement "Store managers can add a note to an order"
    · Test "Store managers can add a note to an order"
⚠ STORY-order-notes-req-order-notes: no acceptance criteria in the KB for REQ-order-notes
  Next: merge cr/order-notes into main (git switch main && git merge --no-ff cr/order-notes), then build each story: …
```

With a hosting service (GitHub, GitLab, Azure DevOps, Bitbucket), `submit` opens a pull request and approval comes from its reviewers. With plain git, as here, the review is a Markdown file and `--by` records who approved. Approval planned the work: an epic, a story per requirement (plus one for technical changes), and tasks, traced back to the spec. The warning is worth acting on in real work: a requirement without acceptance criteria cannot be tested.

```bash
git switch main && git merge --no-ff cr/order-notes
```

## 9. Build the stories

Each story gets a branch and a **context pack**: everything a builder needs to know, taken from the KB.

```bash
kbx work start STORY-order-notes-mod-orders
```

```
✓ STORY-order-notes-mod-orders in progress on work/story-order-notes-mod-orders
✓ context pack: .kbx/packs/STORY-order-notes-mod-orders.md (1 spec node(s))
```

Read the pack: it says what changed (`fields: + note (String)`) and which spec to satisfy. Make the change in `backend/src/models/order.ts`:

```ts
  createdAt: Date,
  note: String,
```

Commit it and submit the story:

```bash
git commit -am "Order: note field"
kbx work submit STORY-order-notes-mod-orders
git switch main && git merge --no-ff work/story-order-notes-mod-orders
```

Do the same for `STORY-order-notes-req-order-notes`: add a note input to `frontend/src/components/NewOrderForm.tsx` and send it with the order. Then let kbx catch up with what was merged:

```bash
kbx sync
```

```
  STORY-order-notes-mod-orders in-review → done work/story-order-notes-mod-orders merged
  …
  EPIC-order-notes in-progress → done all stories done
  CR-order-notes in-progress → done all epics done
✓ 8 state change(s) committed
  CR-order-notes is built: kbx verify, then kbx cr accept CR-order-notes
```

With a local model, `kbx agent run <story>` can do this step instead: it builds from the same context pack, runs your tests and `kbx verify`, and retries with the failures ([Agents](../README.md#agents)).

## 10. Close the loop

The code changed, so describe it again, check it, and accept the change:

```bash
kbx discover
kbx verify
kbx cr accept CR-order-notes
```

```
✓ 2 node(s) verified
  accepted on your review alone (nothing machine-checkable): REQ-order-notes
```

`accept` only marks a page `verified` when the code backs it up: the Order entity was found again *with* its new `note` field. A requirement has no code of its own, so it is accepted on your word, and kbx tells you so.

That is the whole loop: the KB described the app, the change was made to the KB first, the work was planned from it, and the result was checked against it.

## 11. Share it

- **Documents.** `kb/_docs/` is regenerated as you go; `kbx docs` rebuilds them on demand.
- **Confluence.** Add the space to `kbx.config.json` and preview what would be published:

  ```json
  "export": { "confluence": { "baseUrl": "https://your-company.atlassian.net/wiki", "space": "SHOP" } }
  ```

  ```bash
  kbx export confluence --dry-run     # dry run for SHOP: 58 created, 0 updated, 0 unchanged of 58 pages
  ```

  Publishing for real needs `CONFLUENCE_API_TOKEN` (and `CONFLUENCE_EMAIL` for Atlassian Cloud) in the environment.
- **Issue trackers.** Jira, Azure Boards, Linear and GitHub Issues can mirror a CR's epic, stories and tasks: `kbx export sync <tracker> CR-…` ([Issue trackers and Confluence](../README.md#issue-trackers-and-confluence)).

Both send KB content to that service; nothing else in this guide leaves your machine.

## With a local model

kbx uses a model only where it helps, and only a local one unless you change `llm.localOnly`. With [Ollama](https://ollama.com):

```bash
ollama serve
ollama pull qwen2.5-coder:7b   # or any chat model you have
kbx doctor            # the routes now show "reachable"
```

| Command | What the model does | Checked by |
|---|---|---|
| `kbx discover --enrich` | plain-language summaries of pages; a use case for each feature (actor, preconditions, main flow, alternative flows, outcome); an overview of the system for the BRD and HLD | summaries: `kbx verify --critique` (a second model compares them with the code). Use cases: the actor must be a known role, only linked APIs and screens may be named, no guessing words |
| `kbx intake intake/orders-brd.md intake/2026-11-30-planning.vtt` | proposes capabilities, features, requirements, rules, people from documents and meeting transcripts | every item must quote its source; made-up quotes are rejected |
| `kbx discover -p features` | groups pages, components and endpoints into features | members must exist, be connected, and match the cited code |
| `kbx work narrate` | "As a …, I want …, so that …" for planned stories | grounded in the story's spec; hand edits are kept |
| `kbx agent run <story>` | builds the story from its context pack | your tests and `kbx verify` must pass |

Steps with many model calls (features, `--enrich`, intake, `verify --critique`) split them across several model instances at once: 3 for Kiro and other cloud providers, 1 for a local model. Change it per run with `--jobs N`, or for every run with `"concurrency": N` under `llm` in `kbx.config.json`. The result is the same whatever the number. A provider that answers "rate limited" is waited for and retried.

`kbx version` prints the kbx version, the commit it was built from and each step's version (see `CHANGELOG.md`). Add `--debug` to any command to get a log of every step and model call in `.kbx/logs/`; `.kbx/runs.jsonl` keeps one line per command run.

Everything a model proposes lands as `proposed` or `draft` and goes through `kbx review` like the rest.

`kbx init` picks a model you already have in Ollama. kbx asks Ollama for a 16k-token context window, because its default of 4096 silently cuts longer prompts. Change it with `contextLength` on the provider in `kbx.config.json`. On a laptop without a GPU a 7b model writes about 7 tokens a second, so a summary takes about 20 seconds and an agent run takes several minutes. If requests time out, raise `timeoutMs` (default 15 minutes for local models).

`kbx agent run` passes only when the story's new endpoints, entities, pages and components are found in the code, and nothing that was there before has gone. Add your build and tests as `agent.checks` (for example `"npx tsc --noEmit"`, `"npm test"`) so broken code is caught too.

## With Kiro instead of a local model

On a machine without local models, kbx can use [Kiro](https://kiro.dev) through its command line, `kiro-cli`. No API is needed, only a `kiro-cli login`. Each prompt runs as `kiro-cli chat --no-interactive`. The same commands and checks apply. For a full walkthrough that creates every file by hand and describes a repository kept in another folder, see [Running kbx with Kiro on another repository](kiro-setup.md).

```bash
kiro-cli login                          # once
kbx kiro init                           # writes the kbx-writer and kbx-critic agents, adds the local and kiro profiles
kbx --llm kiro doctor                   # every route should say "kiro-writer (cloud) reachable" or "kiro-critic"
kbx --llm kiro discover -p features --enrich
kbx --llm kiro verify --critique
```

- **Profiles.** `kbx kiro init` adds two profiles under `llm.profiles` in `kbx.config.json`:
  - `local`: your existing routes, unchanged;
  - `kiro`: the writer agent for summaries, features, intake and the agent; the critic agent for `--critique`.
  - A run uses `kiro` only with `--llm kiro` or `KBX_LLM=kiro`. To make it the default, set `"profile": "kiro"` under `llm`.
- **Privacy.** Kiro is a cloud service, so with `--llm kiro` the prompts (code facts and KB text) go to Kiro.
  - The `kiro` profile approves that service and no other (`"cloud": ["kiro"]`). A route to any other cloud provider is still refused.
  - Each run prints, once per provider, which step's data goes where.
- **No tools.** The kbx agents have no tools, and kbx passes no `--trust-*` flag. A headless Kiro run then refuses any tool use, so Kiro answers the prompt and nothing else.
  - It runs in `.kbx/kiro`, a folder that holds no code.
  - If `kiro-cli` reports the agent is not found (exit code 4), run `kbx kiro init --global`. This puts the agents in `~/.kiro/agents`.
- **Models.** `kbx kiro init --model <id> --critic-model <id>` pins Kiro models; list them with `kiro-cli chat --list-models`. A critic on a different model than the writer catches more.
- **Reruns.** Kiro cannot be made deterministic, so kbx caches every answer: a rerun on unchanged input reuses it and the KB does not change.
- **Other tools.** Any other command-line model works the same way with a provider of kind `command`: `{ "kind": "command", "command": "...", "args": [...], "service": "..." }`. The prompt goes in on stdin and the answer comes back on stdout.

## Your own app

The steps below are the order that works on a real repository, for example an Angular + Express + PostgreSQL app. Steps 1 to 4 need no model and no running app. Run them from the repository's root folder.

1. Create the configuration and the KB folder.

   ```bash
   cd path/to/your/app
   kbx init              # kbx.config.json + kb/kb.yaml
   kbx doctor            # what is set up, and what to do next
   ```

2. Describe the app from its code.

   ```bash
   kbx discover          # pages, components, user actions, endpoints, data, the database; then the documents in kb/_docs
   ```

   The summary line counts what was found, for example `endpoints=64 uiRoutes=17 components=52 entities=22`.
   - If the endpoint count is lower than the number of routes you have, some routes probably share a path such as `/` or `/:id`. That happens when the scan cannot see where a router is mounted. Report the pattern; meanwhile `kbx ls -t Endpoint` shows what was found.

3. Write the documents and the API description.

   ```bash
   kbx docs --layout sdlc     # the composed documents in kb/_docs, and the 00–15 documentation tree in kb/_sdlc
   kbx export openapi         # kb/_docs/openapi.json; add --compare <file> to check an existing spec against the code
   ```

4. Check it.

   ```bash
   kbx verify            # every page against the code; problems go to the review queue
   kbx check             # the KB against the format specification
   kbx review            # what waits for a decision
   ```

5. Add the business side from documents. Without a README or requirements, the BRD can only list what the code shows.

   ```bash
   kbx intake docs/REQUIREMENTS.md plan.pdf     # .md, .txt, .docx, .pdf with selectable text, .vtt, .srt
   ```

   This needs a model (see [With a local model](#with-a-local-model)). Every proposed item must quote the document, so made-up items are rejected.
   - A long document is sent in parts. If a small model starts repeating itself on a part, kbx splits that part in half and asks again.
   - If a part still fails, the step changes nothing, and the answers that worked are kept for the next run. Set smaller parts with `"discovery": { "options": { "intake": { "chunkChars": 4000 } } }`, or use a larger model.

6. Let a model write the prose, and a second model check it.

   ```bash
   kbx discover --enrich      # summaries, a use case per feature, the system overview, a "How it works" per screen
   kbx verify --critique      # a second model checks the summaries and screen descriptions against the code, and the BRD/TDD sections against their facts
   ```

   A writer and a different critic catch more. For example, set `routes.critique` to a larger model than `routes.summarize` in `kbx.config.json`.

7. Optional: crawl the running app (`kbx discover --plugin runtime`). This needs the app running and a login. Changes are only allowed in an environment you mark as a test environment.

8. Optional: record a workflow by hand.

   ```bash
   kbx record "Create project" --role admin    # a browser opens with the kbx panel: Start, do the workflow, Stop
   kbx record --auto                           # or let kbx walk every module itself; you only log in
   kbx record --list                           # the sessions, and which are in the KB
   kbx record --open 2027-01-15-create-project # replay the raw trace in the Playwright trace viewer
   ```

   The flow page (`kb/functional/flows/FLOW-create-project.md`) gets each step with its time, the API calls it caused with status and duration, what was entered (masked) and what changed on the screen, and sequence and screen-flow diagrams. Real values, API data and screenshots stay in `.kbx/recordings/` on your machine; passwords are never kept. Set `discovery.options.record` (`baseUrl`, `start`, `roles`, `apiOrigins` for an API on another port) or let it use the runtime settings. Use a test account. The autopilot never submits a form or sends a changing request; pages with an id in the route need a link to them on an earlier page, or `"sampleIds": { "/projects/:id": ["demo-1"] }`.

   For the workflows that create or change data, let kbx write the tests instead (needs a model on the `generate` route, and `@playwright/test` in the app):

   ```sh
   kbx journeys generate FEAT-create-project   # e2e/kbx/create-project.spec.ts: review it, edit freely (kbx keeps your edits)
   kbx journeys run --role admin               # against a test environment ("testEnvironment": true), with tracing; imports the runs
   ```

Then adjust `kbx.config.json`:

- `discovery.plugins`: add `"runtime"` and set `discovery.options.runtime` (`baseUrl`, optionally `start` and a login) to crawl the running app ([Runtime discovery](../README.md#runtime-discovery-crawler)).
- `llm`: providers and which one each task uses.
- `flow.host`: only needed to override what the `origin` remote implies. Tokens come from environment variables ([Spec-first delivery](../README.md#spec-first-delivery-change-requests)).

## When something is off

| You see | What to do |
|---|---|
| `git ignores the KB folder (kb)` | Remove `kb/` from `.gitignore`: the KB is meant to be committed. |
| `"local" … is not running` | Start the local model (above), or ignore it: only the model steps wait for it. |
| `runtime crawler: no browser could be started` | Install Edge or Chrome, or run `npx playwright install chromium`; set `discovery.options.runtime.browser` to pick one. Or drop `"runtime"` from `discovery.plugins`. |
| `no CR for branch main` | Pass the CR id (`kbx cr approve CR-…`), or switch to the CR's branch. |
| `the spec changed since CR-… was submitted` | Run `kbx cr submit` again so reviewers see the final version. |
| `discover` seems stuck | Stop it (Ctrl+C) and run `kbx discover --debug` (`--debug` works on every command). It writes every step, its time and every model call to a new file in `.kbx/logs/` as it happens, so the last line is where it stopped, and prints each step's time and any file slower than half a second. Exclude slow generated or bundled files with `discovery.options.static.exclude` (for example `["**/dist/**", "**/*.min.js"]`). A file that takes more than 30 seconds is skipped by itself, with a warning naming it. The file name shown is the last one read; the steps after it show their own names. |
| `the model started repeating itself … answer discarded` | A small local model looped on a long input. Run the command again: the answers that worked are cached. If it keeps happening, set smaller intake parts (`discovery.options.intake.chunkChars`, for example 4000) or use a larger model for `routes.generate`. |
| `no readable text in the PDF` | The PDF is a scan or uses fonts without a text map. Export it from the original as `.docx` or `.txt`, or run OCR first. |
| `the PDF is encrypted` | Export it again without a password. |
| A page stays in `needs-review` | `kbx show <id>` and the page's **Verification** section say why; fix the page or the code, or `kbx review verify <id>` if it is right. |
