---
id: API-get-health
type: Endpoint
title: GET /health
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  handlerChain:
    - GET /health
  method: GET
  path: /health
  rawPath: /health
  responses:
    - 200
edges:
  part_of:
    - MOD-health
evidence:
  code:
    - backend/src/server.ts#L10-L10
updated: '2026-12-09'
---

# GET /health

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/health` | express | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`

**Relationships**

- Part of: [Health](../business/modules/MOD-health.md)

**Evidence**

- `backend/src/server.ts#L10-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **thread**: no screen or action in the scanned UI calls it (other clients, jobs, or unused?)
- ✅ **code**: `backend/src/server.ts#L10-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
