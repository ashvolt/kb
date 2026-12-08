---
id: MOD-errors
type: Module
title: Errors
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: errors
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Errors

## Summary
<!-- kbx:auto:summary -->
The Errors module handles custom error pages, specifically for 404 and 500 errors. Custom404 and Custom500 pages are part of this module, providing tailored error messages and experiences for users encountering these issues.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [Custom404](../../ux/pages/PAGE-404.md), [Custom500](../../ux/pages/PAGE-500.md)

```mermaid
flowchart LR
  MOD_errors{{"Errors"}}
  PAGE_404[["Custom404"]]
  PAGE_500[["Custom500"]]
  PAGE_404 -.->|part of| MOD_errors
  PAGE_500 -.->|part of| MOD_errors
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
