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
    - PRD-sample-app
updated: '2026-12-09'
---

# Users

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Sample App](../products/PRD-sample-app.md)
- Used by: [GET /api/users](../../api/API-get-api-users.md), [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md), [User](../../data/entities/ENT-user.md), [Users Page](../../ux/pages/PAGE-admin-users.md), [Users Page: “Make manager” (click)](../../ux/interactions/ACT-users-page-click-make-manager.md)

```mermaid
flowchart LR
  MOD_users{{"Users"}}
  API_get_api_users(["GET /api/users"])
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  ENT_user[("User")]
  PAGE_admin_users[["Users Page"]]
  ACT_users_page_click_make_manager["Users Page: “Make manager” (click)"]
  API_get_api_users -.->|part of| MOD_users
  API_patch_api_users_by_id -.->|part of| MOD_users
  ENT_user -.->|part of| MOD_users
  PAGE_admin_users -.->|part of| MOD_users
  ACT_users_page_click_make_manager -.->|part of| MOD_users
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
