# Functional Specification: {{product.title}}

> **Audience:** business analysts, QA, product owners. Describes *what* the system does, not how.

## 1. Roles and personas

```kbx
table: { type: [Role, Persona] }
columns: [title, type, summary]
empty: "_No roles or personas defined yet._"
```

## 2. Features

```kbx
table: Feature
columns: [title, status, summary, edges.realizes, in.implements]
empty: "_No features defined yet. Features group pages and APIs into user-visible functions; discovery proposes them, a BA confirms them._"
```

## 3. Screens

```kbx
table: Page
columns: [title, attrs.route, status, summary]
empty: "_No screens found._"
```

## 4. User flows

```kbx
sections: UserFlow
include: [summary, details]
empty: "_No user flows documented yet._"
```

## 5. Business rules

```kbx
table: BusinessRule
columns: [title, status, summary, in.guarded_by]
empty: "_No business rules captured yet._"
```

## 6. Acceptance criteria

```kbx
table: AcceptanceCriteria
columns: [title, attrs.given, attrs.when, attrs.then, in.verifies]
empty: "_No acceptance criteria yet._"
```
