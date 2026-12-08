# Test Strategy: {{product.title}}

```kbx
control: Test Strategy
```

## 1. Introduction

**Purpose.** This document sets out how {{product.title}} is tested: what is in scope, what is already covered, the scenarios that follow from the specification, and the quality gates a release must pass. It is written for SDETs, QA leads and delivery heads.

**Scope.**

```kbx
scope: true
```

## 2. Approach

- **API tests** check each API against the status codes and access checks its code shows (section 4).
- **End-to-end tests** follow each feature's use case: the main flow, then each alternative and error flow (section 4).
- **Acceptance tests** prove the acceptance criteria of each approved feature.
- **Regression:** `kbx verify` re-checks the KB against the code on every change; pages whose code changed are marked for review.

## 3. Coverage today

```kbx
coverage: { type: Requirement, rel: verifies }
```

```kbx
coverage: { type: Feature, rel: verifies }
```

```kbx
coverage: { type: Endpoint, rel: verifies }
```

```kbx
coverage: { type: Page, rel: verifies }
```

## 4. Test scenarios from the specification

Scenarios that follow from what the KB records: each status code and access check of an API, and each flow of a feature's use case. Turn them into test cases (`TestCase` pages) as they are automated.

```kbx
testideas: true
empty: "_No scenarios yet: they appear once APIs show status codes or features have use cases._"
```

## 5. Test inventory

```kbx
table: TestCase
columns: [title, attrs.kind, attrs.automation, edges.verifies, status]
empty: "_No test cases recorded yet._"
```

## 6. Quality gates

```kbx
table: QualityGate
columns: [title, attrs.metric, attrs.threshold, status]
empty: "_No quality gates defined yet._"
```

## 7. Non-functional and security

```kbx
table: { type: [NFR, SecurityControl] }
columns: [title, type, attrs.metric, attrs.target, attrs.standard]
empty: "_No NFRs or security controls defined yet._"
```
