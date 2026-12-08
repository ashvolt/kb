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
    - PRD-sample-app
updated: '2026-12-07'
---

# Health

## Summary
<!-- kbx:auto:summary -->
The Health module provides a status check endpoint accessible via `GET /health`. This endpoint is used to verify the health of the application, ensuring that critical services are functioning correctly. The module is part of the Sample App and is utilized by the API endpoint `GET /health`.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Sample App](../products/PRD-sample-app.md)
- Used by: [GET /health](../../api/API-get-health.md)

```mermaid
flowchart LR
  MOD_health{{"Health"}}
  API_get_health(["GET /health"])
  API_get_health -.->|part of| MOD_health
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Monitor system health](../../functional/features/FEAT-monitor-system-health.md)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
