---
id: ENT-user
type: Entity
title: User
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - data
  - mongoose
attrs:
  fields:
    - name: email
      type: String
    - name: name
      type: String
    - name: role
      type: String
  framework: mongoose
edges:
  part_of:
    - MOD-users
evidence:
  code:
    - backend/src/models/user.ts#L9-L9
updated: '2026-12-07'
---

# User

## Summary
<!-- kbx:auto:summary -->
The User entity stores basic information such as email, name, and role for users. It is used in API endpoints for retrieving and updating user data. The code indicates that User is a MongoDB model, but does not include detailed schema validation or role-based permissions.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| email | `String` |
| name | `String` |
| role | `String` |

**Relationships**

- Part of: [Users](../../business/modules/MOD-users.md)
- Used by: [GET /api/users](../../api/API-get-api-users.md), [PATCH /api/users/:param](../../api/API-patch-api-users-by-id.md)

**Evidence**

- `backend/src/models/user.ts#L9-L9`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code does not indicate that User is a MongoDB model, it shows it is defined as such.
- ✅ **code**: `backend/src/models/user.ts#L9-L9` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
