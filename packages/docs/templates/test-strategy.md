# Test Strategy: {{product.title}}

> **Audience:** SDET, QA leads, delivery heads.

## 1. Coverage

```kbx
coverage: { type: Requirement, rel: verifies }
```

```kbx
coverage: { type: Endpoint, rel: verifies }
```

```kbx
coverage: { type: Page, rel: verifies }
```

## 2. Test inventory

```kbx
table: TestCase
columns: [title, attrs.kind, attrs.automation, edges.verifies, status]
empty: "_No test cases recorded yet._"
```

## 3. Quality gates

```kbx
table: QualityGate
columns: [title, attrs.metric, attrs.threshold, status]
empty: "_No quality gates defined yet._"
```

## 4. Non-functional and security

```kbx
table: { type: [NFR, SecurityControl] }
columns: [title, type, attrs.metric, attrs.target, attrs.standard]
empty: "_No NFRs or security controls defined yet._"
```
