# Technical Design: {{product.title}}

```kbx
control: Technical Design Document (TDD)
```

<!-- System TDD: how the web app, backend and database deliver the BRD. Taken from the KB as it is.
     _(drafted)_ = written by `kbx discover -p docs` from the code, the repository's config files and the sources.
     A section marked TBD has nothing to be written from yet. The HLD, LLD, UI specification and openapi.json
     hold the full detail; this document keeps the decisions in one shape. -->

## 1. Traceability

Requirements to screens, APIs, data and tests (the traceability matrix and its CSV have every row).

```kbx
matrix:
  rows: Requirement
  cols: [Feature, Page, Endpoint, Entity, TestCase]
  via: [^satisfies, ^implements, renders, calls, writes, reads, ^verifies]
  depth: 4
empty: "_No requirements yet: see the traceability matrix for features, screens and APIs._"
```

## 2. Technical summary and architecture

_(drafted)_

**What we are building.**
```kbx
fill: tdd-building
heading: What we are building
ask: One or two sentences. What the system is, its main parts (web app, API, database) and what it does.
from: kb
of: product
```

**Key design choices.**
```kbx
fill: tdd-design
heading: Key design choices
ask: The main technical choices visible in the code and config (architecture style, API style, data store, auth approach), one per line.
from: code
of: product
format: list
```

**Biggest technical risk.**
```kbx
fill: tdd-risk
heading: Biggest technical risk
ask: The biggest technical risk the sources name, in one sentence.
from: sources
of: product
cues: [risk, concern, may fail, might fail, could fail, issue, limitation]
```

**Out of scope technically.**
```kbx
fill: tdd-out
heading: Out of scope technically
ask: What the sources exclude technically (systems not changed, platforms not supported), one per line.
from: sources
of: product
format: list
cues: [out of scope, not in scope, exclude, not change, unchanged, not support, will not]
```

**Components**

```kbx
diagram: modules
```

**Tech stack** (read from the repository's manifest files)

```kbx
block: stack
of: product
empty: "_No stack detected yet: run `kbx discover -p docs`._"
```

**Why this stack** _(drafted)_
```kbx
fill: tdd-stack-why
heading: Why this stack
ask: The reasons the sources give for the technology choices, one per line.
from: sources
of: product
format: list
cues: [because, chose, chosen, reason, standard, preferred, decided]
```

**Key request flow** _(drafted)_
```kbx
fill: tdd-request-flow
heading: Key request flow
ask: The most important user journey as numbered steps - screen, action, API called, server checks, data written, what the user sees.
from: kb
of: product
format: list
```

## 3. Frontend (web app)

**Pages and routes**

```kbx
table: Page
columns: [title, attrs.route, edges.guarded_by, edges.implements, status]
empty: "_No screens found._"
```

**Frontend decisions** _(drafted)_
```kbx
fill: tdd-frontend
heading: Frontend decisions
ask: Frontend decisions the code and config show (framework, state management, component library, form validation, error handling, auth token handling, localisation), one per line as "Concern - decision".
from: code
of: product
format: list
```

## 4. Backend services and APIs

**Services**

```kbx
table: Service
columns: [title, attrs.runtime, edges.deployed_to, summary]
empty: "_No deployable services recorded; the modules in section 2 are the units of the backend._"
```

**API conventions** _(drafted)_
```kbx
fill: tdd-api-conventions
heading: API conventions
ask: The conventions the APIs follow, as the code shows them (base path and versioning, data format, authentication, pagination, error shape, status codes), one per line.
from: code
of: product
format: list
```

**Endpoint catalogue**

```kbx
table: Endpoint
columns: [title, edges.part_of, attrs.responses, attrs.auth, edges.reads, edges.writes, in.implements]
empty: "_No APIs found._"
```

**Background jobs and integrations** _(drafted)_
```kbx
fill: tdd-jobs
heading: Background jobs and integrations
ask: Background jobs, schedulers, queues and external integrations the code and config show, one per line with trigger and failure handling when shown.
from: code
of: product
format: list
```

## 5. Database

**Data model**

```kbx
diagram: er
empty: "_No data entities found._"
```

**Tables**

```kbx
table: Entity
columns: [title, attrs.table, attrs.store, in.writes, in.reads]
empty: "_No data entities found._"
```

The LLD's data dictionary lists every column.

**Data decisions** _(drafted)_
```kbx
fill: tdd-data
heading: Data decisions
ask: Data decisions the code, config and sources show (migrations tool, transactions, soft or hard delete, encryption, backup and restore with RPO and RTO, retention), one per line as "Concern - decision".
from: code
of: product
format: list
```

## 6. Security, non-functional design and observability

**Access checks found in the code**

```kbx
table: Endpoint
columns: [title, attrs.auth, edges.part_of]
only: attrs.auth
empty: "_No access checks found in API handlers._"
```

**Security design** _(drafted)_
```kbx
fill: tdd-security
heading: Security design
ask: Security measures the code and config show (authentication, authorisation, input validation, secrets handling, rate limiting, audit), one per line as "Area - design".
from: code
of: product
format: list
```

**Non-functional design**

```kbx
table: { type: [NFR, SecurityControl] }
columns: [title, type, attrs.metric, attrs.target, summary]
empty: "_No quality targets defined yet._"
```

**Observability** _(drafted)_
```kbx
fill: tdd-observability
heading: Observability
ask: Logging, metrics, tracing and error tracking the code and config show, one per line with the tool.
from: code
of: product
format: list
```

## 7. Delivery: environments, deployment, testing and decisions

**Environments**

```kbx
table: Environment
columns: [title, attrs.url, summary]
empty: "_No environments recorded._"
```

**Deployment** _(drafted)_
```kbx
fill: tdd-deployment
heading: Deployment
ask: How the system is built and deployed, as the CI and container files show it, as numbered steps.
from: code
of: product
format: list
```

**Testing**

```kbx
coverage: { type: Feature, rel: verifies }
```

```kbx
table: TestCase
columns: [title, attrs.kind, edges.verifies, status]
empty: "_No test cases recorded yet._"
```

**Architecture decisions**

```kbx
table: ADR
columns: [title, attrs.state, summary]
empty: "_No architecture decisions recorded yet._"
```

**Risks** (`kind: technical` marks the technical ones)

```kbx
table: Risk
columns: [title, attrs.kind, attrs.likelihood, attrs.impact, attrs.mitigation, edges.part_of, status]
empty: "_No risks recorded._"
```

**Changes applied**

```kbx
changes: true
empty: "_No change requests accepted yet._"
```

**Open questions**

```kbx
questions: true
empty: "_No open questions recorded._"
```
