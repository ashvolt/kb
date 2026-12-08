---
id: ENT-password-reset-token
type: Entity
title: PasswordResetToken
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
    - name: token
      type: String
    - name: createdAt
      type: DateTime
    - name: expiry
      type: DateTime
    - name: userId
      type: Int
    - name: User
      type: User
  framework: prisma
edges:
  part_of:
    - MOD-password-reset-tokens
evidence:
  code:
    - packages/prisma/schema.prisma#L163-L170
updated: '2026-12-07'
---

# PasswordResetToken

## Summary
<!-- kbx:auto:summary -->
The PasswordResetToken entity is used to manage temporary tokens for password reset requests. It includes fields for the token's unique identifier, creation date, expiry date, and the associated user ID. This entity is part of the Password Reset Tokens module and is managed through Prisma schema definitions. The token is unique and automatically created with a current timestamp, ensuring each reset request is handled securely.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| token | `String` |
| createdAt | `DateTime` |
| expiry | `DateTime` |
| userId | `Int` |
| User | `User` |

**Relationships**

- Part of: [Password Reset Tokens](../../business/modules/MOD-password-reset-tokens.md)

**Evidence**

- `packages/prisma/schema.prisma#L163-L170`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states the token is automatically created with a current timestamp, which is not shown in the code for the token field.
- ✅ **code**: `packages/prisma/schema.prisma#L163-L170` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
