# Panel conclusion (third panel: the two core jobs)

The panel was a business lead (chair), a Developer, an Architect/QA lead and a UI/UX designer. It reviewed kbx on branch book-v2 over five rounds against the product owner's two core jobs:

1. **Change loop.** Understand an existing app once, then run every later change request (CR) through the KB: read it, see the impact, write the spec, build, and update the KB so it is good enough for the next CR.
2. **Rebuild.** Use the KB (features, rules, data, screens, APIs) as the source for a new app: KB, then specs, then implementation.

It builds on the second panel's report (in the appendix) and re-orders its build list against these two jobs.

## 1. Verdict per job

**Job 1, change loop: it runs, but the KB does not stay sufficient.** The Developer ran one CR ("an order can be cancelled only before it ships") through `cr new`, submit, approve, work pack, the code change, `map`, verify and `cr accept` on a git copy of the sample.

What worked: code facts flowed back. The new API matched its planned page, the new field arrived, two old findings closed and one true new finding opened.

What broke:
- `map` erased the order lifecycle a person had written and approved, in both trials. This is data loss.
- `cr accept` only changes statuses. The asked text, the acceptance criteria and the to-be never became KB facts.
- The requirement stayed unlinked, and the rule was marked verified with no code tied to it.
- Work items stayed in the backlog.
- Stale neighbours survived: the old DELETE step and the old admin rule.
- `--force` asked for no reason.

The follow-up CR ("show the cancel reason") could not start without reading code. A second trial with the KB and the app in separate repos worked only partly: branches were made in the KB repo only, no app commit was recorded, and accept needed `--force`.

**Job 2, rebuild: possible only by guessing.** The Developer rebuilt "Manage orders" in an empty folder from `kb/` alone. It works, but the KB scored **about 2.5 of 13** on the rebuild checklist, with **18 open questions**: 10 guessed or invented, 5 skipped, 3 answered from one recording.

What was missing:
- for the order: no key, no item structure, no required fields, no initial status and no lifecycle;
- no roles and no login;
- no response or error bodies;
- no screen states and no table columns;
- no integrations;
- a cut-off NFR and no acceptance criteria.

Worst, the rebuild copied a stale fact: the KB says `admin`, the code says `owner`, and nothing warned.

**Neither job is met today. Both become reachable with the 14 builds below. None of them is a research problem.**

## 2. North star

Every change request is read from, and written back to, a KB that is current and good enough for the next one. The same KB is a stack-neutral spec complete enough to rebuild each feature, and a number proves it. Every statement shows its grade (built, seen running, asked, to-be). Only people confirm, and parity tests prove the result.

## 3. Build order

