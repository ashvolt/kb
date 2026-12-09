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
  dataAccess:
    - entity: User
      op: read
      call: User.find
      ref: backend/src/routes/users.ts#L5-L5
  framework: express
  handlerChain:
    - GET /
  method: GET
  path: /api/users
  rawPath: /api/users
  responses:
    - 200
edges:
  part_of:
    - MOD-users
  reads:
    - ENT-user
evidence:
  code:
    - backend/src/routes/users.ts#L5-L5
  runtime:
    - called from /admin/users
updated: '2026-12-09'
---

# GET /api/users

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/users` | express | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`

**In the code**

- **Data:** reads User via `User.find`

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
- ✅ **code**: `backend/src/routes/users.ts#L5-L5` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
