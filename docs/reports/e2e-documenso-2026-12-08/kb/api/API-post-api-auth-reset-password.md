---
id: API-post-api-auth-reset-password
type: Endpoint
title: POST /api/auth/reset-password
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: /api/auth/reset-password
  rawPath: /api/auth/reset-password
  request:
    body:
      - token
      - password
  responses:
    - 200
    - 400
    - 404
    - 500
edges:
  implements:
    - FEAT-reset-password
  part_of:
    - MOD-auth
evidence:
  code:
    - apps/web/pages/api/auth/reset-password.ts#L1-L70
updated: '2026-12-07'
---

# POST /api/auth/reset-password

## Summary
<!-- kbx:auto:summary -->
This endpoint handles password reset requests. When a user submits a valid reset token and a new password, the system verifies the token, checks that the new password is different from the old one, and updates the user's password in the database. If successful, it sends a confirmation email and returns a success message. If any validation fails, it returns an appropriate error message. Users who have lost their password can use this endpoint to reset it.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/auth/reset-password` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `token`, `password`
- **Responses:** `200`, `400`, `404`, `500`

**Relationships**

- Part of: [Auth](../business/modules/MOD-auth.md)
- Used by: [ResetPassword](../ux/components/CMP-reset-password.md)

**Evidence**

- `apps/web/pages/api/auth/reset-password.ts#L1-L70`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The system does not check that the new password is different from the old one.
- ✅ **code**: `apps/web/pages/api/auth/reset-password.ts#L1-L70` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
