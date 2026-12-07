---
id: ENT-session
type: Entity
title: Session
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - data
  - prisma
attrs:
  fields:
    - name: id
      type: String
    - name: sessionToken
      type: String
    - name: userId
      type: Int
    - name: expires
      type: DateTime
    - name: user
      type: User?
  framework: prisma
edges:
  part_of:
    - MOD-sessions
evidence:
  code:
    - packages/prisma/schema.prisma#L72-L78
updated: '2026-12-07'
---

# Session

## Summary
<!-- kbx:auto:summary -->
The Session entity stores information about user sessions, including the session ID, token, user ID, expiration date, and a reference to the associated user. The `id` and `sessionToken` fields ensure uniqueness and are used to identify and validate sessions. The `userId` links to the user who owns the session, and the `expires` field tracks when the session will expire. This entity is part of the Sessions module and uses Prisma for schema definition. Notably, the `user` field is optional, indicating that a session may exist without a direct user reference.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `String` |
| sessionToken | `String` |
| userId | `Int` |
| expires | `DateTime` |
| user | `User?` |

**Relationships**

- Part of: [Sessions](../../business/modules/MOD-sessions.md)

**Evidence**

- `packages/prisma/schema.prisma#L72-L78`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L72-L78` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
