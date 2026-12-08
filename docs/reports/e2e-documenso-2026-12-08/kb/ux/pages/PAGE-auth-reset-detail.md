---
id: PAGE-auth-reset-detail
type: Page
title: Reset Password Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: ResetPasswordPage
  framework: nextjs-pages
  rawRoute: '/auth/reset/[token]'
  route: '/auth/reset/:param'
edges:
  implements:
    - FEAT-reset-password
  part_of:
    - MOD-auth
  renders:
    - CMP-reset-password-page
evidence:
  code:
    - 'apps/web/pages/auth/reset/[token].tsx#L1-L31'
updated: '2026-12-07'
---

# Reset Password Page

## Summary
<!-- kbx:auto:summary -->
The Reset Password Page allows users to reset their password by entering a token received via email. This page is accessible via the route `/auth/reset/:param`. It renders the `ResetPassword` component, which includes a form for entering a new password. The page uses server-side rendering to check if the user is already logged in; if so, it redirects them to the dashboard. No specific validation or permission checks are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/auth/reset/:param`
- **Component:** `ResetPasswordPage`

**Relationships**

- Renders: [ResetPasswordPage](../components/CMP-reset-password-page.md)
- Part of: [Auth](../../business/modules/MOD-auth.md)

```mermaid
flowchart LR
  PAGE_auth_reset_detail[["Reset Password Page"]]
  CMP_reset_password_page["ResetPasswordPage"]
  CMP_reset_password["ResetPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_reset_password(["POST /api/auth/reset-password"])
  PAGE_auth_reset_detail -->|renders| CMP_reset_password_page
  CMP_reset_password_page -->|renders| CMP_reset_password
  CMP_reset_password -->|renders| CMP_button
  CMP_reset_password -->|renders| CMP_logo
  CMP_reset_password -->|calls| API_post_api_auth_reset_password
```

**Evidence**

- `apps/web/pages/auth/reset/[token].tsx#L1-L31`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: No specific validation or permission checks are visible in the code.
- ✅ **code**: `apps/web/pages/auth/reset/[token].tsx#L1-L31` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
