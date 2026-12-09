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
updated: '2026-12-05'
---

# User

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
- ✅ **code**: `backend/src/models/user.ts#L9-L9` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
