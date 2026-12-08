---
id: API-patch-api-users-by-id
type: Endpoint
title: 'PATCH /api/users/:param'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: PATCH
  path: '/api/users/:param'
  rawPath: '/api/users/:id'
  request:
    path:
      - id
    bodyPassThrough: true
  responses:
    - 200
edges:
  implements:
    - FEAT-promote-a-user-to-manager
  part_of:
    - MOD-users
  writes:
    - ENT-user
evidence:
  code:
    - backend/src/routes/users.ts#L6-L6
updated: '2026-12-07'
---

# PATCH /api/users/:param

## Summary
<!-- kbx:auto:summary -->
This PATCH endpoint updates a specific user by their ID. The endpoint receives the user ID via path parameters and the updated user data in the request body. It returns a `200` status code upon successful update. The endpoint is part of the Users module and writes to the User entity. No validation or permissions checks are visible in the provided code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `PATCH` | `/api/users/:param` | express | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Request body:** the whole body is passed on (fields not listed in the handler)
- **Responses:** `200`

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Writes: [User](../data/entities/ENT-user.md)
- Used by: [UsersPage](../ux/components/CMP-users-page.md)

```mermaid
flowchart LR
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  ENT_user[("User")]
  API_patch_api_users_by_id -->|writes| ENT_user
```

**Evidence**

- `backend/src/routes/users.ts#L6-L6`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: No validation or permissions checks are visible in the provided code.
- ✅ **code**: `backend/src/routes/users.ts#L6-L6` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
