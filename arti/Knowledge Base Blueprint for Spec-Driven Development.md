# Knowledge Base Blueprint for Spec-Driven Development

Dec 16, 2026 · @ashvolt

Keep the knowledge base as Markdown in Git, next to the code, and publish it to Confluence for people to read. Any coding agent (Kiro today, others later) loads only the small pieces a change needs, and Phase 1 runs on kbx and the Kiro CLI alone; n8n comes later, LangGraph only if needed, and every shipped change updates the knowledge base.

## At a glance

*Diagram: Every change goes through the knowledge base and writes back to it (change flow · Jira to code, knowledge base at the centre)*

The knowledge base sits at the centre: it feeds impact analysis and Kiro's spec, and every merged change writes back to it before Confluence is refreshed.

## Start here: Phase 1 with kbx and the Kiro CLI

Phase 1 needs no n8n, LangGraph or LangChain. Your kbx tool and the Kiro CLI already run the whole loop for one module: discover, document, review, change request, plan, build, verify, publish. Add orchestration only when one of the triggers further down actually shows up.

**What kbx already does from this blueprint**

| Blueprint idea | kbx today | Command |
| --- | --- | --- |
| Markdown KB in Git, front matter, stable IDs | `kb/` folder: one file per node, 37 node types, edges and code evidence in front matter | `kbx init`, `kbx check` |
| Discovery engine from code | Static scan of screens, actions, forms, APIs, server checks, tables; features and plain-language summaries via Kiro | `kbx discover`, `-p features --enrich` |
| BRD and TDD | Composed from the graph: BRD, functional spec, HLD, LLD, UI spec, traceability (+ CSV), test strategy, OpenAPI; 00–15 SDLC tree | `kbx docs --layout sdlc`, `kbx export openapi` |
| Existing documents and SME input | Intake of BRDs, PDFs, transcripts (every item must quote its source); guided interview | `kbx intake`, `kbx interview` |
| Human review | Review queue in CLI and the studio | `kbx review`, `kbx studio` |
| Change spec | Change request = KB edits on a `cr/` branch; nodes go proposed → approved | `kbx cr new / submit / approve` |
| Ticket → tasks | Planner writes epic, stories and tasks with acceptance criteria | runs on `kbx cr approve` |
| Token-lean context | Context pack per story: the story, its criteria, the changed spec, neighbours, code pointers | `kbx work pack` |
| Agent builds the code | Supervised loop: KB edits reverted, your checks and `kbx verify` must pass, up to 3 attempts | `kbx agent run STORY-…` |
| Write-back and drift | Re-discover, verify, accept; pages flip to `changed` or `stale` when code moves | `kbx discover && kbx verify && kbx cr accept` |
| Confluence | One-way publish; pages edited in Confluence reported as conflicts | `kbx export confluence` |
| Jira | Content KB → Jira, state both ways | `kbx export sync jira CR-…` |

**Gaps to know about:** no MCP server yet; work flows KB → Jira, so a Jira ticket does not open a change request by itself; no ready-made Kiro preset for the build step (see below). kbx's own Kiro guide also notes its Kiro link was tested only with a stand-in for kiro-cli, so the pilot is the first real test.

**Pilot: the Create Project module**

1. **Set up.** Keep the KB inside the app repository (`"repo": "."`): change requests, work branches and agent runs create branches in the repo that holds the KB. Run `kbx kiro init` and `kbx doctor`.
2. **Scan, no model.** `kbx discover`, `kbx docs --layout sdlc`, `kbx export openapi`, `kbx verify`, `kbx check`. Confirm the Create Project screens, steps, form fields, submit actions, APIs and tables appear.
3. **Add meaning.** `kbx intake` any existing BRD or notes for Create Project, then `kbx discover -p features --enrich` and `kbx verify --critique`.
4. **Review with people.** Business owner and module dev review the Create Project pages in the studio; approve features and rules, reject what is wrong, add missing rules and acceptance criteria.
5. **First real change.** Pick one Jira story for Create Project (for example a new field on step 2). `kbx cr new "PROJ-1234 …"`, edit the form, rule and acceptance criteria pages, `kbx cr submit`, review the pull request, `kbx cr approve`.
6. **Build.** `kbx agent run STORY-…` with Kiro as the model and your build and tests as checks, or `kbx work start` and hand the context pack to a developer using Kiro.
7. **Close.** `kbx sync`, then `kbx discover && kbx verify && kbx cr accept`; `kbx export confluence`; `kbx export sync jira CR-…`.

Exit criteria: the owner signs off the Create Project pages, one change is merged with code and KB in the same pull request, and verify passes.

**Using Kiro to build.** Two options, both within kbx's supervision:

- **Built-in loop (simplest):** `"agent": { "builder": "builtin", "checks": ["npm run build", "npm test"] }`. With the `kiro` profile, the loop's `code` route goes to Kiro; kbx does the file reads and edits and runs only allow-listed commands.
- **Kiro as the coding agent:** add a custom builder under `agent.builders` that runs `kiro-cli chat --no-interactive` with a Kiro agent that has file tools. kbx substitutes `{promptFile}` and `{packFile}`. Confirm the flags with `kiro-cli chat --help` before relying on it.

