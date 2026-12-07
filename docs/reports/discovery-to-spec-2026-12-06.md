# Report: discovery to spec, end to end, with local models

_6 December 2026 · kbx at `23af76f` (the fixes described here are commits `d8f0ce0`..`23af76f`)_

## 1. Verdict

**From code and business documents to a reviewable spec, kbx works with a local model on a laptop CPU. No data leaves the machine.**

- **Code scan (no model):** found every endpoint in all four test applications: 12/12 in our sample shop, and 19/19 in the public RealWorld app in Express, FastAPI and Spring.
- **With qwen2.5:7b, a sample app with a BRD and a meeting transcript became a grounded spec in about 21 minutes:**
  - 20 proposals waiting for approval;
  - 35 plain-language summaries;
  - 7 generated documents plus the KB home page;
  - 3 pages flagged for a person to check.
- **Every proposal traces to a quoted sentence or to code.**
  - Invented items, invented questions and open decisions written up as requirements are caught by deterministic checks, not by asking another model.
- **A rerun on the same input changes nothing.**
- **Recommended model:**
  - **qwen2.5:7b** for daily use: 89% on our benchmark, 13 minutes.
  - **qwen2.5:14b** when quality matters more than time: 97%, 28 minutes.
  - The small Llama models are not usable for this: they loop, and their answers are discarded.
- **Not ready:** writing code. qwen2.5:7b cannot build a story that passes the spec check, and 14b is too slow on a CPU. This was the next step anyway.

## 2. How it was tested

| What | Detail |
|---|---|
| Machine | Laptop, Intel i7-1165G7, 16 GB RAM, no GPU. Ollama 0.35.1 on localhost; `llm.localOnly: true` |
| Applications | `examples/sample-app` (React + Express + Python billing + Java inventory, with a BRD and a meeting transcript); RealWorld "Conduit" in Express, FastAPI and Spring (public repositories, pinned commits) |
| Models | qwen2.5 3b / 7b / 14b, llama3.2 1b / 3b, qwen3 4b |
| Benchmark | `bench/run.mjs`: each step for each model on a fresh copy, scored against answer keys written by hand (`bench/gold/`), with no model judging another |
| End-to-end run | Every `kbx` command on a fresh copy of the sample app, one after the other, with qwen2.5:7b; outputs below |
| Automated tests | 102 tests (`pnpm test`): unit tests plus a full pipeline test with a scripted model; all pass |
| Test plan | `docs/test-plan.md`: 70+ cases with status, exit criteria and what is not covered yet |

## 3. Which local model is best

Overall = 25% documents (intake) + 25% features from code + 20% summaries + 20% critic + 10% reliability. Time is all stages on this laptop.

| # | Model | Overall | Documents → spec | Code → features | Summaries | Critic | Reliability | Time |
|---|---|---|---|---|---|---|---|---|
| 1 | qwen2.5:14b | **97%** | 92% | 100% | 98% | 96% | 100% | 28 min |
| 2 | qwen2.5:7b | **89%** | 82% | 83% | 99% | 89% | 100% | 13 min |
| 3 | qwen2.5:3b | **71%** | 27% | 94% | 99% | 57% | 100% | 8 min |
| 4 | llama3.2:3b | **69%** | 82% | 43% | 98% | 49% | 83% | 16 min |
| 5 | llama3.2:1b | **21%** | 0% | 0% | 87% | 0% | 33% | 11 min |

Not ranked: **qwen3:4b**. The installed build always reasons before it answers: `think:false` only moves the reasoning into the answer, and `/no_think` is ignored. One call took 43 minutes. Worth retrying on a GPU or with a non-thinking build.

What the numbers say:

- **Documents need size.**
  - Only the 7b and 14b models reliably turn a BRD and a meeting into features, rules, roles and open questions.
  - qwen2.5:3b finds a quarter of the items.
- **Code is easier.**
  - Grouping endpoints and screens into features works even on 3b (94%), because the code scan has already found the facts.
  - Every proposal is checked against them.
- **The summary score is close to 100% for every model,** so it does not separate them. Summaries are judged on rules: facts present, nothing invented, no guessing.
  - Reading the summaries in the end-to-end run, 7b's are good. They name the roles the code checks and say when there is no permission check.
  - A stricter measure is a to-do (section 8).
- **The critic needs 7b or more.**
  - The test plants one error in each of 12 summaries and also includes 7 true ones.
  - 14b catches 96%, 7b 89%, the 3b models about half.
