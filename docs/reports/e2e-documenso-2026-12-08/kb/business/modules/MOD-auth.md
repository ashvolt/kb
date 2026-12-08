---
id: MOD-auth
type: Module
title: Auth
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: auth
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Auth

## Summary
<!-- kbx:auto:summary -->
The Auth module handles authentication-related operations such as signing up, resetting passwords, and forgot password requests. It is used by various API endpoints and pages including signup, password reset, and forgot password functionalities. The module is integrated with multiple API routes and user interface pages, ensuring a cohesive user experience across different authentication processes.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [ANY /api/auth/:param](../../api/API-any-api-auth-by-id.md), [POST /api/auth/forgot-password](../../api/API-post-api-auth-forgot-password.md), [POST /api/auth/reset-password](../../api/API-post-api-auth-reset-password.md), [POST /api/auth/signup](../../api/API-post-api-auth-signup.md), [Reset Password Page](../../ux/pages/PAGE-auth-reset-detail.md), [Reset Page](../../ux/pages/PAGE-auth-reset.md), [Forgot Password Page](../../ux/pages/PAGE-forgot-password.md)

```mermaid
flowchart LR
  MOD_auth{{"Auth"}}
  API_any_api_auth_by_id(["ANY /api/auth/:param"])
  API_post_api_auth_forgot_password(["POST /api/auth/forgot-password"])
  API_post_api_auth_reset_password(["POST /api/auth/reset-password"])
  API_post_api_auth_signup(["POST /api/auth/signup"])
  PAGE_auth_reset_detail[["Reset Password Page"]]
  PAGE_auth_reset[["Reset Page"]]
  PAGE_forgot_password[["Forgot Password Page"]]
  API_any_api_auth_by_id -.->|part of| MOD_auth
  API_post_api_auth_forgot_password -.->|part of| MOD_auth
  API_post_api_auth_reset_password -.->|part of| MOD_auth
  API_post_api_auth_signup -.->|part of| MOD_auth
  PAGE_auth_reset_detail -.->|part of| MOD_auth
  PAGE_auth_reset -.->|part of| MOD_auth
  PAGE_forgot_password -.->|part of| MOD_auth
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Display reset password error](../../functional/features/FEAT-display-reset-password-error.md)
- [Request password reset](../../functional/features/FEAT-request-password-reset.md)
- [Reset password](../../functional/features/FEAT-reset-password.md)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
