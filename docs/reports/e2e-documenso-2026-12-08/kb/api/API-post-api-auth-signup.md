---
id: API-post-api-auth-signup
type: Endpoint
title: POST /api/auth/signup
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: /api/auth/signup
  rawPath: /api/auth/signup
  request:
    body:
      - email
      - password
      - source
  responses:
    - 201
    - 400
    - 409
edges:
  part_of:
    - MOD-auth
evidence:
  code:
    - apps/web/pages/api/auth/signup.ts#L1-L57
updated: '2026-12-07'
---

# POST /api/auth/signup

## Summary
<!-- kbx:auto:summary -->
This endpoint handles user sign-up requests. It validates the provided email and password, checks for existing users with the same email, and creates a new user if the email is unique. The endpoint requires a POST request to `/api/auth/signup` and expects a JSON body with `email`, `password`, and `source` fields. Validation includes checking the email format and password length, and it returns appropriate HTTP status codes and messages for validation errors or existing user conflicts.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/auth/signup` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `email`, `password`, `source`
- **Responses:** `201`, `400`, `409`

**Relationships**

- Part of: [Auth](../business/modules/MOD-auth.md)

**Evidence**

- `apps/web/pages/api/auth/signup.ts#L1-L57`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/auth/signup.ts#L1-L57` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
