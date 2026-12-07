---
id: ENT-document
type: Entity
title: Document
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
    - name: userId
      type: Int
    - name: User
      type: User
    - name: title
      type: String
    - name: status
      type: DocumentStatus
    - name: document
      type: String
    - name: Recipient
      type: 'Recipient[]'
    - name: Field
      type: 'Field[]'
  framework: prisma
edges:
  part_of:
    - MOD-documents
evidence:
  code:
    - packages/prisma/schema.prisma#L86-L96
updated: '2026-12-07'
---

# Document

## Summary
<!-- kbx:auto:summary -->
The Document entity stores information about documents, including their ID, creation date, user ID, title, status, content, recipients, and fields. It is used in various API endpoints for creating, retrieving, updating, and managing documents, as well as sending and signing them. The `status` field is set to DRAFT by default, and the `created` field is automatically set to the current date and time. The `userId` field links to the User entity, and the `status` field uses the `DocumentStatus` enumeration.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| created | `DateTime` |
| userId | `Int` |
| User | `User` |
| title | `String` |
| status | `DocumentStatus` |
| document | `String` |
| Recipient | `Recipient[]` |
| Field | `Field[]` |

**Relationships**

- Part of: [Documents](../../business/modules/MOD-documents.md)
- Used by: [DELETE /api/documents/:param](../../api/API-delete-api-documents-by-id.md), [GET /api/documents/:param](../../api/API-get-api-documents-by-id.md), [DELETE /api/documents/:param/fields/:param](../../api/API-delete-api-documents-by-id-fields-by-id.md), [GET /api/documents/:param/fields](../../api/API-get-api-documents-by-id-fields.md), [POST /api/documents/:param/fields](../../api/API-post-api-documents-by-id-fields.md), [DELETE /api/documents/:param/recipients/:param](../../api/API-delete-api-documents-by-id-recipients-by-id.md), [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md), [POST /api/documents/:param/send](../../api/API-post-api-documents-by-id-send.md), [POST /api/documents/:param/sign](../../api/API-post-api-documents-by-id-sign.md), [GET /api/documents](../../api/API-get-api-documents.md), [POST /api/documents](../../api/API-post-api-documents.md)

**Evidence**

- `packages/prisma/schema.prisma#L86-L96`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L86-L96` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
