# {{product.title}}: Knowledge Base

This knowledge base describes **{{product.title}}** for everyone involved: business, stakeholders, managers, business analysts, developers and testers. Each page is one item (a page, an API, a data entity, a requirement…). The documents below are assembled from those pages automatically.

## Documents

| Document | For | What it answers |
|---|---|---|
| [Product BRD](_docs/application/brd.md) | Everyone | The product in a few pages, and the map of every document below, grouped by module |
| [Application TDD](_docs/application/tdd.md) | Architects, tech leads | Services, modules, data, integrations and deployment of the whole application |
| Service TDDs (`_docs/services/<id>/tdd.md`) | Developers, DevOps | One codebase: role, runtime, deployment, what it holds, what it connects to |
| Module BRDs and TDDs (`_docs/modules/<id>/`) | Owners and developers of a module | What the module lets people do; how it is built and what it depends on |
| Feature BRDs and TDDs (`_docs/modules/<module>/features/<id>/`) | Analysts, developers, testers | One feature in business words; its design (full for workflows and changes, short for access and reads) |
| [Business Requirements](_docs/brd.md) | Business, stakeholders, managers | Why the product exists, who it serves, what it must do |
| Capability BRDs (`_docs/capabilities/<id>/brd.md`) | Business owners of each capability | Problem, objectives, KPIs, scope, requirements, rules and risks of one capability |
| [Functional Specification](_docs/functional-spec.md) | Business analysts, QA | What the system does, screen by screen and rule by rule |
| [High-Level Design](_docs/hld.md) | Architects, tech leads | How the system is structured |
| [Low-Level Design](_docs/lld.md) | Developers | APIs, data and components in detail |
| [Technical Design](_docs/tdd.md) | Architects, tech leads, security, DevOps | The design decisions in one shape: stack, frontend, APIs, data, security, delivery |
| Change requests (`_docs/crs/<id>.md`) | Reviewers of a change | What one change does to the KB, its test plan and planned work |
| [Work Breakdown](_docs/wbs.md) | Managers, delivery heads | What work exists and how it rolls up |
| [Traceability Matrix](_docs/traceability.md) | Everyone, auditors | Requirement → implementation → test |
| [Test Strategy](_docs/test-strategy.md) | SDET, QA | What is tested, what is not, quality gates |

## What is in the KB

```kbx
stats: true
```

Status legend: {{status.legend}}

## Needs attention

Items whose code changed after they were verified:

```kbx
list: { status: changed }
empty: "_Nothing. Every verified item still matches the code._"
```

Items whose code no longer exists:

```kbx
list: { status: stale }
empty: "_Nothing stale._"
```

Spec changes waiting for approval:

```kbx
list: { status: proposed }
empty: "_No open proposals._"
```
