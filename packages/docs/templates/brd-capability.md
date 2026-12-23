---
each: Capability
out: capabilities/{id}/brd.md
---
# Business Requirements: {{self.title}}

<!-- Capability BRD: one per business capability, kept current after every accepted change.
     Sections marked _(drafted)_ are written by `kbx discover -p docs` from the sources and the KB, reviewed by people; the rest is taken from the KB as it is.
     A section marked TBD has nothing to be written from yet: add a source (`kbx intake`), answer `kbx interview`,
     or write it on the capability page. Correct content in the KB, not in this file. -->

## 1. Document control

```kbx
table: { type: Capability, within: this }
columns: [title, id, status, edges.part_of, edges.owned_by, updated]
```

The capability is approved when its page is approved in `kbx review` or the studio; who approved what is in the KB's git history. Marks: {{status.legend}}.

**Changes applied** (accepted change requests that changed this capability)

```kbx
changes: this
empty: "_No change requests accepted for this capability yet._"
```

## 2. One-page snapshot

_(drafted)_ A busy reader should understand the capability from this section alone.

**Problem.**
```kbx
fill: problem
heading: Problem
ask: One sentence. Who is hurt, how, and how often, as the sources state it.
from: sources
```

**Proposed solution.**
```kbx
fill: solution
heading: Proposed solution
ask: One or two sentences. What the web app and backend let people do for this capability, from its features.
from: kb
```

**Business value.**
```kbx
fill: value
heading: Business value
ask: Revenue, cost saved or risk reduced, with the numbers the sources give.
from: sources
cues: [save, saving, cost, revenue, value, reduce, increase, risk, percent]
```

**Success measures** (KPIs: see section 3).

**Decision needed.**
```kbx
fill: decision
heading: Decision needed
ask: What approval or input is needed now, and from whom.
from: sources
cues: [decide, decision, approve, approval, sign off, confirm, agree]
```

**Top risks** (see section 7).

## 3. Problem, objectives and success metrics

_(drafted)_

**Current state.**
```kbx
fill: current-state
heading: Current state
ask: How the work is done today, including manual steps or workarounds.
from: sources
```

**Pain.**
```kbx
fill: pain
heading: Pain
ask: The measured impact today (hours lost, error rate, revenue at risk, complaints), with the numbers the sources give.
from: sources
cues: [complaint, error, mistake, delay, hour, minute, lost, cost, slow]
```

**Root cause.**
```kbx
fill: root-cause
heading: Root cause
ask: Why the problem happens.
from: sources
```

**Objectives**

```kbx
table: { type: Objective, within: this }
columns: [title, attrs.goal, in.satisfies, status]
empty: "_TBD: no objectives recorded. `kbx intake` a business case or BRD that states them, or add Objective pages._"
```

**Success metrics (KPIs)**

```kbx
table: { type: Kpi, within: this }
columns: [title, attrs.baseline, attrs.target, attrs.measuredBy, attrs.reviewDate, edges.verifies, status]
empty: "_TBD: no success measures recorded. `kbx intake` a document that states them, or add Kpi pages linked to an objective._"
```

## 4. Scope, stakeholders and users

**In scope** (the features that deliver the capability)

```kbx
table: { type: Feature, within: this }
columns: [title, status, summary]
empty: "_No features linked to this capability yet. `kbx discover -p features` proposes them; link a feature with `realizes`._"
```

**Out of scope** _(drafted)_
```kbx
fill: scope-out
heading: Out of scope
ask: What the sources say is excluded from this capability, one item per line.
from: sources
format: list
cues: [out of scope, not in scope, exclude, excluded, not part, will not, "won't", not included]
```

**Future phase** _(drafted)_
```kbx
fill: future-phase
heading: Future phase
ask: What the sources defer to a later phase, one item per line.
from: sources
format: list
cues: [phase, later, future, next release, next version, deferred, v2]
```

**Stakeholders**

```kbx
table: { type: Stakeholder, within: this }
columns: [title, attrs.kind, summary]
empty: "_No owner recorded for this capability. Link a stakeholder with `owned_by`, or see the product BRD for all stakeholders._"
```

