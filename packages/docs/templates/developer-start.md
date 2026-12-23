---
out: developer/start-here.md
current: true
---
# Start here (developer book): {{product.title}}

<!-- D0 of the developer book: the same rows as the business book, with where each is in the code. Correct content in the KB or the studio, not in this file. -->

_Made {{now}} from the knowledge base._

## Reading paths

| Who | Day 1 | Week 1 | Month 1 |
|---|---|---|---|
| Developer | [Run it](run.md), [System map](system.md), the business book's [product on a page](../business/product.md) and [catalogue](../business/catalogue.md), [Roles and access checks](access.md), [Words to code](words.md) | [Screen atlas](screens.md), [Findings](findings.md), [Test map](tests.md) | the module TDDs, [Quality](quality.md) |
| Tester | [Run it](run.md), [Test map](tests.md) | [Screen atlas](screens.md), [Roles and access checks](access.md) | the user guides |

Per ticket: the feature brief and its feature TDD, joined on the step ids. Per pull request: [Change impact](impact.md).

## How complete it is

```kbx
ground: completeness
view: developer
```

## Questions in your layer

```kbx
ground: queue
view: developer
empty: "_Nothing waits for a developer._"
```

## Sign-offs

Each layer is signed by its owner: the business layer by a business analyst or product owner, the code layer by a developer (`kbx signoff <id> --layer code`). `kbx verify` asks again only for the layer whose facts changed.

```kbx
ground: signoffs
view: developer
empty: "_Nothing signed yet._"
```

## Per feature and module

```kbx
table: Feature
columns: [title, status, docs]
empty: "_No feature yet._"
```

```kbx
table: Module
columns: [title, status, docs]
empty: "_No module yet._"
```

## Evidence

- **from the code**: the scan read it; nobody ran it yet.
- **seen in use**: a recording of the running app shows it.
- **tested**: a test ran it.
- **confirmed**: a person checked it and signed it.
- {{status.legend}}.