| # | Build | Size | Job | Why here |
|---|---|---|---|---|
| 1 | **A person's values survive a re-map.** `mergeAttrs` merges lists item by item and never replaces a person's value with an empty one. A difference from the code becomes a finding. The lifecycle wipe becomes a regression test. | S | both | Data loss. Every other build writes values people own. *New.* |
| 2 | **Real-data mode, extended** to packs, parity data, test bindings and exports. One secret and canary scan runs before anything leaves the machine, and an egress log keeps each pack's hash. | M | both | One leak ends adoption. **No run on the real app before it.** *Was earlier 1.* |
| 3 | **Currency with an app pin.** `kb/_meta/pin.json` holds the app commit and file hashes. `driftOf`, and `kbx check --current` in CI with no browser. "Facts as of commit X" on every page and pack. | S-M | both | The rebuild copied a stale role. *Was earlier 2, plus the pin.* |
| 4 | **CR template and write-back at accept.** Asked, Acceptance criteria and To be sections. Approve turns each `AC-n` line into a node. `writeBack` has three tiers: automatic, proposed to a person, blocking. `--force --reason`. Sync sees a local merge. | M | 1 | The missing half of the change loop. *Takes in earlier 3 and the CR part of earlier 6.* |
| 5 | **`kbx ready`.** One engine for items 0-13, covering feature scope (`includes`), the rebuild decision per finding, and the score before and after each CR. It replaces `cr ready` and carries the one grade. | M | both | Makes "sufficient" and "complete enough to rebuild" a number. *Takes in earlier 4 and the gate part of earlier 6.* |
| 6 | **Neutral data model and contracts** from the extractors. `attrs.model` holds types, required fields, keys, references, derived values with a formula, and the lifecycle; `attrs.contract` holds each API's contract. Framework facts go to `asBuilt`. OpenAPI 3.1 fixes, plus `model.schema.json`. | L | 2, then 1 | Answers the most trial questions (Q1-Q6, Q8, Q18). *Was earlier 9, moved up.* |
| 7 | **Roles, permissions and rules as conditions.** ROLE nodes from enums and guards, a permission matrix, a kind on each condition (role, state, data, flag), and `built_in` links a person confirms. | M | both | No roles anywhere. *Was earlier 5, narrowed.* |
| 8 | **Screen spec.** The data shown, with labels and formats. States with answers, including "none in code". Part hashes that ask again. "Seen" worded with its outcome. `ui-spec` in the default docs, and `screen.json` in packs. | M | both | Screens could not be rebuilt without guessing. *Was earlier 10.* |
| 9 | **Services, integrations and non-functional needs.** Services with no manifest, calls across services, Integration nodes including Microsoft Entra as identity provider, and NFR targets that `sla` uses. | M | 2, and job 1 impact | Two of three services were missed. *New.* |
| 10 | **Pack v2 and two repos.** A core that is never cut, split along the scope graph to fit Kiro's 30,000-character calls. A "rebuild feature X" pack with no code. Builder proposals in `kb/_proposals`. The same branch in both repos. | M | both | Banks keep the KB in its own repo. *The pack part of earlier 11.* |
| 11 | **Parity and acceptance tests.** `PT-*.yaml` in KB words, model-free `planFromScreen`, bindings by accessible role and name or `data-part`, `verify --parity --old --new`, and `[AC-x]` linking. | L | both | Tests are the only proof of either job. *The test part of earlier 11.* |
| 12 | **Two-KB rebuild.** The old KB as a pinned, read-only baseline, and a to-be KB with `replaces`. Matching by `data-part`, then route, then name. "Deliberate difference" records, a Rebuild progress page, a design-system mapping, and a hand-built component check. | M | 2 | The rebuild workflow itself. *Was earlier 12; natural-key matching already works for APIs.* |
| 13 | **Intake fidelity.** Quote relevance, titles not cut, open decisions kept. | S-M | both | The wrong quote sat on the feature. *Was earlier 8.* |
| 14 | **Identity.** People mapped to Entra logins, and verified sign-off. | M | 1 | For audit; not on either job's critical path. *Was earlier 7, moved down.* |

After these, in order:
1. `kbx metrics` (collect its history from build 5 onward);
2. "What kbx could not read";
3. `kbx cost`;
4. the book trees in Confluence, Word and PDF;
5. the portfolio.

## 4. Decisions

**Change requests and write-back**
- The CR page is the spec. The feature brief describes the as-is and gains "What was asked" and "Changes made".
- A person's value always survives a re-map. Where the code differs, both are kept and a finding is raised.
- Write-back has three tiers: automatic (sourced from the CR and its commit), proposed to a person, and blocking.
- Readiness that falls on a node the CR changed blocks accept; it can be forced with a reason. A fall on a neighbour only warns. Drift and privacy can never be forced.
- The builder never edits `kb/`. It writes proposals, which are decided at write-back.

**Readiness and decisions**
- One checklist engine serves rebuild readiness, CR readiness and sufficiency after a CR.
- Ready item 0 is a confirmed feature scope: kbx proposes it, the product owner confirms.
- Every finding gets a rebuild decision (`fix`, `keep` or `drop`). The business analyst decides, or the product owner for business rows. The parity outcome follows from it.
- Roles: the product owner confirms names and meanings; the module owner confirms which guard maps to which role.

**Spec content**
- Data model and contracts are stack-neutral. Framework words appear only in the developer book's As built appendix.
- Derived values carry a formula and its source.
- Screen states are answered built, seen running, none in code, or to-be.
- "Seen" names its outcome: done, refused or blocked.

**Rebuild and tests**
- Each screen is rebuilt as-is, redesigned or dropped, with a parity map.
- The accessibility names and `data-part` are the test contract.
- Parity plans are written without a model. Model-written journeys stay proposed.
- A CR uses one KB. A rebuild uses two: a pinned old baseline and a to-be KB. At cutover the new KB becomes job 1's KB.
- A rebuild pack carries no code. A CR pack's spec core is never cut.

