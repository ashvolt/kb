---
id: CMP-reset-password
type: Component
title: ResetPassword
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  calls:
    - API-post-api-auth-reset-password
  implements:
    - FEAT-reset-password
  renders:
    - CMP-button
    - CMP-logo
evidence:
  code:
    - apps/web/components/reset-password.tsx#L24-L143
    - apps/web/components/reset-password.tsx#L40-L46
updated: '2026-12-07'
---

# ResetPassword

## Summary
<!-- kbx:auto:summary -->
The ResetPassword component handles the password reset process. It renders a form with fields for a new password and confirmation, and a button to submit the form. Upon submission, it sends a POST request to `/api/auth/reset-password` with the new password and a token. If the password reset is successful, a success message is displayed, and the user is redirected to the login page after a 3-second delay. Validation ensures that the password and confirmation match, and required fields are filled. No special permissions or side effects are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md)
- Calls: [POST /api/auth/reset-password](../../api/API-post-api-auth-reset-password.md)
- Used by: [ResetPasswordPage](CMP-reset-password-page.md)

```mermaid
flowchart LR
  CMP_reset_password["ResetPassword"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  API_post_api_auth_reset_password(["POST /api/auth/reset-password"])
  CMP_reset_password -->|renders| CMP_button
  CMP_reset_password -->|renders| CMP_logo
  CMP_reset_password -->|calls| API_post_api_auth_reset_password
```

**Evidence**

- `apps/web/components/reset-password.tsx#L24-L143`
- `apps/web/components/reset-password.tsx#L40-L46`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation ensures that the password and confirmation match, and required fields are filled.
- ✅ **code**: `apps/web/components/reset-password.tsx#L24-L143` exists
- ✅ **code**: `apps/web/components/reset-password.tsx#L40-L46` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