- **Llama 3.2 loops.**
  - 1b and 3b repeat themselves until stopped, which fails the features step.
  - kbx now stops a looping answer early and changes nothing.

The full tables, every miss and every proposal are in `bench/results/report.md`. To re-run: `node bench/run.mjs --models qwen2.5:7b` (results merge).

## 4. The pipeline, module by module (end-to-end run)

Starting point: a copy of `examples/sample-app` with an empty knowledge base (KB), committed to git after each step so every change can be read as a diff.

The resulting KB, its documents and the output of every command are kept in [`e2e-2026-12-06/`](e2e-2026-12-06/README.md).

### 4.1 Code scan (static), no model

`kbx discover` (static + runtime): 23 s in total.

```
✓ discovery.static brownfield files=15/15 endpoints=12 uiRoutes=3 components=6 apiCalls=6 entities=4
    created 32 · updated 0 · unchanged 0 · stale 0
```

- **What it found:**
  - **Endpoints:** 12 across Express, FastAPI and Spring.
  - **UI:** React routes, components and their API calls.
  - **Entities:** Mongoose, Prisma, JPA and Python models.
  - **Modules.**
- **Facts on each page:** method, path, roles the code checks, which component calls it, and which entity it reads or writes. Each fact has a link to the exact lines of code.
- **Benchmark:** 100% recall and precision on all four applications.

### 4.2 Running app (runtime crawl), no model

```
✓ discovery.runtime brownfield pages=5 newPages=2 apiCalls=7 newEndpoints=1 blocked=2 forms=1 errors=0
    ⚠ blocked 2 mutating request(s) during crawl: PATCH /api/users/u1 (from /admin/users), DELETE /api/orders/1 (from /orders/:param)
```

- **What the crawl did:** a headless browser (Edge) explored the running app, read-only.
  - It found 2 pages and 1 endpoint that the code scan cannot see: a dashboard and a reports page served outside the scanned code.
  - It recorded a form, and which screens call which endpoints.
- **Requests that change data were blocked.**
- **One finding is worth a human look:** the "Cancel order" button calls `DELETE /api/orders/:id`, which the code restricts to administrators. Customers cannot cancel.

### 4.3 Guided interview, no model

`kbx interview --list` lists 6 open questions about the product. They cover purpose, users, capabilities, quality targets and external systems.

The answer to "Who uses the product?" became three proposed roles: Administrator, Customer and Operations manager. One line typed by mistake became a fourth role. It was rejected with `kbx review reject`, and rejected pages no longer appear in documents (fixed in this round).

### 4.4 Documents and meetings to spec (intake), qwen2.5:7b, 2 min 30 s

```
✓ added kb\_assets\sources\orders-brd.md
✓ added kb\_assets\sources\2026-11-30-planning.vtt
✓ discovery.intake greenfield sources=2 chunks=2 proposed=8 rejected=0
```

What came out of a one-page BRD and a 4-line meeting transcript:

