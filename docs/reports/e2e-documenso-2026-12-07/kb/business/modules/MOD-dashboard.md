---
id: MOD-dashboard
type: Module
title: Dashboard
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: dashboard
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Dashboard

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [Dashboard Page](../../ux/pages/PAGE-dashboard.md)

```mermaid
flowchart LR
  MOD_dashboard{{"Dashboard"}}
  PAGE_dashboard[["Dashboard Page"]]
  PAGE_dashboard -.->|part of| MOD_dashboard
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [View document statistics](../../functional/features/FEAT-view-document-statistics.md)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
