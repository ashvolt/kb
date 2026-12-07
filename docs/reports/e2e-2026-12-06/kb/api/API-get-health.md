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
  method: GET
  path: /health
  rawPath: /health
edges:
  implements:
    - FEAT-check-system-health
  part_of:
    - MOD-health
evidence:
  code:
    - backend/src/server.ts#L10-L10
updated: '2026-12-06'
---

# GET /health

## Summary
<!-- kbx:auto:summary -->
The GET /health endpoint returns a JSON object with a single key "ok" set to true. This endpoint is used to check the health status of the backend server. Anyone can access this endpoint as it does not require any specific permissions.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/health` | express | inline |

**Relationships**

- Part of: [Health](../business/modules/MOD-health.md)

**Evidence**

- `backend/src/server.ts#L10-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Anyone can access this endpoint as it does not require any specific permissions.
- ✅ **code**: `backend/src/server.ts#L10-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
