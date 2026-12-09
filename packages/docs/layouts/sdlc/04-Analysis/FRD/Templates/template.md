# Template: a Feature page

Add it to the knowledge base, not to this folder: save it as `kb/functional/features/FEAT-<short-name>.md` (or create it in `kbx studio`). It then appears in the generated page of this folder and in every document that uses it.

```markdown
---
id: FEAT-<short-name>
type: Feature
title: <title>
status: proposed
edges:
  satisfies: [REQ-<requirement>]
---

# <title>

## Summary

<summary>

## Acceptance criteria

<acceptance criteria>

## Notes
```
