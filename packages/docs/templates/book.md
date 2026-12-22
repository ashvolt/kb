---
out: book.md
current: true
---
# {{product.title}}: how the application works today

<!-- The book: one narrative for the whole application, a few pages long, read from start to end; the data behind it is in the appendix.
     Sections marked _(drafted)_ are written by `kbx book` from the KB and the sources, and checked; every number is taken from the KB and the reports, never from a model.
     Correct content in the KB (the pages, kbx review, kbx ask), not in this file. -->

_Written {{now}} from the knowledge base. Read the narrative (sections 1 to 5) first; the appendix holds the detail and the links._

## 1. What the application is for

_(drafted)_

```kbx
fill: book-purpose
heading: What the application is for
ask: Two or three short paragraphs of plain prose, no lists. Who the application serves, the problem it solves for them, and why that matters, as the sources state it.
from: sources
of: product
cues: [user, customer, business, problem, need, goal, purpose, help]
```

## 2. What people can do with it

_(drafted)_

```kbx
fill: book-today
heading: What people can do with it
ask: Three to six short paragraphs of plain prose, no lists and no headings, at most 450 words. Tell what people can do with the application today, one capability after another, in the order a new user meets them; name the screens and the main rules that apply. Only what the facts show.
from: kb
of: product
```

## 3. How it is built

_(drafted)_

```kbx
fill: book-built
heading: How it is built
ask: One or two short paragraphs of plain prose, at most 200 words, for a reader who does not write code. The parts of the application, what each is for, where its data is kept and which outside services it uses.
from: code
of: product
```

## 4. How well it works

What shows each capability working, from the recordings, the tests and the code:

```kbx
proof: all
empty: "_No capability yet._"
```

```kbx
health: all
```

Each report ranks its findings on its own scale (critical, high, medium, low). The open findings of a capability are on its page.

## 5. What is not known yet, and what to do next

```kbx
gaps: all
empty: "_No capability yet._"
```

**Next steps**, from the reports and the knowledge base:

```kbx
nextsteps: true
empty: "_Nothing open: every capability is approved and shown working, and no report has a critical or high finding._"
```

---

# Appendix

## A. Capabilities, their workflows, screens, APIs and rules

```kbx
diagram: capabilities
empty: "_No capability yet: run kbx group, then approve them with kbx review._"
```

```kbx
capmap: true
empty: "_No capability yet._"
```

## B. Requirements

```kbx
table: { type: Capability }
columns: [title, status, summary, docs]
empty: "_No capability yet._"
```

The requirements of the whole product are in the [Business Requirements](brd.md) and the [Product BRD](application/brd.md); each capability's own are in its BRD (column Documents).

## C. Design

How the application is built, for architects and developers: the [Application TDD](application/tdd.md), the [Technical Design](tdd.md), the [High-Level Design](hld.md) and the [Low-Level Design](lld.md), with the API in `openapi.json`.

## D. Gaps and open questions

```kbx
gaps: questions
empty: "_No open question, and every document section has something to be written from._"
```

## E. Glossary

The words of this product and what they mean in it. `kbx book` defines the words of its data and roles from what the knowledge base shows; words people defined (`kbx ask`, the interview, the studio) are kept as they wrote them. Correct a definition on its page.

```kbx
table: Term
columns: [title, summary]
empty: "_No glossary yet: run kbx book with a model, or add words with kbx ask._"
```
