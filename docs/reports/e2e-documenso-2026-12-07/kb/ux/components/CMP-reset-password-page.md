---
id: CMP-reset-password-page
type: Component
title: ResetPasswordPage
status: needs-review
confidence: 0.3
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-reset-password
evidence:
  code:
    - 'apps/web/pages/auth/reset/[token].tsx#L5-L14'
updated: '2026-12-07'
---

# ResetPasswordPage

## Summary
<!-- kbx:auto:summary -->
The ResetPasswordPage component renders the ResetPassword component and includes a title for the page. It does not include any form fields or direct user interactions but calls the API endpoint `/api/auth/reset-password` to handle password reset requests. This component is used on the Reset Password Page and renders a logo and a button, though the specific details of these elements are not shown in the provided code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [ResetPassword](CMP-reset-password.md)
- Used by: [Reset Password Page](../pages/PAGE-auth-reset-detail.md)

```mermaid
flowchart LR
  CMP_reset_password_page["ResetPasswordPage"]
  CMP_reset_password["ResetPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_reset_password(["POST /api/auth/reset-password"])
  CMP_reset_password_page -->|renders| CMP_reset_password
  CMP_reset_password -->|renders| CMP_button
  CMP_reset_password -->|renders| CMP_logo
  CMP_reset_password -->|calls| API_post_api_auth_reset_password
```

**Evidence**

- `apps/web/pages/auth/reset/[token].tsx#L5-L14`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ❌ **critique**: summary is not supported by the code: The summary states the component calls an API endpoint, which is not shown in the code.; The summary mentions a logo and a button, which are not present in the provided code.
- ✅ **code**: `apps/web/pages/auth/reset/[token].tsx#L5-L14` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
