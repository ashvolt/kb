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
updated: '2026-12-05'
---

# Health

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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

## Notes
<!-- Free text for everyone. Tools never write here. -->
