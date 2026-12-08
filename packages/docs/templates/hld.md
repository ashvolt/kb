# High-Level Design: {{product.title}}

```kbx
control: High-Level Design (HLD)
```

## 1. Introduction

**Purpose.** This document shows how {{product.title}} is structured: its functional areas, how they depend on each other and on outside systems, the data it keeps, and the decisions and quality goals that shape it. It is written for architects, tech leads and delivery heads; the LLD gives the detail of every API and data entity.

**Scope.**

```kbx
scope: true
```

## 2. System overview

```kbx
overview: true
```

## 3. Component view

Functional modules and how they depend on each other. Dotted lines are external integrations.

```kbx
diagram: modules
```

## 4. Modules

```kbx
table: Module
columns: [title, summary, in.part_of]
```

## 5. Services and deployment

```kbx
table: Service
columns: [title, attrs.runtime, edges.deployed_to, summary]
empty: "_No deployable services recorded yet._"
```

## 6. External integrations

```kbx
table: Integration
columns: [title, attrs.protocol, in.calls, summary]
empty: "_No external integrations found._"
```

## 7. Data model

```kbx
diagram: er
empty: "_No data entities found._"
```

## 8. Security: access checks found in the code

APIs whose handlers check who is calling. An API not listed here shows no check in its own code; it may still be protected by shared code (middleware, a gateway).

```kbx
table: Endpoint
columns: [title, attrs.auth, edges.part_of]
only: attrs.auth
empty: "_No access checks found in API handlers._"
```

## 9. Architecture decisions

```kbx
table: ADR
columns: [title, attrs.state, summary]
empty: "_No architecture decisions recorded yet._"
```

## 10. Quality requirements

```kbx
table: NFR
columns: [title, attrs.metric, attrs.target, status]
empty: "_No quality requirements defined yet._"
```

## 11. Risks and open questions

```kbx
questions: true
empty: "_No open questions recorded._"
```
