---
id: API-patch-api-users
type: Endpoint
title: PATCH /api/users
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  auth:
    - 'getUserFromToken(req, res)'
  framework: nextjs-pages
  method: PATCH
  path: /api/users
  rawPath: /api/users
  request:
    body:
      - password
      - name
  responses:
    - 200
edges:
  part_of:
    - MOD-users
  writes:
    - ENT-user
evidence:
  code:
    - apps/web/pages/api/users/index.ts#L1-L54
updated: '2026-12-07'
---

# PATCH /api/users

## Summary
<!-- kbx:auto:summary -->
The `PATCH /api/users` endpoint updates user information. It requires a valid user token to authenticate. If a new password is provided, it must be at least 6 characters long and is then hashed before updating the user's password and name in the database. Validation checks ensure the email is not empty and the password meets the length requirement.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `PATCH` | `/api/users` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `password`, `name`
- **Responses:** `200`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Writes: [User](../data/entities/ENT-user.md)

```mermaid
flowchart LR
  API_patch_api_users(["PATCH /api/users"])
  ENT_user[("User")]
  API_patch_api_users -->|writes| ENT_user
```

**Evidence**

- `apps/web/pages/api/users/index.ts#L1-L54`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation checks ensure the email is not empty and the password meets the length requirement.
- ✅ **code**: `apps/web/pages/api/users/index.ts#L1-L54` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