**When to add orchestration**

| Need | Phase 1 answer | Add later |
| --- | --- | --- |
| Discover or enrich many modules at once | `--jobs N` runs several Kiro calls in parallel | Nothing new |
| Build several stories in parallel | One `kbx agent run` per story, each on its own work branch; a script or CI matrix | CI matrix |
| Open a change request when a Jira ticket moves | A person runs `kbx cr new` | **n8n**: Jira trigger → CI job that runs `kbx cr new` |
| Approvals and alerts in Slack or Teams | Pull request reviews on the git host | **n8n** notifications |
| Other agents or chat look up the KB | Context packs | A small **KB MCP server** over `kbx show / search / impact` |
| Multi-agent logic kbx cannot express | Not needed yet | **LangGraph**, only then |

The likely first addition is n8n in Phase 2, for Jira-triggered starts and notifications. LangGraph and LangChain are probably not needed: kbx already keeps the pipeline's state in Git (change request status, approvals, work state) with human gates, so a LangGraph graph would duplicate it.

## Which documents to keep

Keep one source (the KB pages) and one generated document set. kbx's SDLC tree repeats the same documents in a 16-folder structure; turn it on only if your organisation requires that structure.

**Why things look repeated.** kbx writes in three layers, all from the same KB. The BRD therefore appears both as `_docs/brd.md` and inside `_sdlc/04-Analysis/BRD`. It is one source with two renderings, so publish only one of them.

| Layer | Where | What it is | Keep? |
| --- | --- | --- | --- |
| KB pages | `kb/<type folders>` | Source of truth: one page per item, with IDs, links and code evidence | **Required** |
| Composed documents | `kb/_docs/` | BRD, functional spec, HLD, LLD, UI spec, traceability (+ CSV), test strategy, WBS, OpenAPI; rebuilt each run | **Required**: the readable set to publish |
| SDLC tree | `kb/_sdlc/00–15` | The same documents placed in folders, plus blank templates for content only people can write | **Optional**: only if mandated |
| Our BRD and TDD templates | Claude Docs today | Human sections and who fills what | **Merge** into kbx templates (below) |
| This blueprint | Claude Docs | Strategy, not system knowledge | Keep outside the KB |

**kbx documents mapped to our templates**

| kbx document | Our template sections | Phase 1 (Create Project) |
| --- | --- | --- |
| `brd.md` | BRD 2–7 | Required |
| `functional-spec.md` | BRD 5: features, use cases, acceptance criteria | Required |
| `hld.md` | TDD 2 and 6 | Required |
| `lld.md` + `openapi.json` | TDD 4 and 5 | Required |
| `ui-spec.md` | TDD 3 | Required: the flow is screen-heavy |
| `traceability.md` / `.csv` | TDD 1 traceability | Required |
| `test-strategy.md` | TDD 7 testing | Useful |
| `wbs.md` | Delivery | After the first change request |

**SDLC folders, if you turn the tree on**

| Need | Folders |
| --- | --- |
| Phase 1 | 03 Discovery, 04 Analysis, 05 Architecture, 08 Engineering, 09 Quality (test cases) |
| Write early | 14 Standards: its content becomes the agents' instruction files |
| Later | 01 Business, 02 Product, 06 Security, 07 Delivery (planner fills it), 12 Governance |
| Skip until needed | 10 Release, 11 Operations, 13 Metrics, 15 Sample Project |

**Merging our templates into kbx (one BRD, one TDD)**

1. Copy kbx's `brd.md` into `kb/_templates/brd.md` and wrap our human sections around its generated tables: snapshot, objectives, KPIs, scope, risks. kbx uses your copy instead of its default.
2. Override `hld.md` and `lld.md` the same way with our TDD sections. If you want a single `tdd.md`, check with `kbx docs --list` whether kbx accepts new template names.
3. Human-only content needs a home in the KB. kbx's directives cannot yet embed a hand-written page body, only summaries and the product overview. For now, store KPIs as `NFR` or `QualityGate` pages. Later, add a small kbx directive that includes a page's Notes section.
4. Change-request BRDs and TDDs become the `CR` page: `kbx cr submit` already lists every change in plain language. Our change-request sections (before → after, test plan) become the CR page template.

## Runtime recorder: record a workflow into the KB

This is worth doing, and it is not over-engineering if you build it in stages. kbx already turns Playwright traces and HAR files into user-journey pages. What's missing is a record button, timings, a screenshot per step and a diagram.

**What kbx has today**

| Capability | Today | Gap |
| --- | --- | --- |
| Crawl the running app | `runtime` plugin: each route, a screenshot, API calls on load, forms, actions, per role; read-only; `explore` clicks each button once | Does not walk a business workflow end to end |
| Import a recording | `journeys` plugin: HAR and Playwright traces become `FLOW` pages whose steps link to `PAGE`, `ACT` and `API`; e2e tests become `TC` pages | Keeps only method, path, status and selector: no timings, screenshots, video or diagram |
| Compare code with runtime | `kbx verify` corroboration: seen in code and in the running app | Already there |

