---
id: API-get-api-users-me
type: Endpoint
title: GET /api/users/me
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  auth:
    - 'getUserFromToken(req, res)'
  framework: nextjs-pages
  method: GET
  path: /api/users/me
  rawPath: /api/users/me
edges:
  part_of:
    - MOD-users
  reads:
    - ENT-user
evidence:
  code:
    - apps/web/pages/api/users/me.ts#L1-L24
updated: '2026-12-07'
---

# GET /api/users/me

## Summary
<!-- kbx:auto:summary -->
This endpoint (`GET /api/users/me`) retrieves the current user's email and name from the database. It is used to fetch the logged-in user's profile information. The endpoint reads the user data from the database using the `getUserFromToken` function and selects only the email and name fields. No special permissions or validations are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/users/me` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Reads: [User](../data/entities/ENT-user.md)

```mermaid
flowchart LR
  API_get_api_users_me(["GET /api/users/me"])
  ENT_user[("User")]
  API_get_api_users_me -->|reads| ENT_user
```

**Evidence**

- `apps/web/pages/api/users/me.ts#L1-L24`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/users/me.ts#L1-L24` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
