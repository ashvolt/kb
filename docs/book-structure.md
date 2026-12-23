# The structure of the book

This document sets out what the kbx book holds, for whom, and in what order. It is the design that the next
versions of kbx build towards. It was worked out by two panels of readers who are new to a product, have had no
handover and have no other documentation: a business panel (stakeholder, product owner and business analyst,
who share one common ground) and a developer panel (a new developer, with a senior reviewer and a tester). Each
panel first designed from the ideas agreed so far, then tried to learn the repository's sample app
(`examples/sample-app`) from the book kbx generates today, then critiqued the other panel's design.

## 1. Readers and promises

| Ground | Readers | What they must be able to do from the book alone |
|---|---|---|
| Business | stakeholder, product owner, business analyst | know what the product does and for whom; the capabilities, processes, rules, business objects and screens; what was asked for against what was built; what a change affects; where new work goes; what needs a decision |
| Developer | new developer, reviewer, tester | run it; know the shape of the system; go from a request in business words to the exact screen, region, component, handler, API and table, and back; know what a change breaks and which tests cover it |

The book promises, on every page:

- **Evidence.** Every statement says where it comes from: code (file and line), the running app (walk),
  a recording, a test, a document, or a person. The same legend in both books: *from code only, seen,
  tested, confirmed, stale, in conflict*. A diagram states these in words too, never only by line style.
- **No guessing.** The model (Kiro) names, summarises and proposes; the code checks every proposal. Where
  sources disagree, the book says so as a finding. "No check found in the handler" is never written as
  "anyone may".
- **Honest totals.** A count of zero says so in the first line. "Nothing open" is shown only when the
  completeness table is full.
- **No customer data.** No typed values, no values shown on screen, no screenshots, in any document that is
  shared or exported. Fixed choices from the code (status words, button labels) are allowed.
- **No emoji, no dead links.** A document that has not been written yet is named with the step that writes it.

## 2. One chain, one id, one owner of the words

Everything in both books hangs on one chain:

```
Value stream › Capability › Feature › Variant › Step › Screen › Region › Action
   › Handler › API › Business object › Table
```

A business document reads the chain from the top down to Step and Screen › Region. A developer document reads it
from Step down to Table. Impact reads it from the bottom up.

Each element is one KB page holding its id, its business name and its technical name. Both books print from that
page; neither types a name of its own, and editing a name never changes the id.

| Element | Id | Owner of the wording | Example (sample app) |
|---|---|---|---|
| Value stream | `VS-slug` | product owner | `VS-order-to-cash` |
| Capability | `CAP-slug` | product owner (Kiro proposes) | `CAP-take-orders` "Take orders" |
| Feature | `FEAT-slug` | product owner | `FEAT-cancel-an-order` |
| Variant | `FEAT-slug/variant` | business analyst | `FEAT-view-orders/filtered-by-status` |
| Step | `FEAT-slug/variant/n` | business analyst. Step numbers are stable. The technical process adds sub-steps under them (2.a, 2.b) and never renumbers, so "step 2" means one thing in the BRD, the user guide, the TDD and a pull request | `.../single/2` "Cancel the order" |
| Screen | `PAGE-slug` | name: product owner; route: code | "Order detail", `/orders/:id` |
| Shell | `PAGE-shell` | product owner | "Menu and header" |
| Region | `PAGE-slug#region` | name and owner: product owner (Kiro proposes). Boundary: the code proposes, a recording or the accessibility landmarks confirm, the developer signs. When they disagree the region is shown split, with a question | `PAGE-orders#order-list` |
| Action | `ACT-slug` | the label as fixed in the code (nobody rewords it); the business verb: business analyst | "Cancel order": removes the order for good |
| Condition | `COND-slug` | wording: business analyst; check: code | "Only managers" = `requireRole("manager")` |
| Role | `ROLE-slug` | the key comes from the code; the label from the business analyst | `admin` = "Administrator" |
| Rule | `RULE-slug` | business analyst; where it is enforced: code | "An order needs at least one item" |
| Requirement | `REQ-slug` | the source document, quoted, never reworded | |
| Business object | `ENT-slug` | business analyst (glossary word) | "Order" = `Order` |
| Status | `ENT-slug#field=value` | the value comes from the code; one business label per value. A value that documents use and the code lacks, or the reverse, is a finding, never renamed quietly | `cancelled` = "Cancelled" |
| Lifecycle move | `ENT-slug#from->to` | business analyst; the writing code and its guard from the code | Pending to Paid |
| Message | `MSG-slug` | the text the code shows (no data); "no message shown" is a finding | |
| Part of the product | `UNIT-slug` | business word: product owner; the list of units: code | "Web and order service" = web + order service |
| Finding | `FND-slug` | business rows: business analyst; code-only rows: developer | `FND-cancel-removes-order` |
| Question | `Q-slug` | whoever raised it; answered by the owner of its layer | `Q-should-cancel-keep-the-order` |