**Users and roles**

```kbx
diagram: usecases
within: this
empty: ""
```

```kbx
table: { type: [Role, Persona], within: this }
columns: [title, type, summary]
empty: "_No roles traced to this capability's flows yet. See the product BRD for all roles._"
```

## 5. Requirements

Priority uses MoSCoW (must, should, could, won't).

**Business requirements**

```kbx
table: { type: Requirement, within: this }
columns: [title, attrs.priority, edges.satisfies, in.satisfies, status]
empty: "_No requirements linked to this capability yet._"
```

**User journeys (today and after)** _(drafted)_
```kbx
fill: journeys
heading: User journeys
ask: For each user journey the sources describe, one line - how it is done today, and how after this capability is delivered.
from: sources
format: list
cues: [today, currently, instead, manual, by hand, phone, email, spreadsheet]
```

**The journey** (its features in the order people go through them)

```kbx
journey: this
empty: ""
```

**At a glance** (who provides what, the steps, what comes out, who uses it)

```kbx
sipoc: this
empty: ""
```

**Business process of each feature** (from the code, marked by what recordings and tests showed)

```kbx
process: this
empty: "_No process yet: no feature of this capability has a screen in the KB._"
```

**Acceptance criteria**

```kbx
table: { type: AcceptanceCriteria, within: this }
columns: [title, edges.verifies, status]
empty: "_No acceptance criteria yet. Add them to the features (Given / When / Then)._"
```

**Screens**

```kbx
table: { type: Page, within: this }
columns: [title, attrs.route, edges.implements, status]
empty: "_No screens implement this capability's features yet._"
```

The UI specification lists every screen with its actions and form checks.

## 6. Business rules, data and quality expectations

**Business rules**

```kbx
table: { type: BusinessRule, within: this }
columns: [title, summary, attrs.enforcedAt, status]
empty: "_No business rules linked to this capability yet._"
```

**The life of its business objects** (their states, and who moves them)

```kbx
diagram: lifecycle
within: this
empty: ""
```

**Data the business needs**

```kbx
table: { type: Entity, within: this }
columns: [title, summary, in.writes, in.reads]
empty: "_No data traced to this capability's APIs yet._"
```

**Reports and notifications** _(drafted)_
```kbx
fill: reports
heading: Reports and notifications
ask: Each report or notification the sources ask for, one per line - what, for whom, how often, by which channel.
from: sources
format: list
cues: [report, notification, notify, email, alert, export, dashboard, summary]
```

**Quality expectations**

```kbx
table: { type: NFR, within: this }
columns: [title, attrs.metric, attrs.target, status]
empty: "_No quality expectations specific to this capability. See the product BRD for system-wide ones._"
```

## 7. Assumptions, dependencies, risks and timeline

**Assumptions** _(drafted)_
```kbx
fill: assumptions
heading: Assumptions
ask: What the sources assume to be true, one per line.
from: sources
format: list
cues: [assume, assumption, expect, already have, given that, provided that]
```

**Dependencies** _(drafted)_
```kbx
fill: dependencies
heading: Dependencies
ask: What this capability depends on (other teams, systems, access), one per line, with owner and date when the sources give them.
from: sources
format: list
cues: [depend, dependency, rely, requires access, need access, waiting on, provided by, integration, api]
```

**Risks**

```kbx
table: { type: Risk, within: this }
columns: [title, attrs.likelihood, attrs.impact, attrs.mitigation, edges.owned_by, status]
empty: "_TBD: no risks recorded. `kbx intake` a risk log or BRD, or add Risk pages part of this capability._"
```

**Milestones** _(drafted)_
```kbx
fill: milestones
heading: Milestones
ask: Milestones and target dates the sources give, one per line.
from: sources
format: list
cues: [milestone, deadline, go-live, go live, launch, release, deliver, date, q1, q2, q3, q4]
```

**Open questions**

```kbx
questions: { within: this }
empty: "_No open questions recorded for this capability._"
```

**Glossary**

```kbx
table: Term
columns: [title, summary]
empty: "_No glossary terms yet._"
```
