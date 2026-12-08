---
id: ENT-recipient
type: Entity
title: Recipient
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
    - name: documentId
      type: Int
    - name: email
      type: String
    - name: name
      type: String
    - name: token
      type: String
    - name: expired
      type: DateTime?
    - name: signedAt
      type: DateTime?
    - name: readStatus
      type: ReadStatus
    - name: signingStatus
      type: SigningStatus
    - name: sendStatus
      type: SendStatus
    - name: Document
      type: Document
    - name: Field
      type: 'Field[]'
    - name: Signature
      type: 'Signature[]'
  framework: prisma
edges:
  part_of:
    - MOD-documents
evidence:
  code:
    - packages/prisma/schema.prisma#L113-L127
updated: '2026-12-07'
---

# Recipient

## Summary
<!-- kbx:auto:summary -->
The Recipient entity stores information about individuals or entities who are recipients of documents. It includes fields such as `id`, `email`, `name`, and `token` to identify and track each recipient. The `readStatus`, `signingStatus`, and `sendStatus` fields indicate the current status of interactions with the document. Notably, the `readStatus` defaults to `NOT_OPENED`, `signingStatus` to `NOT_SIGNED`, and `sendStatus` to `NOT_SENT`. These default values help in tracking the lifecycle of document interactions with recipients.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| documentId | `Int` |
| email | `String` |
| name | `String` |
| token | `String` |
| expired | `DateTime?` |
| signedAt | `DateTime?` |
| readStatus | `ReadStatus` |
| signingStatus | `SigningStatus` |
| sendStatus | `SendStatus` |
| Document | `Document` |
| Field | `Field[]` |
| Signature | `Signature[]` |

**Relationships**

- Part of: [Documents](../../business/modules/MOD-documents.md)
- Used by: [DELETE /api/documents/:param/recipients/:param](../../api/API-delete-api-documents-by-id-recipients-by-id.md), [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md)

**Evidence**

- `packages/prisma/schema.prisma#L113-L127`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L113-L127` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