**Stage A: record today, no new code**

```bash
npx playwright codegen http://localhost:4200 \
  --save-har=recordings/create-project.har
```

- Playwright's Inspector window is the floating record and stop control; it sits beside the app, not on it. Check other options with `npx playwright codegen --help`.
- You get two files: the generated `.spec.ts` holds your clicks, and the HAR holds the API calls. A Playwright trace does not capture a person's own clicks, only actions run through Playwright, so a trace alone is not enough here.
- List them under `discovery.options.journeys` (`tests` and `recordings`) and run `kbx discover -p journeys`. You get journey pages linked to the screens, actions and APIs kbx found in the code, but no timings or screenshots yet.
- Clean up the generated spec and keep it: it becomes a regression test and a `TC` page. Run it with `--trace on` to get a trace you can replay with `npx playwright show-trace`.

**Stage B: a `kbx record` command (small kbx addition)**

1. `kbx record "Create project" --url http://localhost:4200 --role admin` opens a visible browser with Playwright tracing (screenshots and snapshots), HAR and video on.
2. A small floating panel (Start, Mark step, Stop) is injected inside a Shadow DOM, so it cannot change the Angular app's layout or styles.
3. On Stop, raw files go to `.kbx/recordings/<flow>/` (not committed), and the journeys plugin writes the scrubbed result into the KB.
4. The `FLOW` page gains a step table and a Mermaid sequence diagram (user → screen → API → table). Each step row shows the action, the screen, the API, its status, the duration in ms and a screenshot. Screenshots are stored under `_assets`.
5. `kbx verify` flags steps the code scan never found, and code paths no recording reached.
6. Optional: add OpenTelemetry to the Node API to time API → database, joined to the browser steps.

This extends the journeys plugin to keep timings, per-step screenshots and screen transitions, which it currently drops. The full implementation design is in the runtime recorder design document (runtime-recorder-design.md).

**Stage C: automatic recording per module**

Don't have an agent click through the live app on every run: that is slow, expensive, flaky and can create bad data. Generate tests instead:

1. From the KB, take each feature or journey with its screens, form fields, rules and acceptance criteria.
2. Kiro writes one Playwright test per journey: the happy path, plus one rule failure such as a duplicate name.
3. A person reviews each test once. Run them with tracing on, in a test environment with seeded data and per-role logins.
4. The journeys plugin imports the tests and traces; `kbx verify` compares them with the code-derived KB.

Coverage splits two ways. For breadth (every page in Projects, Dashboard, Calendar), the existing `runtime` crawl visits every route per role with screenshots. For depth (whole workflows), the generated journey tests take over. Add `data-testid` attributes to key Angular controls so the tests stay stable.

**Guardrails**

- Raw traces and HAR files contain typed values, request and response bodies, cookies and tokens. Keep them out of Git and commit only the scrubbed results, as kbx's journeys plugin already does.
- Record only locally or in a test environment, with test accounts. kbx allows data-changing runs only when the environment is marked `testEnvironment: true`.

**Verdict**

| Piece | Value | Effort | When |
| --- | --- | --- | --- |
| Stage A: codegen + journeys import | High | Low: configuration only | Phase 1, now |
| Stage B: `kbx record`, timings, screenshots, sequence diagram | High for BA and QA documents | Medium: extends existing plugins | Phase 1b |
| Stage C: AI-written journey tests per module | High at scale, doubles as a test suite | Medium–high | After the pilot |
| An agent exploring the live app on every run | Low | High | Skip |

## 1. Design principles

One set of Markdown files serves two readers: people read it in Confluence, coding agents read it in the repo. Eight rules make that work.

| # | Principle | What it means in practice |
| --- | --- | --- |
| P1 | **Git is the master; Confluence is the window** | Edits land through pull requests. Confluence pages are published from Git and carry a "do not edit here" banner. |
| P2 | **Small files, one subject each** | One file per module, per rule set, per table group. An agent loads 3–6 small files for a change, never the whole base. |
| P3 | **Stable IDs on everything** | `BR-`, `RULE-`, `API-`, `TBL-`, `ADR-`, `MOD-`. A Jira ticket names IDs; IDs never get reused. |
| P4 | **Key facts first, detail below** | Every page opens with a 5-line key-facts box. A person can stop there; an agent reads on. |
| P5 | **Front matter for machines** | A YAML header carries ID, owner, status, code paths, related IDs and the commit it was last verified against. |
| P6 | **Every shipped change writes back** | A change is not done until its knowledge base delta is merged. This is what stops drift. |
| P7 | **Agent-neutral core, thin adapters** | The KB never depends on one tool. Small generated files (AGENTS.md, Kiro steering, CLAUDE.md, Copilot instructions) point each agent at it. Switching agents means regenerating adapters, not rewriting knowledge. |
| P8 | **Automatable by design** | Every step reads or writes files, or calls an API. n8n, LangGraph or CI can drive the pipeline, with people only at approval gates. |

