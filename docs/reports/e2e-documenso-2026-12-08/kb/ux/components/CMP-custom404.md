---
id: CMP-custom404
type: Component
title: Custom404
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-navigate-to-home
  renders:
    - CMP-button
    - CMP-logo
evidence:
  code:
    - apps/web/pages/404.jsx#L6-L36
updated: '2026-12-07'
---

# Custom404

## Summary
<!-- kbx:auto:summary -->
The Custom404 component renders a 404 error page with a logo and a back-to-home button. It includes a link to the homepage and a message indicating that the requested page was not found. The component uses the Logo and Button components to display the application's logo and a navigation button, respectively.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md)
- Used by: [Custom404](../pages/PAGE-404.md)

```mermaid
flowchart LR
  CMP_custom404["Custom404"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_custom404 -->|renders| CMP_button
  CMP_custom404 -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/404.jsx#L6-L36`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/404.jsx#L6-L36` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
