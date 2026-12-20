---
current: true
each: Module
top: true
out: modules/{id}/tdd.md
---
# Module TDD: {{self.title}}

<!-- Module TDD: how this module is built - its areas of the code, screens, APIs and data, the services it runs
     in and the modules it depends on. Each feature has its own TDD.
     Sections marked _(drafted)_ are written by `kbx discover -p docs`; the rest is taken from the KB as it is. Correct content in the KB. -->

```kbx
facts: this
```

## 1. Design overview

_(drafted)_
```kbx
fill: module-design
heading: Design overview
ask: Three or four sentences. How the module is built - its screens, APIs and data, the services it runs in, and what it relies on from other modules - as the KB shows it.
from: kb
```

## 2. Areas of the code

The areas (cut by URL by the static scan) this module groups.

```kbx
diagram: modules
within: this
empty: ""
```

```kbx
table: { type: Module, within: this, self: false }
columns: [title, summary]
empty: "_The module is one area._"
```

## 3. Dependencies

Other modules it calls or whose data it uses, and the ones that use it.

```kbx
moduledeps: this
empty: "_No calls or data shared with other modules._"
```

## 4. Screens

```kbx
table: { type: Page, within: this }
columns: [title, attrs.route, edges.implements, service]
empty: "_No screens in this module._"
```

## 5. APIs

```kbx
endpoints: { type: Endpoint, within: this }
level: 3
empty: "_No APIs in this module._"
```

## 6. Data

```kbx
dictionary: { type: Entity, within: this }
level: 3
empty: "_No data model in this module._"
```

**Data model**

```kbx
diagram: er
within: this
empty: ""
```

**States**

```kbx
diagram: states
within: this
empty: "_No fields with fixed values change here._"
```

## 7. Features

Each has its own TDD: a full one for workflows, changes and system features, a short one for access and read features.

```kbx
table: { type: Feature, within: this }
columns: [title, kind, docs]
empty: "_No features yet._"
```

## 8. Quality and tests

```kbx
table: { type: [NFR, SecurityControl, BusinessRule], within: this }
columns: [title, type, summary]
empty: "_No quality targets or rules linked to this module._"
```

```kbx
table: { type: TestCase, within: this }
columns: [title, attrs.kind, edges.verifies, status]
empty: "_No tests linked to this module's features yet._"
```

```kbx
questions: { within: this }
empty: "_No open questions recorded._"
```
