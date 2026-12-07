---
id: CMP-custom500
type: Component
title: Custom500
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-redirect-to-home
  renders:
    - CMP-button
    - CMP-logo
evidence:
  code:
    - apps/web/pages/500.jsx#L7-L33
updated: '2026-12-07'
---

# Custom500

## Summary
<!-- kbx:auto:summary -->
Custom500 is a component that renders a 500 error page with a logo and a "Back to home" button. It is used on the 500 error page and includes a link to the homepage with the company logo and a descriptive message about an error. The page is styled with a black background and white text, and the button is styled as secondary.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md)
- Used by: [Custom500](../pages/PAGE-500.md)

```mermaid
flowchart LR
  CMP_custom500["Custom500"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_custom500 -->|renders| CMP_button
  CMP_custom500 -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/500.jsx#L7-L33`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/500.jsx#L7-L33` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
