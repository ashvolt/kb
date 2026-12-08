---
id: API-get-api-users
type: Endpoint
title: GET /api/users
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: GET
  path: /api/users
  rawPath: /api/users
  responses:
    - 200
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
updated: '2026-12-07'
---

# GET /api/users

## Summary
<!-- kbx:auto:summary -->
The GET /api/users endpoint retrieves a list of all users and returns it as a JSON response. This endpoint is part of the Users module and reads data from the User entity. It is used by the UsersPage component to display user information. The endpoint does not require any specific permissions or validation and simply returns a 200 OK response with the user data.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/users` | express | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint does not require any specific permissions or validation and simply returns a 200 OK response with the user data.
- ✅ **code**: `backend/src/routes/users.ts#L5-L5` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
