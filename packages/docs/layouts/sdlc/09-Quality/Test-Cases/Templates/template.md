# Template: a TestCase page

Add it to the knowledge base, not to this folder: save it as `kb/quality/tests/TC-<short-name>.md` (or create it in `kbx studio`). It then appears in the generated page of this folder and in every document that uses it.

```markdown
---
id: TC-<short-name>
type: TestCase
title: <title>
status: proposed
attrs:
  kind: manual
edges:
  verifies: [FEAT-<feature>]
---

# <title>

## Summary

<summary>

## Steps

<steps>

## Expected result

<expected result>

## Notes
```