**Login, performance and setup**
- The KB may hold login scope, role and claim names. It never holds tokens, secrets, tenant or client ids, or group GUIDs.
- A missing NFR target blocks. A measured breach only warns, because measurement is local.
- Two repos will be supported. Until then, the guide says plainly "KB inside the app repo".
- Trials and CI use `discover -p static services`, never `map`: `map` starts the runtime plugin and a browser.

## 5. kbx defects found (fix first)

**Change flow**
- `packages/spec/src/reconcile.ts` `mergeInto` (~L226): `Object.assign` replaces `states` and wipes approved transitions, under both `map` and `discover`.
- `packages/flow/src/flow.ts` `acceptCr` (~L344-370): writes nothing back, and `--force` takes no reason.
- Sync ignores a local merge.
- The `cr approve` plan ignores the CR's acceptance-criteria section, and calls a frontend action change "documentation only".
- `packages/planner/src/pack.ts`: no code for an added endpoint, no roles or error shapes, and no "facts as of".

**Findings and access**
- `packages/docs/src/findings.ts` L225, L256: a state condition (`canCancel`) is read as a role.
- `order.save()` is not seen as a write, while the `writes` edge is kept.

**Services and data model**
- `packages/discovery/src/services/plugin.ts`: a service is found only with a manifest, so billing and inventory are missed. The frontend is called a library, and calls across services are not found.
- The extractors drop required fields, keys and foreign keys: `javascript.ts` ~L1617 (Mongoose), `python.ts` ~L114, `java.ts` ~L21. `states.ts` sees enum sets only.

**OpenAPI and screens**
- `openapi.ts`:
  - `items` is typed as a string;
  - dates use the date format instead of date-time;
  - no response bodies;
  - enums are dropped;
  - raw code appears in `x-kbx-access`.
- `packages/docs/src/screen.ts`:
  - L233-243 and L296: "seen" counts a step without its outcome;
  - the detail screen drops the fields it shows.
- `ui-spec` is missing from the default docs set.

**Intake, status and detection**
- Intake attached the revenue-report quote to "Manage orders", and cut the NFR title at 60 characters.
- `status` says "documents are up to date", and the admin/owner drift stays silent.
- Entra is not detected: no `msal`, only `@azure` as "Azure".
- The `baseline` field in `manifest.ts` is never read.
- `kbx sla` ignores the NFR and uses 1000 ms.

## 6. Open questions for the product owner

**New:**
1. Which job comes first on the real app? For a rebuild, which module first?
2. What login does the rebuilt app use: the same Entra app registration, or a new one?
3. What is the target stack and design system for the new app? This sets the signed mapping table.
4. Should a rebuild fix known defects by default, unless someone decides to keep them?
5. Who owns links between services, such as `Invoice.order_id` and stock reservation?
6. One repo or two for the real app's KB?

**Still standing from the second panel:**
- Who signs, by name, and does business sign-off need the Microsoft login? (earlier 2)
- Is any raw capture allowed? (earlier 3)
- May agents that send data off the machine be used? This now covers rebuild packs too. (earlier 4)
- Do 90 days of runtime evidence and an 8-hour login fit? (earlier 5)
- Should Confluence comments be pulled back, or stay read-only? (earlier 6)

Earlier question 1 (existing app or greenfield) is replaced by new question 1.

## 7. Measures

**Job 1 works when:**
- Files changed that were not in the pack, counted per CR, fall toward zero. This is the real sufficiency measure.
- The readiness score never falls on nodes a CR changed.
- `kbx check --current` is green on main.
- Fewer defects escape after accept.
- The median time from open to ready falls.
- The next CR starts without anyone reading code.

**Job 2 works when:**
- Each feature in scope reaches 13 of 13 on `kbx ready` before the build.
- A repeat of the rebuild trial records zero guesses. Today it records 10 guessed and 5 skipped.
- Parity tests pass, and every difference is covered by a decision.
- The rebuild spec holds no framework words.
- `openapi.json` and `model.schema.json` validate.
- `kbx ready --ci` is green.

**Safety:** zero real values in the egress log, packs, exports and `kb/`, and every canary hit caught.

**Regression tests that must never fail:** the lifecycle wipe (build 1) and the admin/owner drift (build 3).

## Appendix: second and first panels

## Review panel: can a team write development specs from the KB alone?

