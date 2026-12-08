---
id: ENT-user
type: Entity
title: User
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - data
  - prisma
attrs:
  fields:
    - name: id
      type: Int
    - name: name
      type: String?
    - name: email
      type: String
    - name: emailVerified
      type: DateTime?
    - name: password
      type: String?
    - name: source
      type: String?
    - name: identityProvider
      type: IdentityProvider
    - name: accounts
      type: 'Account[]'
    - name: sessions
      type: 'Session[]'
    - name: Document
      type: 'Document[]'
    - name: Subscription
      type: 'Subscription[]'
    - name: PasswordResetToken
      type: 'PasswordResetToken[]'
  framework: prisma
edges:
  part_of:
    - MOD-users
evidence:
  code:
    - packages/prisma/schema.prisma#L15-L28
updated: '2026-12-07'
---

# User

## Summary
<!-- kbx:auto:summary -->
The User entity stores information about application users, including their ID, name, email, and password. The email field is unique, ensuring each user has a distinct email address. The `emailVerified` field tracks when the email was verified, and the `identityProvider` field indicates the external provider used for user authentication. This entity is used in API endpoints for creating, updating, and retrieving user information, as well as managing user sessions, documents, subscriptions, and password reset tokens.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| name | `String?` |
| email | `String` |
| emailVerified | `DateTime?` |
| password | `String?` |
| source | `String?` |
| identityProvider | `IdentityProvider` |
| accounts | `Account[]` |
| sessions | `Session[]` |
| Document | `Document[]` |
| Subscription | `Subscription[]` |
| PasswordResetToken | `PasswordResetToken[]` |

**Relationships**

- Part of: [Users](../../business/modules/MOD-users.md)
- Used by: [PATCH /api/users](../../api/API-patch-api-users.md), [POST /api/users](../../api/API-post-api-users.md), [GET /api/users/me](../../api/API-get-api-users-me.md)

**Evidence**

- `packages/prisma/schema.prisma#L15-L28`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The `identityProvider` field is set to a default value of `DOCUMENSO` and is not used to indicate the external provider used for user authentication.
- ✅ **code**: `packages/prisma/schema.prisma#L15-L28` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
