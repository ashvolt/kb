# Low-Level Design: {{product.title}}

```kbx
control: Low-Level Design (LLD)
```

## 1. Introduction

**Purpose.** This document gives developers the detail of {{product.title}}: every API with its parameters, responses and access checks, every data entity with its fields, and the UI components. Each item links to the code it was read from.

**How to read it.** Parameters, status codes and access checks are what each handler's own code shows. Checks done in shared code (middleware, a base handler) are not listed, so a missing entry means "not in the handler", not "none". Marks: {{status.legend}}.

## 2. API reference

```kbx
table: Endpoint
columns: [title, edges.part_of, attrs.responses, attrs.auth, edges.reads, edges.writes, in.calls]
empty: "_No APIs found._"
```

## 3. API details

```kbx
endpoints: Endpoint
level: 3
empty: "_No APIs found._"
```

## 4. Data dictionary

```kbx
dictionary: Entity
level: 3
empty: "_No data entities found._"
```

## 5. UI components

```kbx
table: Component
columns: [title, edges.part_of, edges.renders, edges.calls, status]
empty: "_No UI components found._"
```
