---
id: PAGE-500
type: Page
title: Custom500
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: Custom500
  framework: nextjs-pages
  rawRoute: /500
  route: /500
edges:
  implements:
    - FEAT-redirect-to-home
  part_of:
    - MOD-errors
  renders:
    - CMP-custom500
evidence:
  code:
    - apps/web/pages/500.jsx#L1-L34
updated: '2026-12-07'
---

# Custom500

## Summary
<!-- kbx:auto:summary -->
The Custom500 page handles the 500 Internal Server Error response. It renders a custom 500 error page with a Documenso logo and a "Back to home" button. The page includes a link to the home page for navigation.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/500`
- **Component:** `Custom500`

**Relationships**

- Renders: [Custom500](../components/CMP-custom500.md)
- Part of: [Errors](../../business/modules/MOD-errors.md)

```mermaid
flowchart LR
  PAGE_500[["Custom500"]]
  CMP_custom500["Custom500"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  PAGE_500 -->|renders| CMP_custom500
  CMP_custom500 -->|renders| CMP_button
  CMP_custom500 -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/500.jsx#L1-L34`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/500.jsx#L1-L34` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