Ids are slugs, not running numbers, so they stay the same from one run to the next. In business documents ids
appear only in a last "Reference" column, used to hand a request to a developer.

## 3. Shared rows, separate documents

Where both grounds need the same facts, the facts are kept once (the same rows, the same ids, one sign-off per
row) and **written out as two documents**, one per ground. One document with hidden columns would leak routes,
files and security detail when exported to Confluence, PDF or Word. So:

| Shared rows | Business document | Developer document |
|---|---|---|
| Start here: legend, completeness table | B0 Start here | D0 Start here |
| Business objects, statuses, lifecycles, words | B4 Business objects and words | D5 Words to code (adds code names, tables, values, the writing code of each move) |
| Roles and conditions | B3 People and access | D4 Roles and access checks (adds where each check is, test users) |
| Screen › region › action model | B7 Screen guide | D6 Screen atlas (adds component, handler, API, what it sends, both conditions) |
| Findings register | B9 Asked for and built | D7 Findings (all rows, with evidence lines and the kind of comparison) |
| Impact computation | B10 Changes and new work | D9 Change impact |
| Questions queue | B12 What needs a decision | (the same queue, filtered to the developer's layer, in D0) |

Documents that are not shared: the feature brief and the feature TDD (joined on step ids); the capability brief and
the module handbook (linked through "modules it spans"); health and risk (counts only) and quality (detail, local).

## 4. The business book

| # | Document | One per | First reader |
|---|---|---|---|
| B0 | Start here | product | all |
| B1 | The product on a page | product | stakeholder |
| B2 | Capabilities and features | product | product owner |
| B3 | People and access | product | business analyst |
| B4 | Business objects and words | product | business analyst |
| B5 | Capability brief | capability | all |
| B6 | Feature brief | feature | business analyst |
| B7 | Screen guide | product, one part per screen | product owner |
| B8 | User guides (how-to) | feature | trainers, support |
| B9 | Asked for and built | product | business analyst |
| B10 | Changes and new work | product | product owner |
| B11 | Health and risk | product | stakeholder |
| B12 | What needs a decision | product | business analyst, product owner |
| BA | Capability BRD | a capability under change | product owner, sponsor |

**B0 Start here.** What the book is and when it was last made. Reading paths for each role (day 1, week 1,
month 1). The completeness table (shared with D0): capabilities (named by a person, by the model, or code
candidates), features seen in use, screens walked, regions confirmed, rules linked to a check, findings open,
questions open. The evidence legend. How to hand a request to a developer (quote the step and region ids).

**B1 The product on a page.** What the product is for and for whom. The capability map. Roles. Parts of the
product (from the developer book's units, in business words: "has screens", "used by"; a part nothing uses says
"no screen or other part uses it yet: ask"). Ways in (menu, links in emails, other systems). Three things to know:
the top three open findings.

**B2 Capabilities and features.** The catalogue: capability, purpose, features, each feature's variants and kind.
Code candidates are shown as such when no model or person has named them. "Not placed yet": parts no capability
claims.

**B3 People and access.** Roles, what each can do (role × feature matrix), conditions in words. Column "shown to /
allowed to", because a screen can show a button to everyone that only managers may use.

**B4 Business objects and words.** Each object: meaning, owner, whether it holds personal data, its statuses
(display words) and lifecycle (each move, the feature and role that make it). The glossary. Words that do not
match the code ("Cancel" removes the order) link to their finding.

**B5 Capability brief.** Purpose, SIPOC, journey (features in the order people use them), features and variants,
where it lives (the screens and regions it owns or shares, including cards on hub screens such as a dashboard),
the objects it changes and their lifecycle, rules. No APIs.

**B6 Feature brief.** Before you start (role, conditions, where it starts: menu, dashboard card, email link, search).
The business process (role lanes, the system's checks, objects changed, outcomes in words, never HTTP codes).
Variants. The steps (the only text of each step anywhere). Rules, each with its document source and the
code that enforces it. Where people do it (screen › region › action). Open findings of this feature. Not seen
yet: the paths still to record.

**B7 Screen guide.** First the menu and header, once. Then per screen: its purpose and ways in; a region map
grouped by owner (a hub screen shows each card's owning capability; a mixed list shows an owner per kind of row;
display-only cards are owned by the capability that owns what they show); per region its actions (every control
that changes what is seen or saved: buttons, filters, row links, downloads, menus, drag, toggles), where each
leads, and "shown to / allowed to"; screen states (empty, refused, loading). No screenshots, no routes.

**B8 User guides.** One per feature and variant: numbered steps from the best recording ("From the dashboard card
Documents waiting, open...", "Click Cancel order"), never typed values; the code's steps when nothing was recorded,
said so; what to do when the app says no. Step and action ids travel with each step for the tester (in exports
for QA).

**B9 Asked for and built.** The business view of the findings register: what was asked for or expected, what
the app does, who it affects (customers, staff, reporting, personal data), who decides, the state. Kinds shown
here: asked vs built, rule vs check, what the screen allows vs what the system allows, writes without an access
check. Example rows from the sample app:

| Finding | Asked for | What the app does | Affects | Decides |
|---|---|---|---|---|
| Cancel removes the order | customers cancel until it ships; the order is kept as cancelled | only an administrator can use it; the order is removed for good, shipped or not | customers, reporting | product owner |
| New orders always refused | place an order online | the form has no way to add items; the system refuses every order without items | customers | product owner |
| Anyone can make a manager | (not asked) | no access check found on the change of role | staff access | stakeholder |
| Export shown to all | managers export for finance | everyone sees the button; only managers get the file, which holds customer emails | staff, personal data | business analyst |

**B10 Changes and new work.** Enter a rule, status, region, role, requirement or finding; get what it touches:
features and steps, regions and screens, user guides, rules, findings, tests (counts), and the sign-offs to redo.
Where new work goes, by these rules:

| If the new feature... | it gets |
|---|---|
| has its own main object with a list and a detail | a new screen in the menu |
| is a quick action or a summary | a card on an existing hub screen |
| needs more than about three groups of input, in order | a stepper |
| shows other views of the same object | tabs |
| asks for a short confirmation or edit | a dialog |

Planned against built (the to-be KB against the as-is KB). The pull-request watch: the business steps each
pull request changes, sent to the business analyst's queue.

**B11 Health and risk.** One row per capability: steps seen, steps tested (counts), speed, debt and security counts,
open findings. No evidence means "unknown", never "healthy". Access findings in plain words; technical severity
only on security rows.

**B12 What needs a decision.** One queue of open findings that change a business statement and of questions (from
code only, not seen yet, region boundary unclear): item, kind, why, affects, who decides, answer, date, ask again
when the code under it changes.

**BA Capability BRD.** Kept for a capability under change: the brief plus scope, the planned changes, and the
sign-offs.

What never appears in a business document: routes, file paths, handlers, anchors, API paths, HTTP codes, table
and module names, technical counts, raw code values, commands, "dead"; ids only in the Reference column.

## 5. The developer book

| # | Document | When |
|---|---|---|
| D0 | Start here | day 1 |
| B1, B2 | The product on a page, the catalogue (business documents, read as they are) | day 1 |
| D1 | Run it | day 1 |
| D2 | System map (application TDD) | day 1 |
| D4 | Roles and access checks | day 1 |
| D5 | Words to code | day 1 |
| D6 | Screen atlas | week 1 |
| D7 | Findings | week 1 |
| D8 | Feature TDD, read with the feature brief | per ticket |
| D9 | Change impact | per pull request |
| D10 | Test map | week 1 (tester: day 1) |
| D11 | Module handbook (module TDD) | month 1 |
| D12 | Reference: APIs, data, units (service TDDs) | look-up |
| D13 | Quality: security, debt, speed | month 1 |

**D0 Start here.** The shared completeness table and legend; reading paths for developer and tester; the
questions in the developer's layer; only documents that exist.

**D1 Run it.** Each unit: folder, language, entry point (file:line), port, manifest. Prerequisites (runtimes, the
database a client library implies). Configuration variable names and where they are read, never values. Start
order and "ready when". How a test user gets each role. Test suites and how to run them. **Blocks running**:
imports that do not resolve, units without a manifest.

**D2 System map.** Units and how they connect, from entry points and matched call paths (front end to API to
database; a unit nothing calls says "no caller found in these repositories"). Business parts to units. Folder map,
with where a new screen, region or API goes. Modules (business or platform) and the capabilities they serve.
Cross-cutting checks with coverage ("2 of 13 APIs check access").

**D4 Roles and access checks.** Each role key and label, where it is checked (file:line), the screen condition
against the server condition for each action, writes with no check found.

**D5 Words to code.** The glossary with code names, tables and fields; each status value with its label; each
lifecycle move with the code that writes it, or "no write found in" and the repositories searched; words that do
not match (the screen says Cancel, the code deletes), linked to their finding.

**D6 Screen atlas.** The shell first. Per screen: route as in the code, component file, regions (id, pattern,
owner, component file:line, the API it reads, boundary state: proposed by code, confirmed by recording, signed),
actions (id, label, kind, handler file:line, API, what it sends, where it leads, server requires / screen shows
to, finding).

**D7 Findings.** Every row of the register, with the kind of comparison and the evidence on both sides. Code-only
rows (unresolved imports, writes with no access check) appear here and are counted in the business view.
How rows are found: comparisons of code with code (what the screen sends against what the server requires, the
screen's condition against the server's, rule against guard, the button's word against the operation) are exact
and need no model. Links from a requirement to an action are proposed by Kiro, checked against the code (the action
must reach the object the requirement names) and confirmed by the business analyst.

**D8 Feature TDD.** Goal quoted from the brief. The technical process per variant, its boxes numbered as sub-steps
of the brief's steps. The step table, keyed by step id: step (wording from the brief, not edited), sub-step,
screen › region › action, handler file:line, API, data operation (create, update field to value, delete), table and
columns. APIs, data and states, rules (where enforced, layer, refusal, message source), this feature's findings,
tests per variant and step, not seen yet.

**D9 Change impact.** Enter a file, function, API or table; the same result table as B10: actions, regions,
screens, steps, user-guide steps, rules, findings, tests, sign-offs. New work: the placement rule, plus the target
folder, the APIs that exist, the units involved and any new connection needed. A block for the pull-request
description listing the step ids and findings the diff touches (the same list the business analyst receives).

**D10 Test map.** Suites; scenarios from the code (status and access of each API); screen scenarios for each action
and condition; coverage feature × variant × step; user guides linked as manual scripts.

**D11 Module handbook.** The module's capabilities, lifecycles with moves and guards, rules and where enforced,
outside callers, open findings, debt, security and speed.

**D12 Reference.** APIs with paths as in the code, callers and a "no caller" flag; the data dictionary; a service
TDD per unit.

**D13 Quality.** Security (writes with no check first), debt, speed per step. Only counts per capability reach B11;
the detail stays local.

## 6. The UI model behind B7 and D6

A screen is a route. A region is a functional part of a screen. Every action belongs to exactly one region; every
region has an owner, is shared (an owner per kind of row), or is navigation (the shell). Owners are worked out from
the code, from the bottom up: action to handler to API to feature to capability; a display-only region through the
API it reads to the business object and the capability that owns it. Kiro only names regions.

What is detected (from the code, the accessibility roles of the running app, and recordings):

| Family | Patterns |
|---|---|
| Containers | screen and nested layout, card or panel, master-detail, tabs and segmented controls, view switcher (list, grid, board, calendar), accordion, dialog and confirmation, drawer, popover, menu and row menu, command palette, toast and banner, embedded app |
| Sequences | stepper or wizard, a form across several screens, fields that appear on a condition, save a draft and resume, onboarding checklist, approval chain |
| Collections | table (sort, filter, page), row actions, select many and act, edit in place and toggles that save at once, board with drag between columns (a status change), calendar, tree, faceted search, chart that opens a detail, live feed |
| Ways to act | button, link, drag, shortcut, autosave, upload, download, export, print, share a link, live updates, background and scheduled jobs (no screen; the system lane) |
| Ways in | menu, dashboard card, search, link in an email or notification, shared link, sign-in redirect, another system's call |
| Conditions | role, plan, feature flag, empty state, error and loading, status of the object, small screens |

A variant is the same feature done another way (one or many at once, with or without an optional step, from the
email or from the menu); each is named and recorded separately.

## 7. What today's output gets wrong (found by both panels on the sample app)

| Found | Fix |
|---|---|
| The book says "Nothing open: every capability is approved" when there are no capabilities | honest totals (section 1) |
| Links to documents that were not written (application, module, feature and service TDDs) | link only what exists; name the step that writes the rest |
| Requirement and code are both in the KB but never set side by side (cancel removes the order; the order form can never succeed) | the findings register (B9, D7) |
| Status values in the code are not read, so objects have no states | read status values; lifecycles from the code that writes them |
| Roles and access checks are not in the business documents; a change of role has no check | B3, D4 |
| The system map finds one unit of four and misses the front end's calls to the API | units from entry points; matched call paths |
| The menu repeats on every screen; the status filter and the order row link are missing | the shell once; filters and row links are actions |
| Screen pages embed screenshots, and verification lines use emoji | no screenshots in shared documents; words instead of emoji |
| Nothing says how to run the app | D1 |
| Without a model there are no capabilities, so journey, SIPOC, lifecycle and process views are empty | code candidates for capabilities, shown as such |

## 8. Building it

Built on the branch `book-v2`; the state before is tagged `book-v1`. Each phase is one commit, so it can be reverted alone.

| Phase | What | State |
|---|---|---|
| P0 | Fix section 7: honest totals, links only to what exists, no emoji or screenshots in shared output, status values, the shell and missing actions | done (docs 3.6.0) |
| P1 | The UI model from the code: screens, regions, actions, the pattern families, ways in, conditions | done (docs 3.7.0): `screenModel`, the studio's Screen map |
| P2 | The running app and recordings: a region path for each recorded step, the element-to-code link, region boundaries confirmed | done (docs 3.8.0, record 2.6.0): where each step happened, counts, the app's names for parts, actions only recordings saw, tab and step order, paths |
| P3 | Owners from the code chain; hubs and shared regions; Kiro names regions; ids and owners of wording (section 2) | done (docs 3.9.0, screens 1.0.0): owners and hubs from the code, names by the model (checked), people's renames, owners and confirmations in the studio |
| P4 | The findings register, the questions queue and the impact computation | done (findings 1.0.0, docs 3.10.0): `kbx findings`, `kbx impact`, decisions asked again when the code changes, the studio's Decisions page |
| P5 | The documents of sections 4 and 5, generated from shared rows; studio lenses for each ground | done (docs 3.11.0, studio 1.17.0): `kb/_docs/business/` (B0-B4, B6, B7, B9-B12) and `kb/_docs/developer/` (D0-D2, D4-D7, D9, D10, D12, D13) from one `ground` directive; B5, B8, BA, D8, D11 are the capability page, user guide, capability BRD, feature and module TDDs; the studio's Business book and Developer book. Not yet: planned against built and the pull-request watch in B10 (P6) |
| P6 | Sign-off per layer; verify asks again only when that layer's code changed; the pull-request block | done (docs 3.12.0, findings 1.1.0, verify 2.1.0, studio 1.18.0): `kbx signoff` at the business or code layer, each kept with its own facts; `kbx verify` and `kbx impact` name what to check again per layer; `kbx impact --diff` the block for a pull request; sign-offs in B12, D0 and the studio's Decisions page |
| Later | Portfolio of several products (shared capability list, glossary and objects); greenfield from the to-be KB | |
