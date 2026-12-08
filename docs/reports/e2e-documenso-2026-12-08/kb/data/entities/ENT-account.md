---
id: ENT-account
type: Entity
title: Account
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
    - name: userId
      type: Int
    - name: type
      type: String
    - name: provider
      type: String
    - name: providerAccountId
      type: String
    - name: refresh_token
      type: String?
    - name: access_token
      type: String?
    - name: expires_at
      type: Int?
    - name: token_type
      type: String?
    - name: scope
      type: String?
    - name: id_token
      type: String?
    - name: session_state
      type: String?
    - name: user
      type: User?
  framework: prisma
edges:
  part_of:
    - MOD-accounts
evidence:
  code:
    - packages/prisma/schema.prisma#L53-L70
updated: '2026-12-07'
---

# Account

## Summary
<!-- kbx:auto:summary -->
The Account entity stores information about user accounts linked through various providers. It includes fields for provider-specific details like `provider`, `providerAccountId`, and optional OAuth tokens such as `refresh_token`, `access_token`, and `expires_at`. The `userId` field links each account to a specific user. Notably, the `id` field is auto-generated using a unique identifier. The `user` field establishes a one-to-many relationship with the User entity, allowing each user to have multiple accounts.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `String` |
| userId | `Int` |
| type | `String` |
| provider | `String` |
| providerAccountId | `String` |
| refresh_token | `String?` |
| access_token | `String?` |
| expires_at | `Int?` |
| token_type | `String?` |
| scope | `String?` |
| id_token | `String?` |
| session_state | `String?` |
| user | `User?` |

**Relationships**

- Part of: [Accounts](../../business/modules/MOD-accounts.md)

**Evidence**

- `packages/prisma/schema.prisma#L53-L70`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L53-L70` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