Two panels reviewed kbx (branch book-v2). The second was a discussion, chaired by a business lead, between a Developer, an Architect/QA lead and a UI/UX designer, over five rounds: [the transcript](review-discussion.md). Its conclusion comes first; the first panel's report follows as an appendix.

### Panel conclusion

#### 1. Verdict

**Not today; all four seats agree.** kbx describes the app as built well: screens, parts, actions, APIs, access, findings and impact, with evidence and honest totals. It cannot yet carry a change safely:

- a requirement edit the analyst makes is dropped as "no spec changes";
- the context pack gives an agent `admin` from the KB and `owner` from the code, with no warning;
- a feature sign-off covers no code;
- a changed role check goes unnoticed.

**A team can write development specs from the KB alone when four things hold:**

1. The KB says when it is behind the code.
2. Every rule a spec relies on is tied to code by a person.
3. The to-be is structured and graded: what was asked, the criteria, the contract, the screens and their states.
4. A readiness gate scoped to the change stops unready work, and the real app's data stays on the machine.

#### 2. North star

A team can write a development spec, for a change or a new build, from the KB alone. The spec is complete enough to build, true to today's code, and signed by the people who own it. Where the KB cannot back a statement, it says so.

Added rule: **nothing kbx writes counts as confirmed; only people confirm.** That covers links, wording, screen parts, upgrades and Figma imports.

#### 3. Build order

