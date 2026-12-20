---
current: true
out: application/brd.md
---
# Product BRD: {{product.title}}

<!-- Product BRD (short): the whole product on a few pages, and the map of every other document.
     The detail lives one level down: a BRD per capability, module and feature, a TDD per service, module
     and feature. Sections marked _(drafted)_ are written by `kbx discover -p docs`, reviewed by people; the rest is taken from the KB as it is.
     TBD = nothing to write it from yet. Correct content in the KB, not in this file. -->

```kbx
control: Product BRD
```

## 1. The product in one page

_(drafted)_

**Problem.**
```kbx
fill: product-problem
heading: Problem
ask: One or two sentences. Who is hurt today, how, and how often, as the sources state it.
from: sources
of: product
cues: [problem, pain, today, currently, manual, slow, cost, error, complaint]
```

**What the product does.**
```kbx
fill: product-solution
heading: What the product does
ask: Two or three sentences. What people can do with the product, from its capabilities and modules.
from: kb
of: product
```

**Business value.**
```kbx
fill: product-value
heading: Business value
ask: Revenue, cost saved or risk reduced, with the numbers the sources give.
from: sources
of: product
cues: [save, saving, cost, revenue, value, reduce, increase, risk, percent]
```

## 2. Capabilities

What the business can do with the product. Each has its own BRD.

```kbx
diagram: capabilities
empty: ""
```

```kbx
table: Capability
columns: [title, summary, in.realizes, status, docs]
empty: "_No capabilities yet. `kbx discover -p capabilities` proposes them from the features._"
```

## 3. Modules

How the product is cut for building and documenting it. Each module has a BRD and a TDD, and so does each of its features.

```kbx
table: { type: Module, top: true }
columns: [title, summary, service, status, docs]
empty: "_No modules yet. `kbx discover -p modules` groups the code's areas into modules._"
```

## 4. Users and roles

```kbx
table: { type: [Persona, Role, Stakeholder] }
columns: [title, type, summary]
empty: "_TBD: no users or roles recorded. Answer `kbx interview` (people questions), or record sessions per role (`kbx record`)._"
```

## 5. Objectives and success measures

```kbx
table: Objective
columns: [title, attrs.goal, in.satisfies, status]
empty: "_TBD: no objectives recorded. `kbx intake` a business case or BRD that states them._"
```

```kbx
table: Kpi
columns: [title, attrs.baseline, attrs.target, edges.verifies, status]
empty: "_TBD: no success measures recorded._"
```

## 6. Scope

**Out of scope** _(drafted)_
```kbx
fill: product-scope-out
heading: Out of scope
ask: What the sources say the product does not do, one item per line.
from: sources
of: product
format: list
cues: [out of scope, not in scope, exclude, excluded, not part, will not, "won't", not included]
```

**Product-wide quality expectations**

```kbx
table: NFR
columns: [title, attrs.metric, attrs.target, status]
empty: "_No quality expectations recorded. See the application TDD for what the code shows._"
```

## 7. Risks and open questions

```kbx
table: Risk
columns: [title, attrs.likelihood, attrs.impact, attrs.mitigation, status]
empty: "_TBD: no risks recorded._"
```

```kbx
questions: true
empty: "_No open questions recorded._"
```

## 8. Document map

Every document of the set, grouped by module.

```kbx
docmap: true
```
