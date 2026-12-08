---
id: PAGE-forgot-password
type: Page
title: Forgot Password Page
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ux
attrs:
  component: ForgotPasswordPage
  framework: nextjs-pages
  rawRoute: /forgot-password
  route: /forgot-password
edges:
  implements:
    - FEAT-request-password-reset
  part_of:
    - MOD-auth
  renders:
    - CMP-forgot-password-page
evidence:
  code:
    - apps/web/pages/forgot-password.tsx#L1-L33
updated: '2026-12-07'
---

# Forgot Password Page

## Summary
<!-- kbx:auto:summary -->
The Forgot Password Page allows users to initiate a password reset process. It is accessible via the `/forgot-password` route and renders the `ForgotPasswordPage` component. This page is part of the authentication module and is used when a user needs to reset their password. The page checks if the user is already logged in; if so, it redirects them to the dashboard. If not, it proceeds to render the forgot password form.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/forgot-password`
- **Component:** `ForgotPasswordPage`

**Relationships**

- Renders: [ForgotPasswordPage](../components/CMP-forgot-password-page.md)
- Part of: [Auth](../../business/modules/MOD-auth.md)

```mermaid
flowchart LR
  PAGE_forgot_password[["Forgot Password Page"]]
  CMP_forgot_password_page["ForgotPasswordPage"]
  CMP_forgot_password["ForgotPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_forgot_password(["POST /api/auth/forgot-password"])
  PAGE_forgot_password -->|renders| CMP_forgot_password_page
  CMP_forgot_password_page -->|renders| CMP_forgot_password
  CMP_forgot_password -->|renders| CMP_button
  CMP_forgot_password -->|renders| CMP_logo
  CMP_forgot_password -->|calls| API_post_api_auth_forgot_password
```

**Evidence**

- `apps/web/pages/forgot-password.tsx#L1-L33`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/forgot-password.tsx#L1-L33` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
