---
id: API-get-api-users
type: Endpoint
title: GET /api/users
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: GET
  path: /api/users
  rawPath: /api/users
edges:
  implements:
    - FEAT-view-user-list
  part_of:
    - MOD-users
  reads:
    - ENT-user
evidence:
  code:
    - backend/src/routes/users.ts#L5-L5
  runtime:
    - called from /admin/users
updated: '2026-12-06'
---

# GET /api/users

## Summary
<!-- kbx:auto:summary -->
The GET /api/users endpoint retrieves a list of all users from the database and returns it as JSON. This endpoint is used by the UsersPage component to fetch user data. The endpoint reads from the User entity and returns all user records.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/users` | express | inline |

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Reads: [User](../data/entities/ENT-user.md)
- Used by: [UsersPage](../ux/components/CMP-users-page.md)

```mermaid
flowchart LR
  API_get_api_users(["GET /api/users"])
  ENT_user[("User")]
  API_get_api_users -->|reads| ENT_user
```

**Evidence**

- `backend/src/routes/users.ts#L5-L5`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint retrieves a list of all users from the database and returns it as JSON.
- ✅ **code**: `backend/src/routes/users.ts#L5-L5` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
