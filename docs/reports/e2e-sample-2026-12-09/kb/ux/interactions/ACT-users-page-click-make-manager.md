---
id: ACT-users-page-click-make-manager
type: Interaction
title: 'Users Page: “Make manager” (click)'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
  - interaction
  - react
attrs:
  chain:
    - UsersPage.promote
  component: UsersPage
  element:
    tag: button
    label: Make manager
  event: click
  framework: react
  handler: () => promote(u.id)
edges:
  calls:
    - API-patch-api-users-by-id
  part_of:
    - CMP-users-page
    - MOD-users
evidence:
  code:
    - frontend/src/pages/UsersPage.tsx#L10-L10
    - frontend/src/pages/UsersPage.tsx#L7-L7
updated: '2026-12-09'
---

# Users Page: “Make manager” (click)

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Element:** `<button>` “Make manager”
- **Event:** `click`
- **Handler:** `() => promote(u.id)`
- **Runs:** `UsersPage.promote`

**Relationships**

- Part of: [UsersPage](../components/CMP-users-page.md), [Users](../../business/modules/MOD-users.md)
- Calls: [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)

```mermaid
flowchart LR
  ACT_users_page_click_make_manager["Users Page: “Make manager” (click)"]
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  ENT_user[("User")]
  ACT_users_page_click_make_manager -->|calls| API_patch_api_users_by_id
  API_patch_api_users_by_id -->|writes| ENT_user
```

**Evidence**

- `frontend/src/pages/UsersPage.tsx#L10-L10`
- `frontend/src/pages/UsersPage.tsx#L7-L7`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **thread**: shows the user nothing when the API call fails (no error message or navigation in an error branch)
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L10-L10` exists
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L7-L7` exists
- ✅ **thread**: thread complete: Users Page: “Make manager” (click) → PATCH /api/users/:param → User
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
