---
id: ENT-field
type: Entity
title: Field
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
    - name: recipientId
      type: Int?
    - name: type
      type: FieldType
    - name: page
      type: Int
    - name: positionX
      type: Int
    - name: positionY
      type: Int
    - name: customText
      type: String
    - name: inserted
      type: Boolean
    - name: Document
      type: Document
    - name: Recipient
      type: Recipient?
    - name: Signature
      type: Signature?
  framework: prisma
edges:
  part_of:
    - MOD-documents
evidence:
  code:
    - packages/prisma/schema.prisma#L136-L149
updated: '2026-12-07'
---

# Field

## Summary
<!-- kbx:auto:summary -->
The Field entity represents a specific field within a document, such as a text box or signature area. It includes properties like `id`, `documentId`, and `recipientId` to identify the field within its document and potential recipient. The `positionX` and `positionY` properties define the field's location on the page, while `customText` allows for custom text insertion. The `inserted` field indicates whether the field has been added to the document. This entity is used in API operations for creating, retrieving, and deleting fields within documents.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| documentId | `Int` |
| recipientId | `Int?` |
| type | `FieldType` |
| page | `Int` |
| positionX | `Int` |
| positionY | `Int` |
| customText | `String` |
| inserted | `Boolean` |
| Document | `Document` |
| Recipient | `Recipient?` |
| Signature | `Signature?` |

**Relationships**

- Part of: [Documents](../../business/modules/MOD-documents.md)
- Used by: [DELETE /api/documents/:param/fields/:param](../../api/API-delete-api-documents-by-id-fields-by-id.md), [GET /api/documents/:param/fields](../../api/API-get-api-documents-by-id-fields.md), [POST /api/documents/:param/fields](../../api/API-post-api-documents-by-id-fields.md)

**Evidence**

- `packages/prisma/schema.prisma#L136-L149`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L136-L149` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