## 2. Current state vs future state

| Area | Today | Target |
| --- | --- | --- |
| Where knowledge lives | Confluence pages, people's heads, the code | Markdown in Git (`/kb`), published to Confluence |
| Shape of docs | Long project BRD and TDD, written once | Living docs per capability and module, updated per change |
| How a Jira change starts | Developer reads the ticket, then the code | Ticket → change spec that cites KB IDs → agent spec |
| What the agent reads | Whatever it greps in the codebase | Agent instruction files + only the KB pages the change spec names |
| Traceability | Manual, if any | ID → code path → test, checked in CI |
| After release | Docs rarely updated | KB delta merged in the same PR as the code |
| Drift detection | None | CI flags pages whose code paths changed since `verified_at` |

## 3. Knowledge base structure

The base has three levels. The BRD and TDD templates become the top two; new templates cover the rest.

| Level | Answers | Documents | Template | Who reads it most |
| --- | --- | --- | --- | --- |
| **Macro** — system | What does the product do and how is it built? | Product overview, system architecture | BRD (capability form), TDD (system form) | Business, architects, new joiners |
| **Meso** — module | What does this module own and how does it behave? | One module spec per service or frontend area | Module spec (new) | Developers, coding agents |
| **Micro** — item | What exactly is this rule, endpoint or table? | Rules catalogue, API catalogue, data dictionary | Catalogue tables with IDs | Coding agents, QA |
| **Cross-cutting** | Why, how we code, what changed | ADR log, conventions, change specs, trace index | ADR, conventions, change spec (new) | Everyone |

**Full document set**

| # | Document | One per… | Source | Generated or written? |
| --- | --- | --- | --- | --- |
| 1 | Product overview + capability BRDs | Capability (e.g. Orders, Billing) | BRD template | Written |
| 2 | System architecture (TDD) | System | TDD template | Written |
| 3 | Module spec | Service / frontend module | Module spec template | Drafted by an agent from code, reviewed by owner |
| 4 | API catalogue | System | OpenAPI file + index page | Generated from code |
| 5 | Data dictionary | Database | Schema + meaning column | Generated, meanings written |
| 6 | Business rules catalogue | Capability | Table with `RULE-` IDs | Written, linked to code |
| 7 | ADR log | Decision | ADR template | Written |
| 8 | Conventions | System | Becomes agent instruction files | Written |
| 9 | Change spec | Jira ticket | Change spec template | Drafted by an agent, approved by people |
| 10 | Traceability index | System | `index.yaml` | Generated in CI |

**Folder layout in the repo**

Use kbx's layout from its KB Format Specification, inside the app repository:

```text
kb/
  kb.yaml                    # manifest: product, docs to compose, layouts (sdlc)
  index.md                   # generated landing page
  business/   products/ stakeholders/ capabilities/ modules/ glossary/
  requirements/
  functional/ features/ flows/ rules/ roles/ personas/ acceptance/
  ux/         pages/ components/ forms/  (+ interactions)
  api/
  data/       entities/ events/
  integrations/
  architecture/ services/ adr/ diagrams/
  quality/    tests/ gates/ nfr/ security/
  ops/        environments/ pipelines/ config/
  delivery/   epics/ stories/ tasks/ bugs/ crs/ releases/ sprints/
  sources/                   # BRDs, transcripts the KB cites
  _docs/                     # generated BRD, HLD, LLD, UI spec, RTM, openapi.json (do not edit)
  _sdlc/                     # generated 00-15 documentation tree
  _templates/                # your overrides of composed documents
  _meta/                     # provenance and publish/export mappings (committed)

# Agent entry points, generated from one source (add in Phase 2)
AGENTS.md  CLAUDE.md  .github/copilot-instructions.md  .kiro/steering/*.md
```

## 4. Page anatomy

Every KB page has the same three parts, in this order. This is what makes it readable at a glance and parseable by an agent.

1. **Front matter** (YAML) — for machines and for the sync tool.
2. **Key-facts box** — 5–7 lines a person reads first.
3. **Body** — tables with IDs; short notes only where a table cannot say it.

```markdown
---
id: FORM-create-project-step-2
type: Form
title: Create project, step 2 (details)
status: verified          # draft | needs-review | verified | changed | stale | proposed | approved | deprecated
owner: team-projects
attrs:
  fields: [...]           # written by discovery
edges:
  part_of: [MOD-projects]
  satisfies: [REQ-project-has-owner]
  guarded_by: [RULE-project-name-unique]
evidence:
  code: [web/src/app/projects/create/step2.component.ts#L12-L88]
external:
  confluence: "123456"
---

# Create project, step 2 (details)

## Summary
<!-- kbx:auto:summary -->
Collects name, owner and due date; name must be unique.
<!-- /kbx:auto:summary -->

## Notes
Human text. Tools never write here.
```

