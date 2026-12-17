---
current: true
each: Feature
out: modules/{module}/features/{id}/tdd.md
---
# Feature TDD: {{self.title}}

<!-- Feature TDD: how the feature is built. Workflow, change and system features (and ones not classified yet)
     get the full design: APIs with their requests, responses and checks, the data with its fields, the rules
     and the tests. Access and read features get a short one. ⚙️ = taken from the KB as it is.
     Correct content in the KB, not in this file. -->

```kbx
facts: this
```

## 1. Parts

⚙️ The screens, components and APIs that build it.

```kbx
table: { type: [Page, Component, Form], within: this }
columns: [title, type, attrs.route, service]
empty: "_No screens or components._"
```

<!-- kbx:if attrs.kind = access | read -->
```kbx
table: { type: Endpoint, within: this }
columns: [title, attrs.auth, attrs.responses, service]
empty: "_No APIs._"
```

```kbx
table: { type: Entity, within: this }
columns: [title, module, in.writes, in.reads]
empty: "_No data._"
```
<!-- kbx:end -->
<!-- kbx:if attrs.kind != access | read -->
## 2. APIs

⚙️ Requests, responses, access checks, the data each reads and writes, and its code.

```kbx
endpoints: { type: Endpoint, within: this }
level: 3
empty: "_No APIs: the feature works in the browser only._"
```

## 3. Data

⚙️

```kbx
dictionary: { type: Entity, within: this }
level: 3
empty: "_No data written or read._"
```

## 4. Rules and quality

⚙️

```kbx
table: { type: [BusinessRule, NFR, SecurityControl], within: this }
columns: [title, type, summary, status]
empty: "_No rules or quality targets linked yet._"
```
<!-- kbx:end -->

## Tests

⚙️

```kbx
table: { type: [TestCase, AcceptanceCriteria], within: this }
columns: [title, type, attrs.kind, status]
empty: "_No tests linked to this feature yet. `kbx journeys generate` writes some from recorded sessions._"
```

```kbx
questions: { within: this }
empty: "_No open questions recorded._"
```
