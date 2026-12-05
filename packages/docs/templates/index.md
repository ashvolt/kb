# {{product.title}}: Knowledge Base

This knowledge base describes **{{product.title}}** for everyone involved: business, stakeholders, managers, business analysts, developers and testers. Each page is one item (a page, an API, a data entity, a requirement…). The documents below are assembled from those pages automatically.

## Documents

| Document | For | What it answers |
|---|---|---|
| [Business Requirements](_docs/brd.md) | Business, stakeholders, managers | Why the product exists, who it serves, what it must do |
| [Functional Specification](_docs/functional-spec.md) | Business analysts, QA | What the system does, screen by screen and rule by rule |
| [High-Level Design](_docs/hld.md) | Architects, tech leads | How the system is structured |
| [Low-Level Design](_docs/lld.md) | Developers | APIs, data and components in detail |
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
