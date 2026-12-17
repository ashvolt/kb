# Business Requirements: {{product.title}}

```kbx
control: Business Requirements Document (BRD)
```

## 1. Introduction

**Purpose.** This document states what the business needs from {{product.title}}: who it serves, what it must let them do, and the requirements and open decisions that shape it. It is written for business owners, stakeholders and managers, in plain language and without technical detail.

**How to read it.** Every item links to its page in the knowledge base, where its evidence and history are kept. The marks show how settled each item is: {{status.legend}}. Proposed and draft items are not confirmed until someone approves them in `kbx review` or the studio.

**Scope.**

```kbx
scope: true
```

## 2. Executive summary

```kbx
overview: true
```

## 3. Stakeholders and users

People and groups with an interest in the product:

```kbx
table: Stakeholder
columns: [title, attrs.kind, summary, in.owned_by]
empty: "_No stakeholders recorded yet. Add them in the studio, import them from meeting notes, or run `kbx interview`._"
```

Users and roles of the product:

```kbx
table: Role
columns: [title, summary, status]
empty: "_No user roles recorded yet. Run the guided interview (`kbx interview`) or import a BRD._"
```

## 4. Business capabilities

What the business must be able to do, and the features that deliver each capability. Each capability also has its own BRD (problem, objectives, KPIs, scope, rules, risks), linked below.

```kbx
table: Capability
columns: [title, status, summary, docs]
empty: "_No capabilities defined yet. Capabilities group features by business purpose; import a BRD or add them in the studio._"
```

```kbx
tree: { root: { type: Capability }, rel: realizes }
empty: ""
```

## 5. Features at a glance

What the product lets people do, by functional area. The functional specification describes each feature in full.

```kbx
table: Feature
columns: [title, area, status, summary]
empty: "_No features yet. `kbx discover -p features` proposes them from the code; document intake finds them in a BRD._"
```

## 6. Business requirements

```kbx
table: Requirement
columns: [title, attrs.priority, attrs.kind, status, in.satisfies]
empty: "_No requirements captured yet. Add them in the studio, or import a BRD or meeting transcript with `kbx intake`._"
```

## 7. Business rules

```kbx
table: BusinessRule
columns: [title, status, summary]
empty: "_No business rules captured yet._"
```

## 8. Quality expectations

```kbx
table: NFR
columns: [title, attrs.metric, attrs.target, status]
empty: "_No quality expectations (performance, availability, security) recorded yet._"
```

## 9. Open questions

Decisions the sources leave open. Answer them before the affected features are built.

```kbx
questions: true
empty: "_No open questions recorded._"
```

## 10. Glossary

```kbx
table: Term
columns: [title, summary]
empty: "_No glossary terms yet._"
```
