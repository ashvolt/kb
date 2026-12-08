# Traceability Matrix: {{product.title}}

```kbx
control: Traceability Matrix
```

## Introduction

**Purpose.** This document links each requirement and feature to the screens, APIs, data and tests that deliver and prove it, so gaps are visible. It is written for everyone, including auditors. ⚠️ marks a gap: a requirement nothing satisfies, or something with no test.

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
