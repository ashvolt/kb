# Template: a Task page

Add it to the knowledge base, not to this folder: save it as `kb/delivery/tasks/TASK-<short-name>.md` (or create it in `kbx studio`). It then appears in the generated page of this folder and in every document that uses it.

```markdown
---
id: TASK-<short-name>
type: Task
title: <title>
status: proposed
attrs:
  state: backlog
edges:
  part_of: [STORY-<story>]
---

# <title>

## Summary

<summary>

## Done when

<done when>

## Notes
```
