---
id: CMP-users-page
type: Component
title: UsersPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  calls:
    - API-get-api-users
    - API-patch-api-users-by-id
  implements:
    - FEAT-promote-a-user
evidence:
  code:
    - frontend/src/pages/UsersPage.tsx#L4-L13
    - frontend/src/pages/UsersPage.tsx#L6-L6
    - frontend/src/pages/UsersPage.tsx#L7-L7
updated: '2026-12-06'
---

# UsersPage

## Summary
<!-- kbx:auto:summary -->
The UsersPage component fetches a list of users from the API and displays them, allowing administrators to promote a user to a manager role by clicking a button next to each user entry. This page is used by the App and the Users Page itself. The component makes an initial API call to retrieve user data and includes a function to update a user's role.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Calls: [GET /api/users](../../api/API-get-api-users.md), [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)
- Used by: [App](CMP-app.md), [Users Page](../pages/PAGE-admin-users.md)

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Promote a user to a manager role by clicking a button next to each user entry is not explicitly stated in the facts.
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L4-L13` exists
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L6-L6` exists
- ✅ **code**: `frontend/src/pages/UsersPage.tsx#L7-L7` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
