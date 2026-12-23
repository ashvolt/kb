---
out: business/start-here.md
current: true
---
# Start here (business book): {{product.title}}

<!-- B0 of the business book: written by kbx from the knowledge base; the same rows as the developer book, in business words.
     Correct content in the KB or the studio, not in this file. -->

_Made {{now}} from the knowledge base. Every number below is counted from it, never estimated._

## What this book is

How {{product.title}} works today, for the people who decide what it should do: stakeholders, product owners and business analysts. Developers have their own book with the same facts and where each is in the code; both read the same rows, so the two never disagree.

## Reading paths

| Who | Day 1 | Week 1 | Month 1 |
|---|---|---|---|
| Stakeholder | [The product on a page](product.md), [Health and risk](health.md) | [What needs a decision](decisions.md) | the capability briefs |
| Product owner | [The product on a page](product.md), [Capabilities and features](catalogue.md) | [Screen guide](screens.md), [Asked for and built](asked-and-built.md) | [Changes and new work](changes.md) |
| Business analyst | [Capabilities and features](catalogue.md), [What needs a decision](decisions.md) | [People and access](access.md), [Business objects and words](objects.md) | the feature briefs |

## How complete it is

```kbx
ground: completeness
view: business
```

## The documents

- [The product on a page](product.md): what it is for, its parts, three things to know.
- [Capabilities and features](catalogue.md): the catalogue, and what no capability claims yet.
- [People and access](access.md): roles, what each can do, what each screen shows to whom.
- [Business objects and words](objects.md): each object, its statuses and how it moves.
- [Screen guide](screens.md): every screen, its parts and their actions, the menu once.
- [Asked for and built](asked-and-built.md): where what was asked for and what the app does differ.
- [Changes and new work](changes.md): what a change touches, and where new work goes.
- [Health and risk](health.md): each capability, what shows it working.
- [What needs a decision](decisions.md): one queue of findings and questions.

Each feature has a brief:

```kbx
table: Feature
columns: [title, status, docs]
empty: "_No feature yet._"
```

## How to read the evidence

- **from the code**: the code says so; nobody has seen it in use yet.
- **seen in use**: a recording of the running app shows it.
- **tested**: a test ran it.
- **confirmed**: a person checked it and signed it.
- {{status.legend}}.

## Handing a request to a developer

Quote the reference of the step, the part of the screen or the finding (for example a finding's FND- id, or a question's Q- id). The developer book uses the same references, so nothing gets lost between the two.
