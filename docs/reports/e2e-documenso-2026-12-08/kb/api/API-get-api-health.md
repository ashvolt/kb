---
id: API-get-api-health
type: Endpoint
title: GET /api/health
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: GET
  path: /api/health
  rawPath: /api/health
  responses:
    - 200
edges:
  part_of:
    - MOD-health
evidence:
  code:
    - apps/web/pages/api/health.ts#L1-L16
updated: '2026-12-07'
---

# GET /api/health

## Summary
<!-- kbx:auto:summary -->
This endpoint, `/api/health`, returns a 200 status code to indicate that the service is up and running. It uses a simple database query to fetch a user record to ensure the service is healthy. The response includes a message confirming the API is operational. This endpoint is part of the health module and is used for uptime monitoring and zero-downtime-deploy scenarios.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/health` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`

**Relationships**

- Part of: [Health](../business/modules/MOD-health.md)

**Evidence**

- `apps/web/pages/api/health.ts#L1-L16`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/health.ts#L1-L16` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
