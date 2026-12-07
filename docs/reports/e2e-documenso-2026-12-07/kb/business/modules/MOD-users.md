---
id: MOD-users
type: Module
title: Users
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: users
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Users

## Summary
<!-- kbx:auto:summary -->
The Users module manages interactions with user data through various API endpoints. It is used by the PATCH /api/users, POST /api/users, and GET /api/users/me endpoints, as well as by the User entity. The module is integral to handling user-related operations within the Documenso Monorepo.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [PATCH /api/users](../../api/API-patch-api-users.md), [POST /api/users](../../api/API-post-api-users.md), [GET /api/users/me](../../api/API-get-api-users-me.md), [User](../../data/entities/ENT-user.md)

```mermaid
flowchart LR
  MOD_users{{"Users"}}
  API_patch_api_users(["PATCH /api/users"])
  API_post_api_users(["POST /api/users"])
  API_get_api_users_me(["GET /api/users/me"])
  ENT_user[("User")]
  API_patch_api_users -.->|part of| MOD_users
  API_post_api_users -.->|part of| MOD_users
  API_get_api_users_me -.->|part of| MOD_users
  ENT_user -.->|part of| MOD_users
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Create new user](../../functional/features/FEAT-create-new-user.md)

**Not proposed** (the model suggested it, the checks did not support it):

- Update user profile: cites no page, component, form or endpoint of this module (API-patch-api-users-me)
- Update user profile: cites no page, component, form or endpoint of this module (API-patch-api-users-me)
- Retrieve user profile: the title's words do not appear in its parts' code or facts
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
