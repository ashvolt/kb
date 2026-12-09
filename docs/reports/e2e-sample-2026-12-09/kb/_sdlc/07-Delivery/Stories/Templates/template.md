# Template: a Story page

Add it to the knowledge base, not to this folder: save it as `kb/delivery/stories/STORY-<short-name>.md` (or create it in `kbx studio`). It then appears in the generated page of this folder and in every document that uses it.

```markdown
---
id: STORY-<short-name>
type: Story
title: <title>
status: proposed
attrs:
  state: backlog
edges:
  part_of: [EPIC-<epic>]
---

# <title>

## Story

<story>

## Acceptance criteria

<acceptance criteria>

## Notes
```
