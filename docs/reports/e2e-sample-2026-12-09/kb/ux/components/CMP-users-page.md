---
id: CMP-users-page
type: Component
title: UsersPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
  - react
attrs:
  framework: react
  isPage: true
edges:
  calls:
    - API-get-api-users
    - API-patch-api-users-by-id
evidence:
  code:
    - frontend/src/pages/UsersPage.tsx#L4-L13
    - frontend/src/pages/UsersPage.tsx#L6-L6
    - frontend/src/pages/UsersPage.tsx#L7-L7
updated: '2026-12-09'
---

# UsersPage

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**What the user can do**

- “Make manager” (click): sends [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md); _no message when it fails_.

**Events**

| Element | Event | Handler | Runs | API | After |
|---|---|---|---|---|---|
| `<button>` “Make manager” | `click` | `() => promote(u.id)` | `UsersPage.promote` | [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md) |  |

**Relationships**

- Calls: [GET /api/users](../../api/API-get-api-users.md), [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)
- Used by: [App](CMP-app.md), [Users Page](../pages/PAGE-admin-users.md), [Users Page: “Make manager” (click)](../interactions/ACT-users-page-click-make-manager.md)

```mermaid
flowchart LR
  CMP_users_page["UsersPage"]
  API_get_api_users(["GET /api/users"])
  ENT_user[("User")]
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  CMP_users_page -->|calls| API_get_api_users
  API_get_api_users -->|reads| ENT_user
  CMP_users_page -->|calls| API_patch_api_users_by_id
  API_patch_api_users_by_id -->|writes| ENT_user
```

**Evidence**

- `frontend/src/pages/UsersPage.tsx#L4-L13`
- `frontend/src/pages/UsersPage.tsx#L6-L6`
- `frontend/src/pages/UsersPage.tsx#L7-L7`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L4-L13` exists
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L6-L6` exists
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L7-L7` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
