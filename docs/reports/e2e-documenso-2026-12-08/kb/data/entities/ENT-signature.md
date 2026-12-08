---
id: ENT-signature
type: Entity
title: Signature
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - data
  - prisma
attrs:
  fields:
    - name: id
      type: Int
    - name: created
      type: DateTime
    - name: recipientId
      type: Int
    - name: fieldId
      type: Int
    - name: signatureImageAsBase64
      type: String?
    - name: typedSignature
      type: String?
    - name: Recipient
      type: Recipient
    - name: Field
      type: Field
  framework: prisma
edges:
  part_of:
    - MOD-signatures
evidence:
  code:
    - packages/prisma/schema.prisma#L151-L161
updated: '2026-12-07'
---

# Signature

## Summary
<!-- kbx:auto:summary -->
The Signature entity stores information about signatures for documents. It includes fields for the signature's ID, creation date, recipient and field IDs, and optional fields for the signature image and typed text. This entity is part of the Signatures module and has relationships with Recipient and Field entities. The `fieldId` is unique, ensuring each signature is tied to a specific document field.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| created | `DateTime` |
| recipientId | `Int` |
| fieldId | `Int` |
| signatureImageAsBase64 | `String?` |
| typedSignature | `String?` |
| Recipient | `Recipient` |
| Field | `Field` |

**Relationships**

- Part of: [Signatures](../../business/modules/MOD-signatures.md)

**Evidence**

- `packages/prisma/schema.prisma#L151-L161`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L151-L161` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
