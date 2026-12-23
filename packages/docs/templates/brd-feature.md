---
current: true
each: Feature
out: modules/{module}/features/{id}/brd.md
---
# Feature BRD: {{self.title}}

<!-- Feature BRD: one thing people can do, in business words. Taken from the KB as it is..
     Correct content on the feature page in the KB, not in this file. -->

```kbx
facts: this
```

## 1. What it lets people do

```kbx
block: summary
empty: "_No summary yet. `kbx discover --enrich` writes one, or write it on the feature page._"
```

**Use case**

```kbx
block: usecase
empty: "_No use case yet. `kbx discover --enrich` writes one when the feature has linked screens or APIs._"
```

**Process** (from the code, marked by what recordings and tests showed)

```kbx
process: this
empty: "_No process yet: the feature has no screen in the KB._"
```

## 2. Who uses it

```kbx
diagram: usecases
within: this
empty: ""
```

```kbx
table: { type: [Role, Persona], within: this }
columns: [title, type, summary]
empty: "_No roles traced to this feature yet. Record it being used per role (`kbx record`)._"
```

```kbx
table: { type: UserFlow, within: this }
columns: [title, summary, status]
empty: "_No user flows recorded for this feature._"
```

## 3. Requirements and rules

```kbx
table: { type: Requirement, within: this }
columns: [title, attrs.priority, status]
empty: "_No requirements linked yet._"
```

```kbx
table: { type: BusinessRule, within: this }
columns: [title, summary, status]
empty: "_No business rules linked yet._"
```

## 4. Acceptance criteria

```kbx
table: { type: AcceptanceCriteria, within: this }
columns: [title, attrs.given, attrs.when, attrs.then, status]
empty: "_TBD: no acceptance criteria yet. Add them (Given / When / Then) on the feature in the studio._"
```

## 5. Screens

Where people do it, and how they move between the screens (links in the code, recorded journeys; a dashed screen belongs to another feature).

```kbx
diagram: screenflow
within: this
empty: ""
```

```kbx
table: { type: [Page, Form], within: this }
columns: [title, attrs.route, status]
empty: "_No screens: the feature runs without a person, or its screens are not linked yet._"
```

## 6. How it was found

```kbx
block: merged
empty: ""
```

```kbx
block: inferred
empty: "_Written by people (not inferred from the code)._"
```

```kbx
questions: { within: this }
empty: "_No open questions recorded._"
```
