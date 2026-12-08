---
id: CMP-forgot-password
type: Component
title: ForgotPassword
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  calls:
    - API-post-api-auth-forgot-password
  implements:
    - FEAT-request-password-reset
  renders:
    - CMP-button
    - CMP-logo
evidence:
  code:
    - apps/web/components/forgot-password.tsx#L13-L115
    - apps/web/components/forgot-password.tsx#L19-L25
updated: '2026-12-07'
---

# ForgotPassword

## Summary
<!-- kbx:auto:summary -->
The `ForgotPassword` component handles the process of requesting a password reset. It renders a form with an email input field and a submit button, and upon submission, it sends a POST request to the `/api/auth/forgot-password` endpoint. If the request is successful, it displays a message indicating that a reset link has been sent. If the request fails, it shows appropriate error messages based on the HTTP status code. The component also includes a link to return to the login page.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md)
- Calls: [POST /api/auth/forgot-password](../../api/API-post-api-auth-forgot-password.md)
- Used by: [ForgotPasswordPage](CMP-forgot-password-page.md)

```mermaid
flowchart LR
  CMP_forgot_password["ForgotPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_forgot_password(["POST /api/auth/forgot-password"])
  CMP_forgot_password -->|renders| CMP_button
  CMP_forgot_password -->|renders| CMP_logo
  CMP_forgot_password -->|calls| API_post_api_auth_forgot_password
```

**Evidence**

- `apps/web/components/forgot-password.tsx#L13-L115`
- `apps/web/components/forgot-password.tsx#L19-L25`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: If the request status is 400, the component shows a message saying 'Password reset requested.' instead of an error.
- ✅ **code**: `apps/web/components/forgot-password.tsx#L13-L115` exists
- ✅ **code**: `apps/web/components/forgot-password.tsx#L19-L25` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
