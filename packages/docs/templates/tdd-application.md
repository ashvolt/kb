---
current: true
out: application/tdd.md
---
# Application TDD: {{product.title}}

<!-- Application TDD: the architecture of the whole application - its services, modules, data, integrations
     and how it is deployed. Each service, module and feature has its own TDD for the detail.
     Sections marked _(drafted)_ are written by `kbx discover -p docs` from the code and the KB; the rest is taken from the KB as it is.
     Correct content in the KB, not in this file. -->

```kbx
control: Application TDD
```

## 1. Summary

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

## 2. Services

The codebases the repository holds, what each one is and how they connect (found by `kbx discover -p services`). Each has its own TDD.

```kbx
block: services
of: product
empty: "_No services found yet: run `kbx discover -p services`._"
```

```kbx
table: Service
columns: [title, attrs.role, attrs.framework, attrs.repoPath, edges.depends_on, docs]
empty: ""
```

## 3. Modules

The modules, what each holds and how they depend on each other. Each has its own TDD.

```kbx
diagram: modules
```

```kbx
table: { type: Module, top: true }
columns: [title, summary, service, docs]
empty: "_No modules yet._"
```

## 4. Data and integrations

```kbx
diagram: er
empty: "_No data model found in the code._"
```

```kbx
table: Entity
columns: [title, module, in.writes, in.reads]
empty: "_No entities found._"
```

```kbx
table: Integration
columns: [title, attrs.kind, attrs.protocol, in.calls]
empty: "_No external systems found._"
```

## 5. Cross-cutting design

**Tech stack**

```kbx
block: stack
of: product
empty: "_No stack detected yet: run `kbx discover -p docs`._"
```

**Access checks found in the code**

```kbx
table: Endpoint
columns: [title, attrs.auth, module]
only: attrs.auth
empty: "_No access checks found in API handlers._"
```

**Security design** _(drafted)_
```kbx
fill: tdd-security
heading: Security design
ask: How users sign in, how sessions and tokens are kept, how access is checked and how secrets are handled, as the code shows it, one per line.
from: code
of: product
format: list
```

**Quality targets**

```kbx
table: { type: [NFR, SecurityControl] }
columns: [title, type, attrs.metric, attrs.target, summary]
empty: "_No quality targets defined yet._"
```

## 6. Deployment

```kbx
diagram: deployment
empty: ""
```

```kbx
table: Service
columns: [title, attrs.deploy, attrs.ports, attrs.dataStores]
empty: "_No services found yet._"
```

_(drafted)_
```kbx
fill: tdd-deployment
heading: Deployment
ask: How the system is built and deployed (containers, hosting, CI/CD, environments), as the repository's config shows it, one per line.
from: code
of: product
format: list
```

```kbx
table: Environment
columns: [title, attrs.url, summary]
empty: "_No environments recorded._"
```

## 7. Decisions, risks and open questions

```kbx
table: ADR
columns: [title, attrs.state, summary]
empty: "_No architecture decisions recorded yet._"
```

```kbx
table: Risk
columns: [title, attrs.kind, attrs.likelihood, attrs.impact, attrs.mitigation, status]
empty: "_No risks recorded._"
```

```kbx
questions: true
empty: "_No open questions recorded._"
```
