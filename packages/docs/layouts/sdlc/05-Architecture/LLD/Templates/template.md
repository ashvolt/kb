# Template: a Endpoint page

Add it to the knowledge base, not to this folder: save it as `kb/api/API-<short-name>.md` (or create it in `kbx studio`). It then appears in the generated page of this folder and in every document that uses it.

```markdown
---
id: API-<short-name>
type: Endpoint
title: <title>
status: proposed
attrs:
  method: POST
  path: /api/<resource>
---

# <title>

## Summary

<summary>

## Request

<request>

## Responses

<responses>

## Notes
```
