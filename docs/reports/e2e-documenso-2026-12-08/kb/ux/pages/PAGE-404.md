---
id: PAGE-404
type: Page
title: Custom404
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: Custom404
  framework: nextjs-pages
  rawRoute: /404
  route: /404
edges:
  implements:
    - FEAT-navigate-to-home
  part_of:
    - MOD-errors
  renders:
    - CMP-custom404
evidence:
  code:
    - apps/web/pages/404.jsx#L1-L37
updated: '2026-12-07'
---

# Custom404

## Summary
<!-- kbx:auto:summary -->
The Custom404 page handles 404 errors by displaying a user-friendly message and a "Back to home" button. It includes a logo and the application name at the top, and centers the main content in the middle of the screen. The page provides a clear and simple interface to guide users back to the homepage.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/404`
- **Component:** `Custom404`

**Relationships**

- Renders: [Custom404](../components/CMP-custom404.md)
- Part of: [Errors](../../business/modules/MOD-errors.md)

```mermaid
flowchart LR
  PAGE_404[["Custom404"]]
  CMP_custom404["Custom404"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  PAGE_404 -->|renders| CMP_custom404
  CMP_custom404 -->|renders| CMP_button
  CMP_custom404 -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/404.jsx#L1-L37`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/404.jsx#L1-L37` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
