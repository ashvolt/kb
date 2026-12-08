---
id: API-get-health
type: Endpoint
title: GET /health
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: GET
  path: /health
  rawPath: /health
  responses:
    - 200
edges:
  implements:
    - FEAT-monitor-system-health
  part_of:
    - MOD-health
evidence:
  code:
    - backend/src/server.ts#L10-L10
updated: '2026-12-07'
---

# GET /health

## Summary
<!-- kbx:auto:summary -->
The GET /health endpoint checks the health of the backend server. It returns a JSON response with `{ "ok": true }` when the server is healthy. This endpoint is part of the health module and is used to verify the server's status.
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
- ✅ **code**: `backend/src/server.ts#L10-L10` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
