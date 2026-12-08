---
id: CMP-reset-page
type: Component
title: ResetPage
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-logo
evidence:
  code:
    - apps/web/pages/auth/reset/index.tsx#L4-L20
updated: '2026-12-07'
---

# ResetPage

## Summary
<!-- kbx:auto:summary -->
ResetPage is a component that renders the logo and a reset password heading along with an error message indicating an invalid token. It is used on the password reset page. The component simply displays these elements without any interactive functionality.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Logo](CMP-logo.md)
- Used by: [Reset Page](../pages/PAGE-auth-reset.md)

```mermaid
flowchart LR
  CMP_reset_page["ResetPage"]
  CMP_logo["Logo"]
  CMP_reset_page -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/auth/reset/index.tsx#L4-L20`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/auth/reset/index.tsx#L4-L20` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
