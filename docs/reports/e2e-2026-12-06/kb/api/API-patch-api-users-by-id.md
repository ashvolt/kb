---
id: API-patch-api-users-by-id
type: Endpoint
title: 'PATCH /api/users/:param'
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: PATCH
  path: '/api/users/:param'
  rawPath: '/api/users/:id'
edges:
  implements:
    - FEAT-promote-a-user
  part_of:
    - MOD-users
  writes:
    - ENT-user
evidence:
  code:
    - backend/src/routes/users.ts#L6-L6
  runtime:
    - called by “Make manager” on /admin/users
updated: '2026-12-06'
---

# PATCH /api/users/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows updating a specific user by their ID. When a PATCH request is made to `/api/users/:id`, the system updates the corresponding user record in the database with the new data provided in the request body. The endpoint writes directly to the `User` entity and is used by the `UsersPage`. Note that the code does not include additional validation or permission checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `PATCH` | `/api/users/:param` | express | inline |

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states that the endpoint writes directly to the `User` entity, but the code shows it updates the `User` record in the database.
- ✅ **code**: `backend/src/routes/users.ts#L6-L6` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
