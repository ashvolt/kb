---
id: MOD-health
type: Module
title: Health
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: health
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Health

## Summary
<!-- kbx:auto:summary -->
The Health module is part of the Documenso Monorepo and is used by the `GET /api/health` endpoint. This endpoint provides a health check for the system, indicating its operational status.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [GET /api/health](../../api/API-get-api-health.md)

```mermaid
flowchart LR
  MOD_health{{"Health"}}
  API_get_api_health(["GET /api/health"])
  API_get_api_health -.->|part of| MOD_health
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
