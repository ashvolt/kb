---
current: true
each: Module
top: true
out: modules/{id}/brd.md
---
# Module BRD: {{self.title}}

<!-- Module BRD: what this module lets people and the business do. Each feature has its own BRD.
     Sections marked _(drafted)_ are written by `kbx discover -p docs`, reviewed by people; the rest is taken from the KB as it is.
     TBD = nothing to write it from yet. Correct content in the KB, not in this file. -->

```kbx
facts: this
```

## 1. Purpose

_(drafted)_
```kbx
fill: module-purpose
heading: Purpose
ask: Two or three sentences. What this module lets people and the business do, from its features and the capabilities they serve. Business words, no code names.
from: kb
```

## 2. Capabilities it serves

```kbx
table: { type: Capability, within: this }
columns: [title, summary, docs]
empty: "_None of its features is linked to a capability yet._"
```

## 3. Features

What people can do in this module. Each has a BRD and a TDD.

```kbx
table: { type: Feature, within: this }
columns: [title, kind, summary, status, docs]
empty: "_No features yet. `kbx discover -p features` proposes them from the code._"
```

## 4. Users and journeys

Who uses which feature, and how people move between the module's screens.

```kbx
diagram: usecases
within: this
empty: ""
```

```kbx
diagram: screenflow
within: this
empty: ""
```

```kbx
table: { type: [Role, Persona], within: this }
columns: [title, type, summary]
empty: "_No roles traced to this module's flows yet. See the product BRD for all roles._"
```

```kbx
table: { type: UserFlow, within: this }
columns: [title, summary, status]
empty: "_No user flows recorded for this module. `kbx record` captures them from real use._"
```

## 5. Requirements, rules and acceptance

```kbx
table: { type: Requirement, within: this }
columns: [title, attrs.priority, status]
empty: "_No requirements linked to this module's features yet._"
```

```kbx
table: { type: BusinessRule, within: this }
columns: [title, summary, attrs.enforcedAt, status]
empty: "_No business rules linked yet._"
```

```kbx
table: { type: AcceptanceCriteria, within: this }
columns: [title, edges.verifies, status]
empty: "_No acceptance criteria yet._"
```

## 6. Data the business needs

```kbx
table: { type: Entity, within: this }
columns: [title, summary, in.writes, in.reads]
empty: "_No data traced to this module yet._"
```

## 7. Open questions

```kbx
questions: { within: this }
empty: "_No open questions recorded for this module._"
```
