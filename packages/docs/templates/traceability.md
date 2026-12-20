# Traceability Matrix: {{product.title}}

```kbx
control: Traceability Matrix
```

## Introduction

**Purpose.** This document links each requirement and feature to the screens, APIs, data and tests that deliver and prove it, so gaps are visible. It is written for everyone, including auditors. A row marked **Gap** has a requirement nothing satisfies, or something with no test.

It reads in both directions: sections 1–2 start from what was asked for (requirements, features) and go down to the code; section 4 starts from what a user does on a screen and goes down to the tables. The same thread is in `traceability.csv` next to this document, one row per user action and API, for spreadsheets and audits.

## 1. Requirements → implementation → tests

```kbx
matrix:
  rows: Requirement
  cols: [Feature, Page, Endpoint, TestCase]
  # ^rel = follow the edge backwards: Feature -satisfies-> Requirement, so from a Requirement use ^satisfies
  via: [^satisfies, ^implements, renders, calls, ^verifies]
  depth: 4
empty: "_No requirements yet, so nothing to trace. Until requirements exist, use the feature and API views below._"
```

## 2. Features → screens, APIs, tests

```kbx
matrix:
  rows: Feature
  cols: [Page, Endpoint, Entity, TestCase]
  via: [^implements, renders, calls, reads, writes, ^verifies]
  depth: 4
empty: "_No features yet._"
```

## 3. Screens → APIs → data

```kbx
matrix:
  rows: Page
  cols: [Endpoint, Entity]
  via: [renders, calls, reads, writes]
  depth: 4
```

## 4. User actions → APIs → server checks → data (the thread)

Each row is one thing a user does on a screen and the API it calls: what the form checks before sending, what the server checks, the tables and columns it reads or writes, what the user sees after, and the features, requirements and tests it belongs to. Requirements that no action reaches are listed at the end.

```kbx
thread: Interaction
empty: "_No user actions found yet. Run `kbx discover` on a repository with a UI._"
```
