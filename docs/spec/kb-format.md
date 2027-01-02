# KB Format Specification

**Version:** 0.1.6 (draft) · **Status:** reference implementation in `@kbx/spec`

This document is the contract between every kbx module (discovery, studio, docs, planner, flow, agent) and any third-party tool. A module that reads and writes a KB according to this spec works with every other module, so each one can be used independently.

The spec covers six things:

1. [The KB root](#1-kb-root): folder layout and manifest
2. [Nodes](#2-nodes): one Markdown file per node, with frontmatter (graph) and body (document)
3. [Ontology](#3-ontology): node types, edge types and granularity rules
4. [Lifecycle](#4-lifecycle): the truth status of nodes and the state of work items
5. [Ownership](#5-ownership-and-reconciliation): how generated and human content coexist
6. [Composed documents](#6-composed-documents): templates that turn the graph into HLD, BRD, WBS and other documents

Key words MUST, SHOULD and MAY follow RFC 2119.

---

## 1. KB root

A KB root is a folder, normally `kb/` in the application repository, committed to git.

```
kb/
  kb.yaml                     manifest (required)
  index.md                    generated landing page
  business/
    products/ stakeholders/ capabilities/ modules/ glossary/
  requirements/
  functional/
    features/ flows/ rules/ roles/ personas/ acceptance/
  ux/
    pages/ components/
  api/
  data/
    entities/ events/
  integrations/
  architecture/
    services/ adr/ diagrams/
  quality/
    tests/ gates/ nfr/ security/
  ops/
    environments/ pipelines/ config/
  delivery/
    epics/ stories/ tasks/ bugs/ crs/ releases/ sprints/
  sources/                    BRDs, meeting transcripts and other inputs the KB cites
  _docs/                      generated composed documents (do not edit)
  _templates/                 custom composed-document templates (override defaults)
  _assets/                    images, .excalidraw drawings, attachments
    sources/                  original input documents cited by Source nodes (BRDs, transcripts)
    diagrams/                 whiteboards: <DGM-id>.excalidraw + <DGM-id>.svg export
    images/                   images pasted into pages
    <producer id>/            artefacts a producer writes (e.g. discovery.runtime/screenshots/)
  _meta/                      provenance ledgers (committed, machine-written)
  _parts/                     parts of pages: nodes shown inside their page (§1.3)
    interactions/ forms/
```

Rules:

- Every `*.md` file outside the reserved folders (names starting with `_`) and other than `index.md` is a **node**, and so is every `*.md` file under `_parts/` (§1.3).
- Implementations MUST locate nodes by `id`, not by path. The folders above are where tools SHOULD write new nodes. Humans MAY move files.
- Paths use forward slashes. Files are UTF-8 with LF line endings.

### 1.3 Parts (since 0.1.4)

Some node types describe a piece of another page rather than something a reader looks up on its own: **Interaction** (one user action on an element) and **Form**. They are parts: full nodes in the graph (edges, evidence, status, traceability), stored under `_parts/<type>/`, and shown inside the page they are `part_of` (a component or a screen) instead of as pages of their own. Tools list and publish pages, not parts; a link to a part opens its parent page.

A KB written before 0.1.4 keeps parts in `ux/interactions/` and `ux/forms/`; reconciliation moves them to `_parts/` on the next run, keeping their human-written content. Producers SHOULD NOT write a part that names nothing a user can find (no label, control or test id), calls nothing and shows nothing: that is a fact about the component's code.

### 1.1 Manifest: `kb.yaml`

```yaml
spec: 0.1.0               # KB format version this root conforms to (required)
product: sample-app       # stable product name (required)
view: as-is               # as-is | to-be  (default as-is)
baseline: ../kb           # to-be only: path to the as-is KB this view modernizes
docs:                     # composed documents to generate (default: all built-in)
  - brd
  - functional-spec
  - hld
  - lld
  - wbs
  - traceability
  - test-strategy
  - ui-spec
layouts:                  # documentation trees generated as views over the KB (default: none)
  - sdlc                  # → _sdlc/00-Home … 15-Sample-Project (see §6.2)
```

**Views.** The normal KB is `as-is`: it describes the system as it is. A modernization effort creates a second root with `view: to-be` and a `baseline`. Nodes in a to-be view link to the as-is node they replace or keep through `traces_to` edges. The difference between the two views is the migration backlog.

Ordinary change requests do **not** use a separate view. They are edits to the as-is KB on a git branch, with the affected nodes in status `proposed` (see [§4](#4-lifecycle)).

---

## 2. Nodes

A node is one Markdown file: YAML frontmatter (the graph data) plus a Markdown body (the document).

```markdown
---
id: API-post-api-orders
type: Endpoint
title: POST /api/orders
status: verified
confidence: 0.9
origin: discovery.static
owner: team-orders
tags: [api, express]
attrs:
  method: POST
  path: /api/orders
edges:
  part_of: [MOD-orders]
  writes: [ENT-order]
  satisfies: [REQ-create-order]
evidence:
  code: [backend/src/routes/orders.ts#L18-L21]
  runtime: [crawl/2026-12-05/orders.har#entry-4]
  sources: [SRC-kickoff-meeting#t=00:12:40]
external:
  jira: SHOP-123
updated: 2026-12-05
---

# POST /api/orders

## Summary
<!-- kbx:auto:summary -->
Creates an order. Rejects orders with no items (400).
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
...generated tables, relationships, diagram, evidence...
<!-- /kbx:auto:details -->

## Notes
Free text. Tools never write here.
```

### 2.1 Frontmatter fields

| Field | Required | Type | Meaning |
|---|---|---|---|
| `id` | yes | string | Unique in the KB. Format `PREFIX-kebab-slug`, where PREFIX is the type's prefix ([§3.1](#31-node-types)). Never reused, and never changed once a node is referenced. |
| `type` | yes | enum | Node type ([§3.1](#31-node-types)). |
| `title` | yes | string | Human name. Free to edit. |
| `status` | no (`draft`) | enum | Truth status ([§4.1](#41-truth-status)). |
| `confidence` | no (0.5) | 0–1 | How well the node is supported by evidence. Set by validators, not by hand. |
| `origin` | no (`human`) | string | `human`, or the producer id that created the node (e.g. `discovery.static`). |
| `owner` | no | string | Team or role accountable for this node. Used by approval routing. |
| `tags` | no | string[] | Free labels. |
| `attrs` | no | map | Type-specific structured data ([§3.1](#31-node-types)). |
| `edges` | no | map rel → id[] | Outgoing relationships ([§3.2](#32-edge-types)). |
| `evidence` | no | map | `code` (`path#Lstart-Lend`), `runtime` (crawl artefacts), `sources` (`SRC-id#anchor`). |
| `external` | no | map | Ids in external systems: `jira`, `ado`, `confluence`, `figma`, … |
| `updated` | no | date | Last change by any writer. |

Unknown top-level fields MUST be preserved by every writer. This is how extensions add data.

### 2.2 Body

The body is CommonMark plus GitHub tables, with three extensions:

- **Mermaid** in fenced ```` ```mermaid ```` blocks.
- **Drawings**: a link to an Excalidraw file, `![Context](../../_assets/context.excalidraw)`. Studio renders it inline, and the export converts it to SVG.
- **Node links**: ordinary relative Markdown links to the node file. Tools MAY also accept `[[ID]]` wiki links and rewrite them to relative links on save.

The recommended section order is **Summary** (plain language, for every reader) → **Details** (facts, for specialists) → **Notes** (free text). Readers MUST NOT depend on headings for meaning: all machine-readable data lives in the frontmatter.

---

## 3. Ontology

### 3.1 Node types

Grouped by the documentation set that uses them. "Granularity" says what one node is, so that two people (or two tools) split the system the same way.

**Business** (stakeholders, managers)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Product | PRD | business/products | the whole application | `vision` |
| Stakeholder | STK | business/stakeholders | a person, team or external party with interest in the product | `kind` (person/team/org), `contact` |
| Capability | CAP | business/capabilities | a business ability, stable over years ("Order management") | `level` |
| Area | AREA | business/areas | a group of capabilities (business area), proposed when an application has 10 or more capabilities ("Sales"); a capability is `part_of` it | |
| Module | MOD | business/modules | a functional area of the code, usually one per resource or bounded context | `resource` |
| Term | TERM | business/glossary | one domain word and its definition | `synonyms` |
| Requirement | REQ | requirements | one testable need, stated by the business | `priority` (must/should/could), `kind` (functional/non-functional) |
| Objective | OBJ | business/objectives | one business outcome the product is meant to achieve ("Reduce order processing time") | `goal` (the OKR it serves) |
| Kpi | KPI | business/kpis | one measure of success | `baseline`, `target`, `measuredBy`, `reviewDate` |
| Risk | RISK | business/risks | one thing that may go wrong for the product or the project | `kind` (business/technical), `likelihood`, `impact` (H/M/L), `mitigation` |

**Functional** (BA)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Feature | FEAT | functional/features | a user-visible function that can be switched on or off as a whole | |
| UserFlow | FLOW | functional/flows | one end-to-end path a user takes to reach a goal | `steps` (`n`, `kind` open/click/fill/check/select/submit/see/call, `text`, `page`, `interaction`, `endpoint`, `inferred`, `unmatched`; recorded sessions add `t` ms from start, `ms`, `status`, `failed`, `causedBy`, `shot`, `screen`, `mark`), `source` (playwright/cypress/har/trace/recording), `file`, `role`; recorded sessions add `recordedAt`, `durationMs`, `mode` (manual/auto/test), `background`, `unreached`, `module` |
| BusinessRule | RULE | functional/rules | one rule that can be true or false ("orders need ≥1 item") | `enforcedAt` |
| Role | ROLE | functional/roles | one permission role in the system | |
| Persona | PER | functional/personas | an archetypal user | |
| AcceptanceCriteria | AC | functional/acceptance | one Given/When/Then scenario | `given`, `when`, `then` |

**UX and API** (BA, developers)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Page | PAGE | ux/pages | one route / screen | `route`, `component` |
| Component | CMP | ux/components | one UI component definition | `isPage`, `framework`, `selector`, `inputs`, `outputs`, `template`, `styles` (stylesheet paths; `inline` for styles written in the component) |
| Form | FORM | ux/forms | one form with its fields and validation | `fields` |
| Interaction | ACT | ux/interactions | one user action on one element of a component: a click, a submit, a child component's output event | `component`, `element`, `event`, `handler`, `chain`, `validations`, `reactions` |
| Endpoint | API | api | one method + path | `method`, `path`, `framework`, `handler`, `validation`, `handlerChain`, `dataAccess`, `contract` (`request` {`path`, `query`, `body` {`ref`, `list`, `fields`, `passThrough`}}, `responses` [{`status`, `meaning`, `body`, `seen`}], `access` (role names)) |
| Entity | ENT | data/entities | one persisted data type (a model, a table, or both) | `fields`, `model`, `asBuilt`, `framework`, `table`, `store` |
| Event | EVT | data/events | one message/event type | `channel` |
| Integration | INT | integrations | one external system the app talks to, including its database | `protocol`; for a database `kind: database`, `engine`, `client`, `env` |

**Architecture** (architects, developers)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Service | SVC | architecture/services | one codebase the repo holds (deployable, or a library) | `runtime`, `repoPath`, `role` (web/api/fullstack/worker/function/cli/mobile/library/database), `framework`, `language`, `ports`, `deploy`, `dataStores`, `integrations`, `configKeys` (names only), `callsServices` |
| ADR | ADR | architecture/adr | one architecture decision | `decision`, `state` (proposed/accepted/superseded) |
| Diagram | DGM | architecture/diagrams | one diagram or whiteboard (Mermaid or Excalidraw) | `format` |

**Quality** (SDET, QA)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| TestCase | TC | quality/tests | one automated or manual test | `kind` (unit/api/e2e/manual), `automation` |
| QualityGate | QG | quality/gates | one pass/fail criterion for release | `metric`, `threshold` |
| NFR | NFR | quality/nfr | one measurable non-functional target | `metric`, `target` |
| SecurityControl | SEC | quality/security | one security control | `standard` |

**Ops**

| Type | Prefix | Folder | One node is… |
|---|---|---|---|
| Environment | ENV | ops/environments | one deployment environment |
| Pipeline | PIPE | ops/pipelines | one CI/CD pipeline |
| Config | CFG | ops/config | one configuration item or feature flag |

**Delivery** (managers, delivery heads, whole team)

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Epic | EPIC | delivery/epics | a body of work delivering one capability or feature change | `state` |
| Story | STORY | delivery/stories | one user-valuable increment, finishable in a sprint | `state`, `estimate`, `assignee` |
| Task | TASK | delivery/tasks | one technical step of a story | `state`, `estimate`, `assignee` |
| Bug | BUG | delivery/bugs | one defect: behaviour differs from the spec | `state`, `severity` |
| CR | CR | delivery/crs | one change request (the reason a set of spec edits exists) | `state`, `requestedBy` |
| Release | REL | delivery/releases | one shippable version | `date` |
| Sprint | SPR | delivery/sprints | one iteration | `start`, `end` |

**Provenance**

| Type | Prefix | Folder | One node is… | Key attrs |
|---|---|---|---|---|
| Source | SRC | sources | one input document: BRD, meeting transcript, email, wireframe | `kind`, `file`, `date` |

#### 3.1.1 Interaction attributes

An Interaction is one link of the traceability thread: screen → element → event → handler → UI validation → API → data → what the user sees after. Discovery writes these attributes; each is present only when the code shows it.

| Attribute | Content |
|---|---|
| `component` | the component the element is in |
| `element` | `tag`, and `label` (visible text, `aria-label`, placeholder…) and `control` (form control name) when known |
| `event` | `click`, `submit`, `ngSubmit`, or the name of a child component's output event |
| `handler` | the handler as written (`submit()`, `handleSave`) |
| `chain` | functions the handler runs, in call order, across files (`OrderFormComponent.submit`, `OrderService.create`) |
| `validations` | rules checked before sending: `field`, `rule` (`required`, `email`, `minLength`…), `value`, and the `message` the UI shows when it fails |
| `reactions` | what the user sees after: `kind` (`navigate`, `message`, `emit`), `text` (route, message, output name), `branch` (`success`, `error`) |
| `unresolvedCalls` | API calls the handler makes that match no known endpoint |

Edges: `part_of` its Component (and the Module of the APIs it calls), `calls` the Endpoints it reaches, `navigates_to` the Pages it leads to.

Endpoint `handlerChain` lists the functions the handler goes through (route → controller → service → repository); a bare exported function is named by its file (`orders.controller.create`). `dataAccess` lists the data operations found there (`entity` — a model or a table name, `op` read/write, `call`, `ref`, and the `columns` the statement names). Model calls, SQL strings (`pool.query("INSERT …")`, `` sql`…` `` templates, SQL in module constants) and knex chains count. When `dataAccess` is present, `reads`/`writes` edges come from it instead of from the URL.

Endpoint `validation` lists what the server checks before it acts: `field`, `rule`, `value`, `message`, `status` (when the code shows it), `in` (body, params, query) and `source`: `express-validator`, `joi`, `zod`, `yup`, or `handler` for checks in the handler itself (`if (!email) return res.status(400).json({ error: "…" })`).

#### 3.1.2 Entity and database attributes

An Entity joins every schema that describes it: the ORM model (Mongoose, TypeORM, Sequelize, Prisma…) and the table (SQL `CREATE TABLE` / `ALTER TABLE … ADD COLUMN`, knex `createTable` migrations), matched by table name or singular/plural name. `fields` are columns: `name`, `type`, `required`, `key` (`primary`, `unique`), `references` (`table.column`), `default`, `check`, and `values` (the values an enum-typed field allows, in declared order). `table` is the table name; `store` names the database Integration; `schemaFrom` lists the schema sources when there are several. A table that is queried but declared nowhere in the repository is still an Entity, with `declared: false`. `model` is the same data in stack-neutral words, for a rebuild in any stack: `fields` (each `name`, `type` one of string, text, integer, number, decimal, boolean, date, datetime, time, uuid, id, json, binary, enum, object, list, reference, unknown; `required`, `key`, `ref` (an Entity id, or the name the code gives when the KB has no such Entity), `values`, `maxLength`, `default`, `of` (a list's entries or an object's fields), `derived` `{formula, source}`), `key` (field names), `implicitKey` (the key the store adds, such as `_id`), and `lifecycle` (`field`, `initial`, `states`, `moves` `{from[], to}`) where a person writes it; readers join it with `states`. `asBuilt` keeps the framework and each field's type as the code spells it. Framework words MUST NOT appear in `model`. `states` (written by the services plugin) lists, for each status-like enum field (`status`, `state`, `stage`, `phase`): `field`, `values`, `initial` (its default) and `transitions` (`to`, `from` (states), `by` (the id of the screen or API whose code makes the move), `assumed: true` when the code checks no state first and the move is taken to start from the state declared before the latest one it sets).

The database is an Integration with `kind: database`, `engine` (PostgreSQL, MySQL, SQLite, SQL Server, Oracle, MongoDB, Redis), `client` (the library: `pg`, `knex`, `sequelize`…) and `env`: the **names** of the environment variables the connection is read from. Values are never read or stored. Entities `depends_on` it.

### 3.2 Edge types

An edge is stored **once, on its source node**. Reverse relationships ("used by", "tested by") are computed and never stored.

| Edge | Typical source → target | Meaning |
|---|---|---|
| `part_of` | most → Module/Product/Capability/Area/Epic/Story | containment / hierarchy |
| `realizes` | Feature → Capability | the feature delivers this business ability |
| `satisfies` | Feature/Endpoint/Page/Story → Requirement; Requirement → Objective | fulfils the requirement; the requirement serves the objective |
| `implements` | Endpoint/Component/Page → Feature | is (part of) the implementation of |
| `renders` | Page/Component → Component | UI composition |
| `navigates_to` | Page/Interaction/UserFlow → Page | UI navigation |
| `calls` | Page/Component/Interaction/UserFlow/Service → Endpoint/Integration | runtime call |
| `reads` / `writes` | Endpoint/Service → Entity | data access |
| `emits` / `consumes` | Service/Endpoint → Event | messaging |
| `guarded_by` | Page/Endpoint/Feature → Role/BusinessRule | access or rule enforcement |
| `verifies` | TestCase → AC/Requirement/Feature/UserFlow/Interaction/Endpoint; AcceptanceCriteria → any spec node it checks; Kpi → Objective | test evidence; the criterion checks it; the KPI measures the objective |
| `deployed_to` | Service → Environment | deployment |
| `decided_by` | any → ADR | the decision that shaped it |
| `owned_by` | Capability/Module/Service → Stakeholder | accountability |
| `derived_from` | Epic/Story/Task → CR/Feature/Requirement | why the work item exists |
| `changes` | Epic/Story/Task/CR → any | the spec nodes this work item modifies |
| `scheduled_in` | Epic/Story/Task → Release/Sprint | planning |
| `blocks` | Task/Story → Task/Story | ordering |
| `traces_to` | to-be node → as-is node | modernization mapping |
| `sourced_from` | any → Source | where the knowledge came from |
| `performs` | UserFlow → Interaction; Role/Persona → UserFlow | the actions a journey takes; the journeys a role takes |
| `depends_on` | any → any | generic dependency (use only if nothing above fits) |

A target id with no node is a **dangling edge**. Validators MUST report it. Writers MUST NOT silently drop it, because humans may add the missing node later.

---

## 4. Lifecycle

There are two independent dimensions. Mixing them is the most common modelling error.

### 4.1 Truth status

`status` answers: **"Does this node describe the system correctly?"** It applies to every node.

```
                 (spec-first change)
  proposed ──approve──► approved ──implemented + verified──┐
     ▲                                                     ▼
     │ edit                  ┌──────────────── verified ◄──── draft / needs-review
     │                       │ code changed         ▲              ▲
     └──── (any node) ◄──────┤                      │ re-verified  │ generated by discovery
                             ▼                      │
                          changed ──────────────────┘
                             │ code removed
                             ▼
                           stale        deprecated (proposed removal, approved)
```

| Status | Meaning | Set by |
|---|---|---|
| `draft` | Generated, not yet validated or reviewed | producers |
| `needs-review` | A validator found a problem or low confidence | validators |
| `verified` | Reviewed and matches the running system | validators + human review |
| `changed` | Was `verified`; the code it describes has changed since | reconciliation |
| `stale` | The code it describes no longer exists | reconciliation |
| `proposed` | A spec change not yet approved: describes the system as it *should* be | humans (CR edits), greenfield intake, interview and Figma, feature proposals from code |
| `approved` | Spec change approved, not yet implemented | flow / approvers |
| `deprecated` | Approved for removal | flow / approvers |

**Spec-first rule.** In document-driven development, a node moves `proposed → approved → verified`. Code is written only for `approved` nodes, and a node becomes `verified` only when verification confirms that the code matches it.

### 4.2 Work-item state

`attrs.state` applies only to delivery nodes (Epic, Story, Task, Bug, CR) and answers: **"Where is this work?"**

`backlog → todo → in-progress → in-review → done` (plus `blocked`, `cancelled`)

A Story can be `done` while a node it `changes` is still `approved` (for example, merged but not yet verified). Tools MUST NOT infer one dimension from the other.

### 4.3 Change requests and planned work

These conventions let any tool (the kbx flow, a CI job, a host bot) read and continue a change request.

**CR node.** `status` follows the truth lifecycle (`proposed` while in review, `approved`, then `verified` when accepted). `attrs.state` tracks the work. Other attrs:

| Attr | Set when | Meaning |
|---|---|---|
| `branch`, `base` | opened | the CR branch and the branch it started from |
| `requestedBy` | opened | who asked |
| `submitted` | submitted | hash of the changed nodes' content as reviewers saw it; approval is refused if the spec no longer matches |
| `pr` | submitted | URL of the review (pull/merge request, or a local review file for plain git) |
| `approvedBy`, `approvedAt` | approved | approvers (from the host's reviews or named explicitly) and date |
| `baseRev` | approved | the commit the CR is diffed against from then on; plans and context packs use it |
| `acceptedBy`, `acceptedAt` | accepted | the human who accepted the result |

`edges.changes` lists the spec nodes the CR changes. `external.<host>` (`github`, `gitlab`, `azure`, `bitbucket`, `git`) holds the review id on that host. Work items use the same `pr` and `external` keys for their own reviews.

**Spec changes** are computed from git: the KB at `baseRev` (or the merge base with `base`) against the branch. A change counts when a human-owned part changed: title, owner, tags, attrs, edges, or body text outside auto blocks. Changes only to auto blocks, evidence, confidence or status do not count.

**Planned work items** are generated by the producer `planner.<cr-key>` (one ledger per CR), so re-planning one CR never marks another CR's items stale. New items start with `attrs.state: backlog`. The state is written outside the producer's ledger, so moving a card is never undone by re-planning. Planned items carry the tag `planned`, `derived_from` the CR and the business node, and `changes` edges to the spec nodes. Task `attrs.kind` is `change`, `adapt`, `implement` or `test`.

**Accepting** a CR moves its `approved` nodes to `verified`. Nodes that a machine can check (implementation types, or any node with code or runtime evidence) need a `verification` auto block without failures. Business nodes with no evidence are accepted on the human's review.

### 4.4 Issue-tracker mirrors

Work items (Epic, Story, Task, Bug) MAY be mirrored in issue trackers. A mirror is named (`jira`, `boards`, `linear`, …; not a git-host key from §4.3) and keeps:

- `external.<name>`: the item's key in that tracker;
- `_meta/export/<name>.json`: `{ version: 1, tracker, items: { <id>: { key, id?, url, hash, state, native, syncedAt } } }`, where `hash` is what was last sent and `state` / `native` are the kbx and tracker states at the last sync.

Title and body are owned by the KB and only ever sent to the tracker. `attrs.state` is merged three ways against `state` / `native`: a change on one side is applied to the other; changes on both sides are a conflict that tools MUST NOT resolve silently. `attrs.assignee` is owned by the tracker while a mirror exists.

Pages MAY also be published to a wiki (Confluence). Publishing is one way; the mapping is `_meta/publish/confluence.json`: `{ version: 1, space, pages: { <key>: { id, title, version, hash, url, publishedAt } } }`, keyed by node id, `doc:<name>` for composed documents, `dir:<folder>` for section pages and `root`. `version` is the wiki page version the last publish wrote; a higher version on the wiki means someone edited the page there, and tools MUST NOT overwrite it silently.

---

## 5. Ownership and reconciliation

Many writers touch the same KB: discovery plugins, validators, planners, the studio, and humans. These rules let them coexist without destroying each other's work.

### 5.1 Producers

A **producer** is any tool that generates nodes, identified by a dotted id: `discovery.static`, `discovery.crawler`, `planner`. A producer emits **node drafts** (id, type, title, attrs, edges, evidence, tags, blocks) and hands them to **reconciliation**. Reconciliation is the only way generated content enters the KB.

### 5.2 Field ownership

| Part | Owned by | Rule on reconcile |
|---|---|---|
| `id`, `type` | creator | never changed |
| `title`, `tags` (removals), `owner`, `external`, `status` (except automatic transitions) | humans | kept; producers set them only on creation (tags are unioned) |
| `attrs` | producers | the producer's keys follow the code, merged three ways against the values it wrote last time (kept in the ledger): a value a person changed since stays, a value is never replaced by an empty one, lists of named items (fields by `name`, states by `field`, moves by `from`/`to`, responses by `status`) merge item by item. Where a kept value differs from the code it is listed in `attrs.codeDiffers` and shown as a finding. Keys another producer writes, and other keys, are kept |
| `edges` | shared | `(current − edges this producer wrote last time) ∪ edges this producer emits now` |
| `evidence` | shared | the same formula, per evidence kind |
| auto blocks `<!-- kbx:auto:NAME -->` | producers | content replaced; if a block the producer wrote before is now missing, a human took ownership and the producer skips it |
| everything else in the body | humans | never touched |

The memory of "what this producer wrote last time" is the **provenance ledger** at `_meta/ledger/<producer>.json`. It is committed with the KB so that the rules work the same for everyone who clones the repository.

A **Feature** MAY carry its scope as `attrs.includes` (the ids of the pages it includes), with `attrs.includesConfirmed: true` and `attrs.includesBy` once the product owner confirmed it, and `attrs.none` (any of `relations`, `lifecycle`, `rules`, `screens`, `integrations`, `nfr`) for what a person confirmed the feature has none of. Readiness reads, when present: a field's `key`, `required` and `ref` (the object it points at); a state's `initial`; an API's `contract`; an NFR's `target`. A finding's decision MAY carry `rebuild`: `fix`, `keep` or `drop`, what a new app built from the KB does about it.

The **app pin** at `_meta/pin.json` says which code the facts were read from: `{ kbxPin: 1, commit?, dirty?, files: { <path>: <fingerprint> } }`. `commit` is the application repository's HEAD; `dirty` is true when a cited file differed from it; `files` holds a fingerprint (SHA-1 of the text with LF line ends, first 12 hex digits, or `missing`) of every file a live node cites as code evidence. Tools that read code MUST write it after they reconcile, and MUST NOT put a date in it, so that a rerun on unchanged code leaves it byte-identical. A cited file whose fingerprint differs from the pin is **drift**: documents and packs say which commit their facts are from, and a check of currency reads the code again and compares.

### 5.3 Automatic status transitions

On reconcile, for each node:

- If the producer's content differs from the last run and the status was `verified`, the status becomes **`changed`**.
- If no producer produces the node any more and its `origin` is not `human`, the status becomes **`stale`**. The node is **never deleted** automatically.
- A `stale` node that is produced again returns to the status the producer gives it (default `draft`).
- `proposed`, `approved` and `deprecated` are never changed automatically: they belong to the spec-first flow. One exception: a tool's own guess, `proposed` with the tag `inferred` and the producer as `origin`, that nobody has reviewed yet is **withdrawn** (`stale`) when that producer stops making it, even if other producers link to it; while unreviewed, its `confidence` follows the producer.

### 5.4 Determinism

Producers MUST give the same output for the same input: sorted edge lists, sorted evidence, and stable ids. Re-running a producer on unchanged code MUST leave every file byte-identical. This keeps git diffs meaningful, and **a diff in `kb/` is how change is detected.**

---

## 6. Composed documents

Atomic nodes are the source. **Composed documents** (BRD, functional spec, HLD, LLD, WBS, traceability matrix, test strategy) are views assembled from them.

A template is a Markdown file containing `kbx` fenced blocks. Each block is a directive written in YAML:

````markdown
# High-Level Design: {{product.title}}

## Components
```kbx
diagram: modules
```

## Services
```kbx
table: { type: Service }
columns: [title, summary, edges.calls]
```
````

The renderer replaces each block with Markdown. The output is written to `_docs/<name>.md`, with a header saying it is generated and from which template. Templates in `_templates/<name>.md` override the built-in templates with the same name.

### 6.2 Layouts

A layout is a documentation tree generated over the same graph, for teams that expect a fixed folder structure. The KB itself keeps its one-page-per-thing layout; a layout is only a view, written to `_<name>/` (so it is never read as nodes).

A layout is a folder of files: the built-in `sdlc` layout (00-Home, 01-Business … 15-Sample-Project) ships with the renderer, and a KB may override any file, or define a whole layout, in `_templates/layouts/<name>/`.

- Every `README.md` is a template (directives, `{{…}}` substitution) rendered with links relative to its own folder, and rewritten on every run. A README that contains only a `document: <template>` block renders that composed document in place; for `traceability` the CSV is written next to it.
- Every other file (`Templates/`, `Samples/`) is copied once if absent, and then belongs to people: writers never overwrite it.
- Markdown pages people add to a layout folder are never touched; the folder's README lists them under "Pages in this folder".

In `sdlc`, folders whose content the KB holds are filled from it; their `Templates/` show the KB page to add (frontmatter and sections), not a document to write. Folders only people can write (business case, security, release, operations, governance, standards) say so, with a blank template and a worked sample.

### 6.1 Directives (v0.1)

| Directive | Output |
|---|---|
| `list: <filter>` | Bullet list of linked nodes, each with the first sentence of its summary |
| `table: <filter>` + `columns: [...]` | Table. Columns: `title`, `id`, `type`, `status`, `confidence`, `summary`, `attrs.<key>`, `edges.<rel>`, `in.<rel>`. `only: <column>` keeps the rows where that column has a value |
| `sections: <filter>` + `include: [summary, details]` | One sub-section per node with those parts of its body (used by LLD) |
| `tree: { root: <filter>, rel: part_of }` | Indented hierarchy following the reverse of `rel` (used by WBS, capability map) |
| `diagram: modules \| er \| graph` | Mermaid: module/component view, entity-relationship view, or a filtered graph (`types`, `rels`); `modules` and `er` take `within` |
| `diagram: capabilities` | Capability map: the product, its capabilities and their features (and the features in none) |
| `diagram: usecases` + `within` | Use cases: the roles and personas that perform the features' flows (else a generic user), linked to the features in scope |
| `diagram: screenflow` + `within` | Screen flow: the screens in scope (and the pages that show its components), with the moves between them from `navigates_to` and recorded flow steps, labelled with what was clicked; screens outside the scope dashed |
| `diagram: sequence` + `within` | Sequence: user, the screens in scope that call its APIs, the APIs, the database (entities read and written, with the states a call moves), outside services |
| `diagram: states` + `within` | One state diagram per Entity `states` field; within a scope, only fields its screens and APIs move. Several figures, each captioned `**Entity.field**` |
| `diagram: deployment` | Deployment: the runnable services grouped by platform (`deploy` entries other than Docker), with runtime, ports, image and the libraries they bundle; users, data stores, outside services |
| `matrix: { rows: <filter>, cols: [Type...], via: [step...], depth: n }` | Traceability matrix: one column per type, listing the nodes of that type reachable from the row node (⚠️ when none). A step `rel` follows the edge forwards (source → target); `^rel` follows it backwards. Direction matters: undirected traversal links unrelated items through shared neighbours. |
| `coverage: { type: X, rel: verifies }` | How many X nodes have at least one incoming `rel` edge, listing the uncovered ones |
| `stats` | Node counts by type and status |
| `questions: true` (or a filter) | Open questions recorded on pages (`attrs.openQuestions`, written by document intake on Source pages), each with links to where it came from |
| `control: <document title>` | Document control table: product, generation date, KB size and last change, how settled the content is (confirmed, draft, proposed, waiting for review), where it came from (code, running app, documents, interview, models, people) |
| `scope: true` | In scope: each module with its summary and counts of features, screens, APIs and data; out of scope: rejected or retired features |
| `overview: true` | The product's own summary (its vision, written by people) and the generated `overview` block on the Product page ("what the system does") |
| `features: <filter>` + `level` | One section per feature: description, use case (the generated `usecase` block), what it is built from (screens, APIs with 🔒 where the code checks access, data, business rules, requirements, tests), acceptance criteria and open questions |
| `endpoints: <filter>` + `level` | API details grouped by module: summary, path and query parameters, request body, responses, access checks (`attrs.request`, `attrs.responses`, `attrs.auth`), data read and written, callers, feature, code |
| `dictionary: <filter>` + `level` | Data dictionary: one section per entity with its fields and types, and the APIs that read and write it |
| `thread: <filter>` (default `Interaction`) | The traceability thread, one row per user action and API it calls: screen, action, checked in the UI, API, checked by the server, data (tables and columns), what the user sees after, features and requirements, tests, gaps (API not found, form checks not repeated on the server, no message on failure, no data written, no requirement, no test). Requirements no action reaches follow, marked "nothing implements it" or "no user action traced". When the `traceability` document is generated, the same rows are written to `_docs/traceability.csv` (UTF-8 with BOM, CRLF, node ids included, cells starting with `= + - @` prefixed with `'` so spreadsheets do not run them) |
| `testideas: true` | Test scenarios that follow from the KB: one per status code and access check of each API, and the main and alternative flows of each feature's use case |
| `fill: <key>` + `heading`, `ask`, `from`, `of`, `format` | A section a generator writes on a page ([§6.3](#63-per-node-documents-and-generated-sections)): the page's `doc-<key>` block without its stamp, or the page's own `## <heading>` section when a person wrote it. Empty: "✍️ TBD: not written yet"; a TBD block is shown with the page's owner |
| `changes: this` (or `true`) | "Changes applied": accepted change requests (verified, or with `acceptedAt`) with their tracker key (from `external`, else a `KEY-123` in the title), date accepted, the pages they changed (within the scope for `this`) and their summary |
| `block: <name>` + `of: this \| product` | A generated block of the template's node (or the product page) as it is, without its stamp |
| `facts: this` | The key facts of the template's node as a two-column table: for a Feature its kind, module (and area), capability, parts and the services they run in; for a Module its areas, features by kind, capabilities and services; then the node's other documents |
| `moduledeps: this` | For a Module: the other modules it uses and that use it, and through what (calls to their APIs, data they own that it reads or writes) |
| `docmap: true` | Every per-node document of the manifest, grouped as people look for them: application, services, capabilities, then each module with its features (and their kind) |

**Filters** use these keys: `type` (one or a list), `status`, `tag`, `part_of` (id), `where` (`attrs.key: value`), `within` (an id, or `this` in a per-node template: only nodes in that node's scope, §6.3), `self: false` (leave the `within` node itself out), `top: true` (only modules not part of another module). All keys must match.

**Columns** are a node's `title`, `status`, `confidence`, `summary`, any `attrs.*`, `edges.<rel>` (targets) or `in.<rel>` (sources), and: `docs` (its per-node documents), `area` (the module it is part of), `module` (the top module it belongs to), `kind` (a feature's kind), `service` (the services its code is in).

**Text substitution**: `{{product.title}}`, `{{now}}` and `{{status.legend}}`; in a per-node template also `{{self.title}}`, `{{self.id}}` and `{{self.status}}`.

### 6.3 Per-node documents and generated sections

A template MAY start with YAML front matter:

```yaml
---
each: Capability                 # render once per (non-deprecated) node of this type
out: capabilities/{id}/brd.md    # path under _docs/; must contain {id} (default <template>/{id}.md);
                                 # {module}: the id of the top module the node belongs to (or no-module)
top: true                        # each: Module only: only modules not part of another module
current: true                    # leave stale pages (no longer found in the code) out of the document
---
```

A template without `each` MAY still give `out` (no `{id}`), to place its single document (`application/brd.md`). A part of a template MAY depend on its node: `<!-- kbx:if attrs.kind = access | read -->` … `<!-- kbx:end -->` keeps the part when the field has one of the values (`-` matches a field not set; `!=` inverts); without a node every part is kept.

The renderer then writes one document per node, with that node as `this`. Documents of nodes that are gone, deprecated or moved (a feature now in another module) are removed, if the file still carries the generated header of the same template, and so are the folders they leave empty. Built in: `brd-capability` (one BRD per capability), `cr` (one per change request, `crs/{id}.md`); `tdd` is a single product-level document.

**The document set** (built in, since 0.1.5), grouped by module and leaving stale pages out:

| Template | Writes | For |
|---|---|---|
| `brd-product` | `application/brd.md` | the product on a few pages, and the map of every other document |
| `tdd-application` | `application/tdd.md` | services, modules, data, integrations, cross-cutting design, deployment |
| `tdd-service` | `services/{id}/tdd.md` | one codebase: profile, what it holds, connections |
| `brd-capability` | `capabilities/{id}/brd.md` | one business capability |
| `brd-module`, `tdd-module` | `modules/{id}/brd.md`, `tdd.md` | one top module (`top: true`); its areas are sections of it |
| `brd-feature`, `tdd-feature` | `modules/{module}/features/{id}/brd.md`, `tdd.md` | one feature; the TDD is full for workflow, change and system features (and ones not classified), short for access and read ones |

Diagrams in the set: capability map (product BRD); use cases (capability, module and feature BRDs); screen flow (module and feature BRDs); sequence and states (feature TDD); module areas, scoped ER and states (module TDD); modules (service TDD); deployment (application TDD).

**Scope** (`within`): for a Capability, the node itself, its features (`realizes`, `part_of`), objectives and the KPIs that verify them, risks, requirements (of its features and objectives), rules, NFRs, flows, acceptance criteria and tests, the pages and components that implement its features, the APIs they call and the entities those read and write, the roles and personas that perform its flows, its owners, and every CR that changes any of these. For a CR: the pages it changes, its risks and ADRs, and the work derived from it. For a Product: everything. For a Feature: its parts (`implements`), the components they render (not widgets more than 3 screens render), the APIs they call and the entities those read and write, its forms and actions, rules, requirements, capability, acceptance criteria and tests, the roles of its flows, and its module (area and top module). For a Module: its areas and what is part of them, the features that belong to them (also features found in documents, by where their parts are) with each feature's scope, and the services their code is in. For a Service: the nodes whose first code reference is in its folder (the deepest `repoPath`), the features they implement and their modules, the services it depends on. Otherwise: the node and what is `part_of` or `realizes` it, 3 levels deep.

**Generated sections** (`fill`): a template declares the sections its documents need, so the same file drives generation and rendering. `kbx discover -p docs` reads the fills of the templates in the manifest and writes each one as the auto block `doc-<key>` under `## <heading>` on its page: the template's node (`of: this`) or the product (`of: product`).
- `from: sources`: only from the Source documents and interview answers. Every answer quotes them word for word (quote support ≥ 0.8, as intake), and every number it states is in a quote. What no source states is written `_TBD: …_`, and the question goes to `attrs.docQuestions`.
- `from: kb`: from the pages in the node's scope. `from: code`: from the repository's manifest and config files (dependencies, containers, CI, migrations, config key names; never `.env` values) and the KB.
- Names, paths, numbers and most words of an answer must occur in what it was given; a refused answer gets one repair round, then a TBD note that the next run retries.
- Blocks carry the stamp below; a block a person edited is kept, and a section written by a person without markers is shown as it is.

The same plugin writes the `stack` block (the TDD's technology table) on the Product page from the manifest files, without a model.

Narrative (LLM-written) sections are not directives. They are ordinary auto blocks that a producer fills, so the ownership rules in [§5](#5-ownership-and-reconciliation) apply to them unchanged:
- `usecase` on Feature pages (under `## Use case`) and `overview` on the Product page (under `## What the system does`), written by `kbx discover --enrich`;
- `narrative` on Story pages, written by `kbx work narrate`.

Each starts with a stamp, `<!-- kbx:<block> inputs=<hash> out=<hash> -->`:
- the block is rewritten only when its inputs change;
- a block whose text no longer matches its `out` hash was edited by a person and is never overwritten.

---

## 7. Conformance

A **conforming reader** parses every node with the schema in `@kbx/spec`, reports (and does not abort on) invalid files, and resolves edges by id.

A **conforming writer**:

- preserves unknown fields and human-owned content ([§5.2](#52-field-ownership))
- writes deterministic output ([§5.4](#54-determinism))
- uses reconciliation for generated content
- never deletes a node it did not create

`kbx check` is the reference validator. It reports schema errors, duplicate ids, dangling edges, id prefixes that do not match the type, and work-item state used on non-delivery nodes.

## Changelog

- **0.1.7**: type Area (business areas: groups of capabilities, `part_of` from a Capability). Additive: 0.1.6 KBs stay valid.
- **0.1.6**: diagrams drawn from the KB: `capabilities`, `usecases`, `screenflow`, `sequence`, `states`, `deployment`; `within` for `modules` and `er`; Entity field `values` and Entity `states`. Additive.
- **0.1.5**: the document set grouped by module (§6.3): `out` for single documents, `{module}` in `out`, `top` and `current` in template front matter, `kbx:if` parts; `facts`, `moduledeps` and `docmap` directives; `self` and `top` filters; `module`, `kind` and `service` columns; scopes for Feature, Module and Service. Additive: 0.1.4 KBs stay valid (a `kb.yaml` that lists its documents adds the new ones to get them).
- **0.1.3**: types Objective, Kpi, Risk; `satisfies` Requirement → Objective, `verifies` Kpi → Objective; per-node templates (`each`, `out`), `within` filter, `{{self.*}}`, `fill`, `changes` and `block` directives, generated document sections (§6.3); built-in `brd-capability`, `tdd` and `cr` documents. Additive: 0.1.2 KBs stay valid.
- **0.1.2**: manifest `layouts` and layouts (§6.2); built-in `ui-spec` document and `_docs/openapi.json` with the LLD; Component `styles`; `performs` edge (UserFlow → Interaction, Role/Persona → UserFlow); UserFlow `steps` detail, `source`, `file`, `role`; `verifies` may target UserFlow and Interaction. Additive: 0.1.1 KBs stay valid.
- **0.1.1**: Interaction type (user actions and their threads); Endpoint `handlerChain`, `dataAccess` (with `columns`) and `validation`; Entity `table`, `store`, column details; database Integrations (`kind: database`); Component `framework`, `selector`, `inputs`, `outputs`, `template`. Additive: 0.1.0 KBs stay valid.
- **0.1.0**: initial draft: layout, manifest and views, ontology (37 types, 23 edges), two-dimensional lifecycle, ownership and reconciliation with a committed ledger, composed-document directives.
