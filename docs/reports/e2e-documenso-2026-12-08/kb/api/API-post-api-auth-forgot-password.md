---
id: API-post-api-auth-forgot-password
type: Endpoint
title: POST /api/auth/forgot-password
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: /api/auth/forgot-password
  rawPath: /api/auth/forgot-password
  request:
    body:
      - email
  responses:
    - 200
    - 400
    - 500
edges:
  implements:
    - FEAT-request-password-reset
  part_of:
    - MOD-auth
evidence:
  code:
    - apps/web/pages/api/auth/forgot-password.ts#L1-L64
updated: '2026-12-07'
---

# POST /api/auth/forgot-password

## Summary
<!-- kbx:auto:summary -->
This endpoint handles password reset requests. When a user submits their email, the system checks if the email is valid and if a user exists with that email. If a valid user is found, the system generates a unique token and sends a password reset email. If no existing reset token is found within the last hour, a new token is created and sent. If any issues occur, the user receives a 500 error. This endpoint is used when a user initiates a password reset process.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/auth/forgot-password` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `email`
- **Responses:** `200`, `400`, `500`

**Relationships**

- Part of: [Auth](../business/modules/MOD-auth.md)
- Used by: [ForgotPassword](../ux/components/CMP-forgot-password.md)

**Evidence**

- `apps/web/pages/api/auth/forgot-password.ts#L1-L64`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: If any issues occur, the user receives a 500 error.
- ✅ **code**: `apps/web/pages/api/auth/forgot-password.ts#L1-L64` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