The **key-facts box** for people is the Summary block at the top; kbx writes it and a person can refine it. Front matter carries the graph and evidence for agents.

**ID scheme**

| Prefix | Item | Example | Who mostly reads it |
| --- | --- | --- | --- |
| `CAP` | Capability | CAP-project-management | Business |
| `MOD` | Module | MOD-projects | Everyone |
| `REQ` | Requirement | REQ-project-has-owner | Business, BA |
| `FEAT` | Feature | FEAT-create-project | Business, BA |
| `FLOW` | User journey | FLOW-create-project | BA, QA |
| `RULE` | Business rule | RULE-project-name-unique | BA, devs |
| `AC` | Acceptance criterion | AC-duplicate-name-rejected | BA, QA |
| `ROLE` | Permission role | ROLE-project-admin | Business, devs |
| `PAGE` / `FORM` / `ACT` | Screen / form / user action | PAGE-projects-new, ACT-create-project-submit | Devs, QA |
| `API` | Endpoint | API-post-api-projects | Devs |
| `ENT` | Table or model | ENT-project | Devs, DBA |
| `INT` | External system or database | INT-postgres | Architects |
| `NFR` / `SEC` | Quality target / security control | NFR-create-under-2s | Architects, QA |
| `ADR` | Decision | ADR-uuid-keys | Architects |
| `TC` | Test | TC-create-project-e2e | QA |
| `CR` | Change request (Jira key in its title) | CR-proj-1234-add-budget-field | Everyone |
| `EPIC` / `STORY` / `TASK` / `BUG` | Work items (planned by kbx) | STORY-… | Delivery |
| `SRC` | Source document | SRC-create-project-brd | BA |

The full list is in kbx's KB Format Specification (37 types). These replace the `BR-`, `US-`, `TBL-` and `EXT-` prefixes in the first draft of this blueprint.

IDs are never reused or renumbered. A removed item keeps its ID with `status: deprecated`.

## 5. Confluence and Git sync

Recommended: one-way publish from Git to Confluence on every merge to `main`. Two-way sync sounds convenient but creates conflicts no tool resolves well.

| Option | How it works | Pros | Cons | Verdict |
| --- | --- | --- | --- | --- |
| **A. Git → Confluence (one-way)** | CI action publishes `/kb/**/*.md` to a Confluence space on merge | Single source of truth; reviews via PR; agent-ready | Business users edit through PRs or comments | **Recommended** |
| B. Confluence → Git (export) | Scheduled export converts pages to Markdown | Business keeps editing in Confluence | Front matter and IDs get mangled; drift with code | Use only for the one-time import of existing docs |
| C. Two-way sync | Tool tries to merge both sides | Everyone edits where they like | Conflicts, lost edits, broken tables | Avoid |

**Making option A work for business users**

- Confluence page footer: "Source: `/kb/...` — suggest changes via comment or the Edit-in-Git link."
- Business comments on Confluence; a weekly triage turns them into PRs (an agent can draft the PR).
- For BRD-heavy capabilities, allow a short-lived exception: business drafts in Confluence, an agent converts the approved page to Markdown once, then Git takes over.

**Tools to evaluate** (all publish a Markdown folder to a Confluence space from CI)

