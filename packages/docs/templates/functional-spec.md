# Functional Specification: {{product.title}}

```kbx
control: Functional Specification
```

## 1. Introduction

**Purpose.** This document describes *what* {{product.title}} does for its users: each feature, how it is used, the screens and APIs that deliver it, the rules it follows and how to tell it works. It is written for business analysts, testers and product owners; the design documents (HLD, LLD) describe *how* it is built.

**How to read it.** Section 3 lists every feature; section 4 describes each one in full. Use cases written by a model say so and must be checked before the feature is approved. Marks: {{status.legend}}.

**Scope.**

```kbx
scope: true
```

## 2. Roles and personas

```kbx
table: { type: [Role, Persona] }
columns: [title, type, summary]
empty: "_No roles or personas defined yet. Run `kbx interview` or import a BRD; until then use cases name the actor \"User\"._"
```

## 3. Feature catalogue

```kbx
table: Feature
columns: [title, area, status, summary, edges.realizes]
empty: "_No features defined yet. Features group pages and APIs into user-visible functions; discovery proposes them, a BA confirms them._"
```

## 4. Features in detail

```kbx
features: Feature
level: 3
empty: "_No features defined yet._"
```

## 5. Screens

```kbx
table: Page
columns: [title, attrs.route, edges.part_of, status, summary]
empty: "_No screens found._"
```

## 6. User flows

```kbx
sections: UserFlow
include: [summary, details]
empty: "_No user flows documented yet. The use cases in section 4 describe the flow inside each feature._"
```

## 7. Business rules

```kbx
table: BusinessRule
columns: [title, status, summary, in.guarded_by]
empty: "_No business rules captured yet._"
```

## 8. Acceptance criteria

```kbx
table: AcceptanceCriteria
columns: [title, attrs.given, attrs.when, attrs.then, edges.verifies]
empty: "_No acceptance criteria yet._"
```