| # | Build | Size | Serves | Implements |
|---|---|---|---|---|
| 1 | **Real-data safeguards**, as a `data: "real"` mode: raw capture off; manual recordings block writes; saved logins outside the repo, expiring after 8 hours; a warning for a synced folder; an egress log; a canary check on everything outgoing; placeholder-only wireframes | M | everyone on the real app | T9. Ships before the first run on the real app. |
| 2 | **Currency**: file prints at map; one `driftOf`; `status` as Current / Complete / Confirmed; `kbx map --check` as the day-one CI check; runtime claims expire | S–M | Architect, everyone | T5 |
| 3 | **People's to-be text counts**: a human `## To be` section the diff counts and intake never overwrites; edits inside generated blocks are moved there with a warning; `kbx upgrade` for existing KBs | S | business analyst, Developer | T2, N8 |
| 4 | **One grade everywhere**: `gradeOf` (built / seen running / asked only / to-be; staleness as a modifier) and "Facts as of commit X" on every page, export and pack | S | business readers | N4 |
| 5 | **Asked against built**: `built_in` links (kbx proposes without a model; the target's developer confirms); findings for a rule that differs from its check, a condition with no guard, and a rule that holds; sign-off scope includes linked APIs; "Tied to the code: n of m" | M | business analyst, Architect | T1 |
| 6 | **The CR is the spec page**: sections Asked, Scope, Acceptance criteria, Contract, Screens, Impact, Open questions and Ready; a `cr ready` gate scoped to the CR's impact; acceptance criteria that plan work; in the studio, a Change this form, a readiness card and "who still has to sign" | M | product owner, business analyst, Developer | T2, N1, T6 |
| 7 | **Identity**: `kb/_people/people.yaml` mapped to the Microsoft (Entra) login and git emails; CODEOWNERS and owners mapped to people; a verified method for business sign-off and force | M | product owner, audit | N5 |
| 8 | **Intake fidelity**: source spans and speakers; relevance and wording checks; open decisions kept; a confirm screen; an interview driven by readiness gaps; `cr new --from REQ` | S–M | business analyst | T7 |
| 9 | **Contracts**: one `attrs.contract` with a source per field; bodies, errors, required fields, types, status values and the initial state taken from code; recorded shapes; a conflict row and a contract-vs-built finding; correct OpenAPI | M | Developer | T4 |
| 10 | **UI to-be**: screen edits tied to a CR; an As built / With this change toggle; a list of states (which ones apply depends on the kind of part, each answered in one click); a generated SVG wireframe for people, and an outline plus JSON for agents | M–L | UI/UX, Developer | T3 |
| 11 | **Closing the loop**: pack v2 (the spec core is never cut; STOP on drift; a `## Omitted` list; a 40k budget); `[AC-x]` test linking; `verify --cr --tests`; accept needs a passing linked test for each criterion | L | Developer, Architect | T8, N6, N7 |
| 12 | **Natural-key reconcile**: a to-be node is matched by method and path, by route, or by name; the discovered id becomes an alias, and the node moves from to-be to built | S–M | greenfield teams | R3-D. Moves up to third if the first real project is greenfield. |

Then, in this order:
- a "What kbx could not read" page, and `kbx cost`;
- `kbx metrics` (start it early, for a baseline);
- the book trees in Confluence, Word and PDF, with comments pulled back;
- the component catalogue and a check for hand-built components;
- links between services, then between repositories;
- the portfolio KB.

#### 4. Decisions taken

- **The CR page is the spec.** The feature brief stays the as-is and gains "What was asked" and "Changes in progress".
- **Sign-off and readiness are separate acts.** A signature is never blocked, only shown honestly ("signed; 2 of 2 rules not tied"); the gate is `cr ready`.
  *Reason:* owners must always be able to say "this is true". Building on something incomplete is what costs money.
- **The gate is scoped to the CR's impact.** These block while undecided: a rule that differs from its check, a condition with no guard, a contract that differs from the build, drift, and changed rules not tied to code. Everything else warns. "Accepted: not in this CR" is one audited click.
  *Reason:* blocking on every finding would stop every CR on a large app.
- **Drift and privacy blocks can never be forced.** Other blocks can be forced, by the product owner for business blocks and the module owner for code blocks, each with a reason everyone can see.
  *Reason:* re-mapping is cheap; building on stale facts, or a leak, is the most expensive mistake.
- **Who signs what:**
  - the product owner signs the business layer;
  - the module owner (CODEOWNERS) signs the code layer;
  - the screen owner signs screen parts;
  - the business analyst decides findings.
- **One link name, `built_in`;** `guarded_by` folds into it.
- **Which source wins:**
  - code is the truth for the as-is;
  - recordings fill gaps, and are dated;
  - people's corrections need a reason and are rechecked at every map;
  - the to-be people write is never overridden, and is compared after the build;
  - a conflict between sources is always a finding.
- **Wireframes are generated from the screen model.** Figma and whiteboards only propose edits, which the screen owner confirms.
  *Reason:* every source that writes straight into the model is one more way for a sign-off to cover unchecked things.
- **Agents build from structured data** (an outline plus JSON); the SVG is for people.
- **The roadmap lives on main** as graded to-be nodes, shown only under "Changes in progress" and "Roadmap".
- **Confluence is a window and a comment box;** all changes are made in the KB.
- **Masks keep the shape of a value** (its format, counts); code literals are allowlisted.
- **Greenfield and change work are one process, with one gate.**

#### 5. Open questions for the product owner

1. Is the first real project an existing app or a greenfield one? The answer decides whether natural-key reconcile is build 12 or build 3.
2. Who signs, by name: the product owners, module owners and screen owners? Does business sign-off need the Microsoft login, or is a signed git commit enough?
3. On the real-data copy, is any raw capture allowed at all, even kept locally for 7 days?
4. May a coding agent that sends code off the machine be used on the real app, or only Kiro?
5. Are 90 days of runtime evidence and an 8-hour login right for your app and your Microsoft login policy?
6. Should Confluence comments be pulled back into the KB, or should Confluence stay read-only?

#### 6. Measures

`kbx metrics` reports these per CR and per month, from git history and KB events:

- **Trust:**
  - rules tied to the code (n of m);
  - parts confirmed;
  - the share of statements built against asked only;
  - sign-offs still true;
  - `map --check` green on main.
- **Defects caught before the build** against defects that escaped after accept. The headline figure is the share caught.
- **Spec rework:** changes after approve, falls back from ready, and failures caused by the spec.
- **Speed:**
  - time to the first ready CR;
  - the median time from open to ready;
  - the median time from ready to accept.
- **Safety:** canary hits caught, and zero real values in the egress log, exports or `kb/`.

**It worked when** a product owner fills a CR from the KB alone and passes `cr ready` without reading code; a coding agent builds it with a passing linked test for every criterion; and the next month's escaped-defect count shows nothing missed.

---

### Appendix: first panel


Three independent reviewers looked at kbx (branch book-v2, commit f8f0524). Each worked on their own copy of the
sample app, with no model, no browser and no outside service. They asked the same question from three seats:

| Reviewer | Seat | Their question |
|---|---|---|
| 1 | Developer | Can I build or change a feature from the KB without reading the code? |
| 2 | Business analyst / product owner | Can I write a new feature or a change on top of what exists, and get it signed? |
| 3 | Architect / QA lead | Can a team trust a spec built on the KB: accurate, traceable, kept current, safe? |

#### Conclusion

**Not yet, from all three.** kbx is strong at finding what exists and where it contradicts itself. It maps
screen › part › action › API › check › data with file and line, and its findings register (code against code,
no model) caught real defects that no other source would give:

- Cancel order deletes the order for good.
- Export CSV is shown to everyone but allowed only to one role.
- The create form always sends no items.
- `PATCH /api/users/:id` has no access check.

Sign-offs that ask again when the facts under them change were rated the strongest feature. Change impact was
rated very useful.

Three things stop a spec built from the KB from being complete and safe:

1. **What people asked for is never checked against what the code does.** Requirements and rules sit next to
   the code with no link to it. Examples:
   - "Only administrators may delete an order" against a check for another role.
   - "Cancel an order as long as it has not shipped" against a delete with no status check.

   Neither raises a finding, `verify` says 0 failed, and a feature signed on those facts stays signed. All
   three reviewers named this first or second.
2. **Facts go stale without anyone seeing it.** A route deleted from the code stays documented as live,
   because an old recording still claims it. A changed role check stays wrong in the access table, the test
   map and the findings until someone reruns discovery. `status` says "up to date" throughout.
3. **There is no structured place to write the to-be.** The KB is missing three things:
   - acceptance criteria;
   - request and response contracts;
   - a "change this" form.

   A new or changed feature ends up as free text, or as YAML a business analyst will not edit. The feature
   brief, the business analyst's spec page, lists neither the requirements linked to it nor any criteria.

#### What all three found strong

- **Findings register** (`kbx findings`): code against code, no model, business words, an owner per finding.
- **Access table**: shown to against allowed to, with the server check and its line.
- **Screen guide and atlas**: parts, actions, where each leads, seen counts and variants from recordings.
- **Sign-off per layer**: stores its facts and asks again with "now … was …" when they change.
- **Change impact** (`impact <id>`, `--diff`, `--pr`): screens, parts, actions, steps, rules, findings and
  sign-offs to check again, and missing tests.
- **Honest about evidence**: every doc opens with how much is confirmed against draft. "Not known" is said,
  not made up.
- **`understand`**: every claim must quote the code on the lines it cites.
- **Privacy in the KB**: masked values, no screenshots in shared docs, no customer email found under `kb/`.
- **Context pack for coding agents** (`packages/planner/src/pack.ts`): spec nodes, before and after, the code,
  and "propose a KB change instead of guessing".

#### Gaps, merged and ranked

| # | Gap | Raised by | Severity |
|---|---|---|---|
| 1 | Requirements and rules not linked to code; no "asked against built" finding for a written rule or condition; sign-offs not tied to the code facts of linked APIs | all three | must |
| 2 | Stale facts: a removed route stays live (an old runtime claim keeps it); a changed code fact stays wrong in derived rows; drift found only by rerunning discovery | 1, 3 | must |
| 3 | API contracts: no response bodies or error responses; request body incomplete (fields the client sends, required fields); wrong OpenAPI types | 1, 3 | must |
| 4 | No structured to-be: acceptance criteria (Given/When/Then), a contract for new or changed APIs, a studio "Change this / New feature" form that opens a change request with the impact filled in | 1, 2 | must |
| 5 | Feature brief is not a spec page: no "what was asked", criteria, scope or open questions; it ignores a recorded flow ("no screen") | 2 | must |
| 6 | Intake fidelity: a quote attached to the wrong feature, an invented summary (then signed), an open decision ("who approves refunds") lost, the problem and goal not captured | 2, 3 | should |
| 7 | Data model detail: required fields, keys, item types, table names, links across services (`Invoice.order_id`), initial states and moves | 1 | should |
| 8 | Services with no manifest invisible (Express, FastAPI, Spring); no ports; no links between services | 1 | should |
| 9 | No export of the business and developer books (Word, PDF, Confluence tree); `export book` takes the old narrative | 2 | should |
| 10 | New code arrives silently (new draft outside the review queue); `impact --diff` works by file, not by changed function | 3 | should |
| 11 | Scan limits not marked (call graph cut at 60 functions and depth 8, crawl at 60 pages), so a deep check can show as "no access check" | 3 | should |
| 12 | Privacy of local raw files and safety: real values unmasked in `raw/details.json`, customer rows visible in trace and video, a manual recording sent a real DELETE | 3 | should |
| 13 | Studio for reviewers: no comments, no reviewer list, no "who still has to sign", no upload for intake | 2 | should |
| 14 | Context pack leaves out open findings, access rows, impact and existing tests | 1 | should |
| 15 | Tests: every row "no test"; "no test" not a blocking gap for a feature marked ready | 3 | nice |
| 16 | Greenfield (to-be KB) path; scale benchmark on a large app; a stronger critic for permission and rule claims | 2, 3 | nice |

#### Wrong or misleading output (quick fixes)

**Readiness wording**
- `status` says "book: documents are up to date" while most items are draft and the old `book.md` is all TBD.
  "Up to date" reads as "ready".
- `verify` prints "0 failed" with a green tick, but it never compares what was asked with what was built.

**Sign-offs**
- `kbx signoff` prints "3", then lists 2 rows with no layer column (the code layer is hidden).
- Business sign-off facts show code-style text: "system behind no action: no check", "Region PAGE-orders#…".

**Business pages**
- CLI commands appear in business-facing docs (`kbx docs`, `kbx review`, "run `kbx book`").
- The business impact view lists a finding that is meant for developers only.
- "Belongs to: not known yet… group the code into features first" asks a business reader to do a developer task.
- A requirement title is cut off at 60 characters: "…for up to 10,0".

**Recorded flows**
- A recorded flow page keeps raw steps (`select #status`, `click "#"`), and its diagram has an empty label.
  The screen guide was fixed in f8f0524; the flow page was not.

**API and OpenAPI**
- Path parameters show as `:param` in titles.
- OpenAPI types are wrong: `items` is given as a string, `invoice_id` as a string (the code says int), and
  `createdAt` as a date instead of date-time. Status values are not emitted.
- The test map says "Must be sent: nothing checked" for a route that returns 404.

**Developer pages**
- The developer system page says "No module yet" while 6 modules exist. This was fixed in f8f0524: it now says
  there is no diagram because nothing is linked.
- `frontend` is called a "library", yet the same page says people call it.
- `words.md` says "Table not named in the code" next to `__tablename__ = "invoices"`.
- Entity evidence points at the `model(...)` line, not the schema lines.
- `review` lists a never-verified page under "verified pages whose code moved".

#### Proposed order of work

1. **Asked against built.**
   - Links from REQ and RULE to API and action, proposed without a model (role names, messages, entity
     operations, action words) and confirmed by a person in the studio.
   - New finding kinds: rule against check, and requirement condition with no guard.
   - Feature sign-off facts include the code facts of linked APIs.
   - The feature brief shows "what was asked" and where it is built.
2. **Never stale silently.**
   - A static withdrawal marks the page removed even if an old recording claims it, and runtime evidence has a
     date and expires.
   - `status` and `verify` hash the files cited in evidence and say "code changed since last map".
   - Derived rows (access, tests, findings) carry the warning.
   - A CI check fails when the KB is behind the code.
3. **Contracts.**
   - Responses from the code (the entity returned, 401 or 403 from an auth check, 404 from the handler) and from
     recordings (shapes and statuses).
   - A complete request body (server checks, required fields, the payload the client sends).
   - Correct OpenAPI types and status values.
   - The data model details from gap 7.
4. **The spec page and the to-be.**
   - The feature brief as a spec: asked, criteria, scope, open questions, impact.
   - A hand-written `contract` and Given/When/Then criteria, required before a change request is approved.
   - The studio "Change this / New feature" form.
   - `verify` checks the built code against the contract.
5. **Quick fixes**: the list above (wording, counts, types, labels), in one pass.
6. **Then**, in this order:
   - intake fidelity checks;
   - business and developer book export;
   - findings, access and tests in the context pack;
   - services without a manifest;
   - safe defaults for raw files on real-data copies;
   - scan-limit marks;
   - studio comments and "who still has to sign".

#### Notes on the review

- The reviewers ran 3 to 4 minutes each, not 30: the sample app is small and they covered it.
- No reviewer could try anything that needs a model:
  - summaries, `book`, `understand`, critique;
  - the change request and context pack flow (the sample is not a git repository; reviewer 3 made one in their
    copy for `impact --diff` only).
- The sample's code already differed from its KB (a role check changed and not rediscovered). The reviewers
  used that to test drift, and it is the reason for gap 2.