- [markdown-confluence publish action](https://github.com/marketplace/actions/markdown-confluence) — maps a docs folder to a parent page; note one write-up found the working action name differs from its README ([dev.to](https://dev.to/vearutop/publishing-markdown-to-confluence-using-github-actions-1k4g)).
- [mark-based action](https://github.com/draios/infra-action-mark2confluence) — supports verify, dry-run and publish modes, so PRs can check rendering before merge.
- Markdown flavours differ: test tables, Mermaid and callouts in a pilot space first — the dev.to write-up reports rendering gaps.

## 6. Keeping token use low

No agent needs the whole knowledge base. Every agent gets the same five layers; only the loading mechanism differs per tool. [AGENTS.md](https://github.com/coder/agents.md) is the common baseline: an open Markdown format for briefing coding agents, and in monorepos agents read the nearest file in the directory tree ([InfoQ](https://infoq.com/news/2025/08/agents-md/)). Kiro adds finer control: steering files can load always, on matching files (`fileMatch`), on demand (`manual`) or by description (`auto`) ([Kiro steering docs](https://kiro.dev/docs/steering/)).

| Layer | Content | Loaded when | Any agent (baseline) | Kiro | Size budget |
| --- | --- | --- | --- | --- | --- |
| L0 Core | Product one-pager, stack, folder structure, conventions | Every session | Root `AGENTS.md` / `CLAUDE.md` / Copilot instructions, generated from `core.md` | Steering, `always` | \~2–3k tokens total |
| L1 Map | `index.yaml` — ID → file → code paths | Start of every change | Referenced in the prompt, or `kb.lookup` via MCP | Steering `manual`, or `#index.yaml` | Generated, compact |
| L2 Module | Module spec for the area being changed | Working in that module | Nested `AGENTS.md` in the module folder pointing to its spec | Steering `fileMatch` on code paths | One page per module |
| L3 Detail | Rules, endpoints, tables named in the change spec | Only the IDs the change touches | File references in the prompt, or `kb.get(id)` via MCP | `#file` in the spec session | Only rows needed |
| L4 History | ADRs, old change specs | When a decision is questioned | On request | `manual` | — |

**Rules that keep it lean**

- Change spec lists `kb_refs` (IDs). The agent opens those files only; `index.yaml` resolves ID → file.
- Keep always-on files short. Reference detail goes in L2–L4.
- Split any KB file that grows past \~300 lines.
- Generate every agent's instruction files from one source (`/kb-adapters`), so Kiro, Claude Code and Copilot never disagree.
- **Best long-term option: a KB MCP server** with tools like `kb.get(id)`, `kb.search(text)` and `kb.impact(paths)`. Any MCP-capable agent, and LangGraph, then retrieves the same way.
- Kiro note: put `fileMatch` files in the workspace `.kiro/steering/` folder; users report `fileMatch` not triggering from the global `~/.kiro/steering/` folder ([issue #9176](https://github.com/kirodotdev/Kiro/issues/9176)).

## 7. From Jira ticket to agent spec

The change spec is the tool-neutral contract. Each agent turns it into its own working spec, so the knowledge base never depends on one vendor.

- **Kiro:** writes `requirements.md`, `design.md` and `tasks.md` under `.kiro/specs/<name>/`, a format shared by the Kiro CLI, IDE and web ([Kiro CLI specs](https://kiro.dev/docs/cli/v3/specs/)).
- **GitHub Spec Kit:** an open-source spec-driven toolkit that runs Spec → Plan → Tasks → Implement and lists around 30 agent integrations, including Copilot, Claude, Gemini, Codex and Kiro ([Spec Kit](https://github.github.com/spec-kit/)). A good neutral default if teams use different agents.
- **Any other agent:** a prompt template in `/kb-adapters` that asks for a plan and a task checklist from the change spec.

**Pipeline steps**

1. **Intake** — Jira story/bug has a description and acceptance criteria. Gate: ticket has a capability label.
2. **Impact analysis** — the agent reads `index.yaml` + L0 files and finds affected IDs and code paths. Output: draft `50-changes/PROJ-1234.change.md`.
3. **Change spec review** — BA and tech lead approve the before/after deltas. Gate: approved status.
4. **Agent spec** — Kiro: `/spec new` and reference `#PROJ-1234.change.md`. Spec Kit: run its specify step on the change spec. Other agents: the prompt template.
5. **Tasks and build** — the agent executes the task list; Kiro can run independent tasks in parallel waves ([Kiro specs](https://kiro.dev/docs/specs/)).
6. **Test** — tests generated from the change spec's acceptance criteria; CI runs unit, API and E2E.
7. **Write-back** — the same PR updates the affected KB pages, bumps `verified_at` and regenerates `index.yaml` and adapters.
8. **Publish** — merge triggers the Confluence publish; Jira gets the PR and KB links.

Steps 1–8 run by hand first, then get automated by the orchestration layer in §9.

**How the change spec maps to Kiro's files**

| Change spec section | Kiro | Spec Kit | Generic agent |
| --- | --- | --- | --- |
| Intent, affected BR/US, acceptance criteria | `requirements.md` | spec | "Requirements" part of the plan |
| KB deltas (API, TBL, RULE, MOD), design notes, ADR needed | `design.md` | plan | "Design" part of the plan |
| Task hints, test plan | `tasks.md` | tasks | Task checklist |
| KB write-back list | Last task in `tasks.md` | Last task | Last checklist item |

In every format, keep the KB IDs on each requirement and task. That is what lets any tool, or a reviewer, trace work back to the knowledge base.

For a large existing system, build the KB itself the same way: one agent session per module using the module spec template, then human review.

## 8. Templates

kbx composes the BRD, HLD, LLD and UI spec from the KB, so most of those documents are generated, not typed. The [BRD template](https://claude.ai/artifact/YZnRA4grds7UQyNYiosjQT) and [TDD template](https://claude.ai/artifact/CW2gjaWtcdGhhFZu9yfBLY) now say, section by section, what kbx fills and what people write. Use them as the review checklist and for change-request BRDs and TDDs. The module and change spec templates below are optional: in kbx a module is a `MOD` node and a change spec is a `CR` node with its edits.

**Changes to the BRD and TDD**

| Change | BRD | TDD | Why |
| --- | --- | --- | --- |
| Add front matter + key-facts box at the top | ✓ | ✓ | Machine-readable header; first-glance summary |
| Scope by capability, not project | ✓ | — | Stays true after the project ends |
| Add `code_paths` and `kb_refs` columns to requirement tables | ✓ | ✓ | Links each item to code and KB pages |
| Move detailed rules out to the rules catalogue; BRD keeps only IDs + one line | ✓ | — | One rule, one place |
| Move column specs and endpoint details to reference files | — | ✓ | TDD stays system-level and short |
| Add a "Modules" table pointing to module specs | — | ✓ | Navigation from macro to meso |
| Replace change log with "Changes applied" (Jira key, date, IDs) | ✓ | ✓ | History of what each CR changed |

**Module spec template** *(one per service or frontend module)*

```markdown
---
id: MOD-[NAME]
type: module
owner: "@team"
status: current
code_paths: ["[path/**]"]
related: []
verified_at: [commit]
---
# [Module name]

> **Key facts**
> - Purpose: [one line]
> - Owns data: [TBL-…]
> - Exposes: [API-… / routes]
> - Depends on: [MOD-… / EXT-…]
> - Watch out: [the one thing that breaks people]

## Responsibilities
| Does | Does not |
|---|---|

## Interfaces
| ID | Type (API / event / UI route) | Purpose | Consumers |
|---|---|---|---|

## Data owned
| Table ID | Purpose | Key invariants |
|---|---|---|

## Business rules enforced
| Rule ID | One-line summary | Where in code |
|---|---|---|

## Key flows
1. [Step] → [Step] → [Step]

## Code map
| Path | What lives there |
|---|---|

## Tests
| Test suite / path | Covers |
|---|---|

## Known limits and tech debt
- [ ]

## Changes applied
| Jira | Date | IDs changed |
|---|---|---|
```

**Change spec template** *(one per Jira ticket)*

```markdown
---
id: [PROJ-1234]
type: change
kind: feature            # feature | bugfix | tech-debt
status: draft            # draft | approved | in-build | done
capability: CAP-[NAME]
kb_refs: [BR-…, MOD-…, RULE-…, API-…, TBL-…]
owner: "@[name]"
---
# [PROJ-1234] [Title]

> **Key facts**
> - Intent: [one line, business language]
> - Affects: [modules]
> - Risk: [Low / Med / High — why]
> - Breaking change: [Yes / No]

## Acceptance criteria
- AC-1: WHEN [event] THE SYSTEM SHALL [response]
- AC-2: …

## Knowledge base delta
| ID | Change (add / modify / deprecate) | Before | After |
|---|---|---|---|
| RULE-011 | modify | Approval above ₹50,000 | Approval above ₹75,000 |
| API-027 | add | — | POST /orders/{id}/reopen |

## Design notes
- [Approach, alternatives, ADR needed?]

## Data and migration
- [Schema change, backfill, rollback]

## Test plan
| AC | Test level | Notes |
|---|---|---|

## Out of scope
- [ ]

## KB write-back (done when merged)
- [ ] Update pages: [files]
- [ ] Bump verified_at, regenerate index.yaml
```

## 9. Automation and orchestration

**Phase 2 and later, not Phase 1.** kbx already runs the gated pipeline; this layer is a target picture for when you want events and approvals handled without a person typing commands. Use each tool for what it is good at: n8n for events and glue, an MCP server to share the KB with every agent, a coding-agent CLI for the code. LangGraph and LangChain come in only if you need multi-agent logic kbx cannot express; otherwise kbx stays the orchestrator in the middle box.

*Diagram: n8n handles events, LangGraph runs the pipeline, any agent writes code (automation layers · events, orchestration, agents, knowledge base)*

The knowledge base stays the single source; every layer reads it through the same MCP tools, so any piece can be swapped later.

**Who does what**

| Tool | Role | Use it for | Avoid using it for |
| --- | --- | --- | --- |
| **n8n** | Event glue | Start runs from Jira events ([Jira Trigger node](https://docs.n8n.io/nodes/n8n-nodes-base.jiraTrigger)); post approval requests to Slack or Teams; call the Confluence publish; notify on failure | Long multi-step reasoning or holding pipeline state |
| **LangGraph** | Orchestrator | The pipeline as a graph of nodes with checkpoints; `interrupt()` pauses for a human and resumes from saved state on the same thread ID ([LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)) | Simple one-step automations n8n already covers |
| **LangChain** | Building blocks | KB loaders and retrievers, structured output that fills the change spec template, tool wrappers for Jira, Git and the agent CLI | Orchestration (use LangGraph) |
| **MCP** | Shared access | A KB MCP server (`kb.get`, `kb.search`, `kb.impact`) plus Jira and Git servers, usable by LangGraph and any MCP-capable agent | Storing knowledge (Git does that) |
| **Coding agent CLI** | Code changes | Kiro CLI today; Claude Code, Codex, Copilot or a Spec Kit agent later, run non-interactively in a sandbox branch | Deciding scope (the approved change spec does) |
| **CI** | Verification | Tests, KB drift check, adapter regeneration, Confluence publish | — |

**LangGraph pipeline nodes**

1. **Intake** — validate ticket fields and capability label; reject back to Jira if missing.
2. **Impact** — `kb.impact` + `kb.search` resolve affected IDs and code paths.
3. **Draft change spec** — LLM fills the change spec template as structured output.
4. **Gate 1: change spec approval** — `interrupt()`; n8n posts the draft to the approvers; resume with approve, edit or reject.
5. **Agent spec and build** — call the chosen coding-agent CLI on a new branch with the approved change spec.
6. **Verify** — read CI results; on failure loop back to step 5, capped at N attempts.
7. **Write-back check** — confirm the PR touches every KB page in the change spec's write-back list.
8. **Gate 2: PR review** — `interrupt()` until a human approves the PR.
9. **Close** — merge, publish to Confluence, update Jira with PR and KB links.

**Guardrails**

- Two human gates, always: change spec and pull request.
- Agents work only on sandbox branches; no direct pushes to `main`.
- Use a durable checkpointer (database-backed) so paused runs survive restarts; LangGraph's docs recommend this for production ([LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)).
- Cap retries and token spend per run; log each node's input and output for audit.
- n8n and Jira: Jira Cloud only calls HTTPS webhooks, so a self-hosted n8n needs its public `WEBHOOK_URL` set correctly ([n8n community](https://community.n8n.io/t/webhook-address-is-invalid-when-using-jira-as-a-trigger/167793)).
- Secrets (Jira, Confluence, model keys) in a vault, never in prompts or the KB.

**Maturity path**

| Level | What runs automatically | People do | Tools |
| --- | --- | --- | --- |
| 1. Supervised CLI (Phase 1) | Discovery, docs, planning, agent build with checks and verify | Open and approve CRs, review PRs, accept | kbx + Kiro CLI |
| 2. Event-driven | A Jira status change opens the CR draft; notifications in Slack or Teams | Approve CR and PR | + n8n, CI |
| 3. Shared knowledge | Any agent or chat queries the KB by ID | Same | + KB MCP server |
| 4. Multi-agent | Specialised agents per step, only where kbx's flow falls short | Approve, handle exceptions | + LangGraph, if needed |

## 10. Rollout plan

Start with the Create Project module end to end, with kbx and the Kiro CLI only. Durations are a suggestion for one team.

| Phase | Weeks | Work | Exit criteria |
| --- | --- | --- | --- |
| 1a. Discover Create Project | 1–2 | KB in the app repo; `kbx kiro init`; scan, intake, enrich, critique; docs and OpenAPI | Owner signs off the module's pages; a new dev answers 10 test questions from them |
| 1b. First changes | 3–4 | 2–3 real Jira stories through `kbx cr` → `kbx agent run` → `kbx cr accept`; publish to Confluence; sync to Jira | Code and KB in the same PR each time; verify passes |
| 1c. Scale discovery | 5–8 | Remaining modules (`--jobs N`); capability BRDs and system HLD reviewed | All modules reviewed; `kbx verify` in CI on every PR |
| 2. Event-driven | 9–12 | n8n: Jira trigger opens CR drafts, posts approvals; agent instruction files generated | 5 tickets start without anyone typing `kbx cr new` |
| 3. Shared knowledge | Next | KB MCP server for other agents and chat | Agents look up the KB by ID |
| 4. Multi-agent | Only if needed | LangGraph for logic kbx cannot express | A clear gap is documented first |

**Open questions**

- [ ] Can the KB live inside the app repository? kbx's change-request flow needs it there.
- [ ] Build step: kbx's built-in loop with Kiro as the model, or a Kiro build agent with file tools?
- [ ] Will business users accept reviewing in the kbx studio, with Confluence as read-only?
- [ ] Who approves change requests for Create Project: BA + tech lead, or product owner?
- [ ] Where will n8n run in Phase 2, and which systems may it reach?

**Sources**

- [kbx (ashvolt/kb) README](https://github.com/ashvolt/kb), [KB Format Specification](https://github.com/ashvolt/kb/blob/main/docs/spec/kb-format.md), [Running kbx with Kiro](https://github.com/ashvolt/kb/blob/main/docs/kiro-setup.md)

* [Kiro — Steering](https://kiro.dev/docs/steering/)
* [Kiro — Specs in CLI](https://kiro.dev/docs/cli/v3/specs/)
* [Kiro — Specs](https://kiro.dev/docs/specs/)
* [Kiro issue #9176 — fileMatch in global steering](https://github.com/kirodotdev/Kiro/issues/9176)
* [GitHub Spec Kit](https://github.github.com/spec-kit/)
* [AGENTS.md](https://github.com/coder/agents.md)
* [AGENTS.md emerges as open standard (InfoQ)](https://infoq.com/news/2025/08/agents-md/)
* [LangGraph — Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
* [n8n — Jira Trigger node](https://docs.n8n.io/nodes/n8n-nodes-base.jiraTrigger)
* [n8n community — Jira webhook needs HTTPS](https://community.n8n.io/t/webhook-address-is-invalid-when-using-jira-as-a-trigger/167793)
* [markdown-confluence GitHub Action](https://github.com/marketplace/actions/markdown-confluence)
* [mark2confluence GitHub Action](https://github.com/draios/infra-action-mark2confluence)
* [Publishing Markdown to Confluence using GitHub Actions (dev.to)](https://dev.to/vearutop/publishing-markdown-to-confluence-using-github-actions-1k4g)
