---
id: API-post-api-users
type: Endpoint
title: POST /api/users
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: /api/users
  rawPath: /api/users
  request:
    body:
      - email
  responses:
    - 201
    - 400
edges:
  implements:
    - FEAT-create-new-user
  part_of:
    - MOD-users
  writes:
    - ENT-user
evidence:
  code:
    - apps/web/pages/api/users/index.ts#L1-L54
updated: '2026-12-07'
---

# POST /api/users

## Summary
<!-- kbx:auto:summary -->
This endpoint handles the creation of new user accounts and updating existing ones. When a POST request is made to `/api/users`, it validates the request body to ensure an email is provided. If valid, it creates a new user in the database and returns the new user object with a 201 status. For PATCH requests, it updates an existing user's name and password (if provided and valid). Validation checks are performed for the email and password fields, and the endpoint uses Prisma for database operations.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/users` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `email`
- **Responses:** `201`, `400`

**Relationships**

- Part of: [Users](../business/modules/MOD-users.md)
- Writes: [User](../data/entities/ENT-user.md)

```mermaid
flowchart LR
  API_post_api_users(["POST /api/users"])
  ENT_user[("User")]
  API_post_api_users -->|writes| ENT_user
```

**Evidence**

- `apps/web/pages/api/users/index.ts#L1-L54`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code does not handle PATCH requests for creating new user accounts.; The summary incorrectly states that PATCH requests update an existing user's name and password.
- ✅ **code**: `apps/web/pages/api/users/index.ts#L1-L54` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
