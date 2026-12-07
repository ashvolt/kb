---
id: PAGE-admin-users
type: Page
title: Users Page
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - ux
attrs:
  component: UsersPage
  framework: react-router
  rawRoute: /admin/users
  route: /admin/users
edges:
  calls:
    - API-get-api-users
    - API-patch-api-users-by-id
  implements:
    - FEAT-view-user-list
  navigates_to:
    - PAGE-orders
    - PAGE-reports
  part_of:
    - MOD-users
  renders:
    - CMP-users-page
evidence:
  code:
    - frontend/src/App.tsx#L12-L12
  runtime:
    - visited /admin/users
updated: '2026-12-06'
---

# Users Page

## Summary
<!-- kbx:auto:summary -->
The Users Page is accessible via the route `/admin/users`. It renders the `UsersPage` component and fetches user data from the API endpoint `/api/users`. The page also allows updating user data through the endpoint `/api/users/:param`. No specific permissions or validation checks are visible in the provided code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/admin/users`
- **Component:** `UsersPage`

**Relationships**

- Renders: [UsersPage](../components/CMP-users-page.md)
- Part of: [Users](../../business/modules/MOD-users.md)

```mermaid
flowchart LR
  PAGE_admin_users[["Users Page"]]
  CMP_users_page["UsersPage"]
  API_get_api_users(["GET /api/users"])
  ENT_user[("User")]
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  PAGE_admin_users -->|renders| CMP_users_page
  CMP_users_page -->|calls| API_get_api_users
  API_get_api_users -->|reads| ENT_user
  CMP_users_page -->|calls| API_patch_api_users_by_id
  API_patch_api_users_by_id -->|writes| ENT_user
```

**Evidence**

- `frontend/src/App.tsx#L12-L12`
<!-- /kbx:auto:details -->

## Observed at runtime
<!-- kbx:auto:runtime -->
Route `/admin/users`.
Heading: **Users**.

![Screenshot of /admin/users](../../_assets/discovery.runtime/screenshots/PAGE-admin-users.png)

**API calls while loading**

| Method | Path | Result |
|---|---|---|
| GET | `/api/users` | 200 |

**What the actions call**

| Action | Method | Path | Result |
|---|---|---|---|
| “Make manager” | PATCH | `/api/users/:param` | blocked (read-only crawl) |

**Actions offered**: “Make manager”
<!-- /kbx:auto:runtime -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The page also allows updating user data through the endpoint /api/users/:param.
- ✅ **code**: `frontend/src/App.tsx#L12-L12` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
