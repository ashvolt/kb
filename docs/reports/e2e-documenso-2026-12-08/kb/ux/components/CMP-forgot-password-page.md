---
id: CMP-forgot-password-page
type: Component
title: ForgotPasswordPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-forgot-password
evidence:
  code:
    - apps/web/pages/forgot-password.tsx#L6-L15
updated: '2026-12-07'
---

# ForgotPasswordPage

## Summary
<!-- kbx:auto:summary -->
The `ForgotPasswordPage` component renders the `ForgotPassword` component and includes a logo and a button. It calls the `POST /api/auth/forgot-password` API endpoint when the forgot password process is initiated. This component is used on the "Forgot Password" page. The page title is set to "Forgot Password | Documenso."
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [ForgotPassword](CMP-forgot-password.md)
- Used by: [Forgot Password Page](../pages/PAGE-forgot-password.md)

```mermaid
flowchart LR
  CMP_forgot_password_page["ForgotPasswordPage"]
  CMP_forgot_password["ForgotPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_forgot_password(["POST /api/auth/forgot-password"])
  CMP_forgot_password_page -->|renders| CMP_forgot_password
  CMP_forgot_password -->|renders| CMP_button
  CMP_forgot_password -->|renders| CMP_logo
  CMP_forgot_password -->|calls| API_post_api_auth_forgot_password
```

**Evidence**

- `apps/web/pages/forgot-password.tsx#L6-L15`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary incorrectly states that the `ForgotPasswordPage` component includes a logo and a button.
- ✅ **code**: `apps/web/pages/forgot-password.tsx#L6-L15` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