| Kind | Proposed |
|---|---|
| Capability | Order management (named by 3 features) |
| Features | Place an order online · Cancel an order · Export orders to CSV |
| Business rules | Only administrators may delete an order · An order must have at least one item to be submitted |
| Requirements | Orders must load quickly (2 s for 10,000 orders) · Warehouse staff must see stock levels before they confirm an order · Finance asked for a monthly revenue report |
| Open question | We still need to decide who approves refunds. (in the BRD's "Open questions" section) |

- **Every item carries the exact sentence it came from**, with a link to the source.
- **Open decisions stay questions:** "We still need to decide who approves refunds" is a question, not a requirement.
- **Invented questions are dropped:**
  - In an earlier run, the model asked about "order validation", which neither document mentions.
  - That question was dropped and listed on the source page.
- **Code meets documents:**
  - The BRD feature "Export orders to CSV" is the same node that the scanned endpoint `GET /api/orders/export/csv` implements.
  - That endpoint's summary names the manager role, which comes from the code.

### 4.5 Features from code, qwen2.5:7b

`kbx discover -p features --enrich`, together with summaries: 13 min.

```
✓ discovery.features brownfield calls=10 candidates=14 proposed=8 links=21 rejected=0
```

- **Grouping:** screens, forms and endpoints grouped into user-facing features:
  - Promote a user
  - View user list
  - Reserve inventory
  - View inventory stock
  - Create a new invoice
  - View invoice details
  - View order details
  - Check system health
- **21 links** from code to features, including links to the features that came from the BRD.
- **Each proposal shows its grounding.** Example, "Promote a user":

  > Implemented by: Endpoint PATCH /api/users/:param · Component UsersPage. Evidence: `promote`, `role: "manager"`

### 4.6 Plain-language summaries, qwen2.5:7b

35 summaries, 0 rejected. Examples:

> **DELETE /api/orders/:param:** This endpoint allows the deletion of an order by its ID. It is accessible only to users with the "admin" role. When called, it deletes the specified order from the database and returns a 204 No Content response. The endpoint is part of the Orders module and is used by the OrderDetailPage for managing order deletions.

> **PATCH /api/users/:param:** This endpoint allows updating a specific user by their ID. … The endpoint writes directly to the User entity and is used by the UsersPage. Note that the code does not include additional validation or permission checks.

The second one is the kind of finding the summaries are for: anyone can change any user, including their role.

### 4.7 Checks and critic (verify), qwen2.5:7b, 4 min 54 s

```
✓ checked 60 pages, 75 checks: 47 passed · 3 warnings · 0 failed · 25 notes
  needs-review API-get-api-reports-summary   observed in the running app but not found in the scanned code
  needs-review PAGE-home                     observed in the running app but not found in the scanned code
  needs-review PAGE-reports                  observed in the running app but not found in the scanned code
```

- **What the checks look at:** code links still point at real code; what the crawl saw agrees with the code; and a second pass of the model reads each machine-written summary next to the code.
- **The three flagged pages exist only in the running app.** That is a real question for the team: where is that code?
- **The critic's softer verdicts are now notes, not review flags.**
  - Before this change, the 7b critic sent 23 of 23 summaries to review.
  - Most complaints were wrong, for example "`/api/orders/:param` is not exactly the same as `/api/orders/:id`".
  - Its "partly supported" verdicts are now advisory notes on the page; only "unsupported" sends a page to review.
  - `--strict-critique` brings the old behaviour back, for a stronger critic.

### 4.8 Review queue

`kbx review`:

```
Proposed (20) new or changed behaviour waiting for approval
  RULE-only-administrators-may-delete-an-order, FEAT-export-orders-to-csv, FEAT-promote-a-user, ROLE-customer, …
Needs review (3) flagged by checks, critique or a colleague
  API-get-api-reports-summary, PAGE-home, PAGE-reports
```

Nothing a model proposed is accepted without a person: `kbx review approve|reject <ids>`, or the studio.

### 4.9 Generated documents

The documents are regenerated after every step. There are 7 in `kb/_docs`, plus the KB home page `kb/index.md`:
- BRD
- functional spec
- HLD
- LLD
- WBS
- traceability
- test strategy

From the BRD:

```
Users and roles of the product:
| Administrator | manages users and deletes orders | 💡 proposed |
| Customer | places and cancels orders | 💡 proposed |
| Operations manager | exports orders for finance | 💡 proposed |

## 5. Open questions
- We still need to decide who approves refunds. (from 2026-11-30-planning.vtt)
```

The BRD's "Users and roles" and "Open questions" sections are new in this round.

The test strategy shows 0% test coverage, because nothing proposes acceptance criteria or test cases yet (section 7).

## 5. Bugs found by this testing, and fixed

| Found | Fix |
|---|---|
| Model caches were keyed by provider name only: switching models silently reused the old model's answers | Caches keyed by provider and model |
| Answers changed between runs of the same input (14b intake scored 100%, then 87%) | Temperature 0 and a fixed seed by default (`temperature` setting); a repeat run gives identical proposals |
| Small models loop until the token limit (llama3.2) | The answer is stopped and discarded as soon as it repeats; the step reports it |
| One failed model call could leave a half-updated KB | The step fails and changes nothing; answers that worked are cached, so a rerun only repeats the failed call |
| qwen2.5:3b returns JSON with the `items` key twice; everything was lost | Every list under the key is read; a broken object around a valid list keeps the list |
| Intake missed every person and role (5 of 5 in the BRD) | Prompt asks for roles explicitly; 14b went from 76% to 100% on that test |
| An open decision became a requirement ("Warehouse staff approve refunds") | Deterministic check: an item whose quote is undecided ("still need to decide", "TBD", a question) becomes a question |
| One title proposed as Feature, Requirement and acceptance criterion at once | Merged into one item with all the evidence |
| "Capability: Capability: Order management" titles | Type prefixes stripped |
| The model invented an open question about something no document mentions | Questions must be about the text; others are dropped and listed |
| The same question twice, once with the speaker's name | Speaker labels removed |
| Open questions appeared in no document | BRD section "Open questions" (`questions:` directive) |
| Roles from documents and the interview did not appear in the BRD | BRD section "Users and roles" |
| Rejected pages still appeared in documents | Deprecated pages are left out unless a template asks for them |
| Source documents and the product page got invented summaries ("typically used for closed captions… possibly…") | Not summarised by a model; guessing words reject a summary |
| The critic flagged true statements because it saw ids instead of names | The critic gets relations by name, in both directions; facts it only repeats are not counted as problems |
| The critic's "partly" verdicts flooded the review queue | Advisory by default; `--strict-critique` to change |

All fixes have automated tests (102 in total, all passing).

## 6. Known issues (not fixed)

- **7b intake is incomplete.**
  - It finds 82% of the answer key.
  - In the end-to-end run it missed the warehouse staff role and the finance team.
  - 14b finds 92%.
- **A link can be wrong.**
  - The model linked "Orders must load quickly" to the feature "Export orders to CSV".
  - It is a proposal, so a reviewer catches it, but no check stops it.
- **Requirement titles are sometimes whole sentences.** Example: "Finance asked for a monthly revenue report in the reports section."
- **Source page status.** When the questions extracted from a source change, the source page moves from "verified" to "changed".
- **Same model for summaries and critic.**
  - The critic is stronger as a different model.
  - On this laptop, qwen2.5:14b as critic adds about 10 minutes.
- **The summaries benchmark is too lenient** (section 3).

## 7. Compared with the original plan

Built and tested in this round:
- code scan;
- runtime crawl;
- document and meeting intake;
- guided interview;
- features from code;
- summaries;
- checks and critic;
- review;
- documents;
- local-only models.

Figma import is built but tested only against a fake API, by decision. The gaps between discovery and a complete spec:

| Planned | Status | Why it matters | Suggested next step |
|---|---|---|---|
| Acceptance criteria and test cases for discovered features | **Missing** | Test strategy shows 0% coverage; QA has nothing to start from | Propose AC from rules and code (validation, roles, status codes); link existing test files to endpoints |
| README and `/docs` as input for existing apps | **Missing** (possible by hand: `kbx intake README.md`) | Most repos explain themselves somewhere | Run intake on repo docs during brownfield discovery, marked as "from the repo" |
| Domain templates for new products (e.g. e-commerce, booking) | **Missing** | Faster start for greenfield | A few starter KBs that the interview can begin from |
| Modernization: as-is vs to-be, difference as backlog | **Partial**: the manifest has `view: to-be` + `baseline`; CR planning compares KBs | The main use case for legacy apps | `kbx plan --from-baseline`: stories from the difference between the to-be KB and the as-is KB |
| Roles that approve changes (CODEOWNERS style) | **Missing**: approval is not tied to roles | Governance for teams | Owners per folder or type in `kb.yaml`, enforced by review and CR approve |
| Meeting recordings (local whisper) | **Built, untested** | Meetings are a main source | Test with a short clip and whisper.cpp |
| Runtime crawl in CI, large repos | **Untested** | Real projects | CI job with Chromium; benchmark on a large open-source app |
| Vue, Angular, GraphQL, .NET, Go; MyBatis entities | **Missing** | Coverage of real stacks | Add extractors when a project needs them |
| Jira, Confluence, Figma, Git hosts, live | **Tested against stubs only** (by decision) | Before first real use | One supervised run per service with a test account |

## 8. Recommendations

1. **Default model:** qwen2.5:7b for everything. With time to spare, or a GPU, use qwen2.5:14b, at least as the critic.
2. **Before calling the spec "ready" on a real project:**
   - review every proposal;
   - answer the open questions in the BRD;
   - look at every page the checks flagged.
   kbx proposes; people decide.
3. **Next work, before writing code:**
   - acceptance criteria and test-case proposals (the largest gap);
   - repo docs as input;
   - a stricter summaries benchmark (per-claim checks against the code);
   - a check that a requirement and its linked feature share a subject.
4. **Then code generation:** a GPU or a stronger local model is needed. On this laptop, 7b fails the spec check and 14b takes almost 2 hours for 3 turns.

## Appendix: how to reproduce

```bash
pnpm install && pnpm build && pnpm test          # 102 tests
ollama pull qwen2.5:7b
node bench/run.mjs --models qwen2.5:7b           # benchmark, results in bench/results/
# end to end on a copy of the sample app:
kbx init && kbx discover                         # code scan + running app
kbx interview                                    # guided questions
kbx intake intake/orders-brd.md intake/2026-11-30-planning.vtt
kbx discover -p features --enrich
kbx verify --critique
kbx review
```
