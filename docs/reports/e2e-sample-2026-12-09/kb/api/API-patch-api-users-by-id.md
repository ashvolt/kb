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
  dataAccess:
    - entity: User
      op: write
      call: User.findByIdAndUpdate
      ref: backend/src/routes/users.ts#L6-L6
  framework: express
  handlerChain:
    - 'PATCH /:id'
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
  part_of:
    - MOD-users
  writes:
    - ENT-user
evidence:
  code:
    - backend/src/routes/users.ts#L6-L6
  runtime:
    - called by “Make manager” on /admin/users
updated: '2026-12-09'
---

# PATCH /api/users/:param

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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

**In the code**

- **Data:** writes User via `User.findByIdAndUpdate`

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Writes: [User](../data/entities/ENT-user.md)
- Used by: [UsersPage](../ux/components/CMP-users-page.md), [Users Page: “Make manager” (click)](../ux/interactions/ACT-users-page-click-make-manager.md)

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
- ✅ **code**: `backend/src/routes/users.ts#L6-L6` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
