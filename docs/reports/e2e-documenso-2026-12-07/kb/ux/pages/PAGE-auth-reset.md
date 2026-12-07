---
id: PAGE-auth-reset
type: Page
title: Reset Page
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: ResetPage
  framework: nextjs-pages
  rawRoute: /auth/reset
  route: /auth/reset
edges:
  implements:
    - FEAT-display-reset-password-error
  part_of:
    - MOD-auth
  renders:
    - CMP-reset-page
evidence:
  code:
    - apps/web/pages/auth/reset/index.tsx#L1-L21
updated: '2026-12-07'
---

# Reset Page

## Summary
<!-- kbx:auto:summary -->
The Reset Page (`/auth/reset`) is a component that renders a password reset interface. It displays a logo and a message indicating that the provided token is invalid, prompting the user to try again. This page is part of the authentication module and is used when a user attempts to reset their password with an invalid token.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/auth/reset`
- **Component:** `ResetPage`

**Relationships**

- Renders: [ResetPage](../components/CMP-reset-page.md)
- Part of: [Auth](../../business/modules/MOD-auth.md)

```mermaid
flowchart LR
  PAGE_auth_reset[["Reset Page"]]
  CMP_reset_page["ResetPage"]
  CMP_logo["Logo"]
  PAGE_auth_reset -->|renders| CMP_reset_page
  CMP_reset_page -->|renders| CMP_logo
```

**Evidence**

- `apps/web/pages/auth/reset/index.tsx#L1-L21`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/auth/reset/index.tsx#L1-L21` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
