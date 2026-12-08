---
id: API-delete-api-documents-by-id-fields-by-id
type: Endpoint
title: 'DELETE /api/documents/:param/fields/:param'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  auth:
    - 'getUserFromToken(req, res)'
  framework: nextjs-pages
  method: DELETE
  path: '/api/documents/:param/fields/:param'
  rawPath: '/api/documents/[id]/fields/[fid]'
  request:
    path:
      - id
      - fid
  responses:
    - 200
    - 400
edges:
  implements:
    - FEAT-delete-a-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
    - ENT-field
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/fields/[fid].ts#L1-L33'
updated: '2026-12-07'
---

# DELETE /api/documents/:param/fields/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the deletion of a specific field within a document. It is used by users who have the necessary permissions to modify document fields. The endpoint requires a `DELETE` request to the URL `/api/documents/[id]/fields/[fid]`, where `[id]` is the document ID and `[fid]` is the field ID. The endpoint validates the presence of the `fieldId` parameter and the request body, ensuring that the field is deleted from the database using Prisma. If the `fieldId` is missing or invalid, the endpoint returns a 400 Bad Request response.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `DELETE` | `/api/documents/:param/fields/:param` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`, `fid`
- **Responses:** `200`, `400`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md), [Field](../data/entities/ENT-field.md)

```mermaid
flowchart LR
  API_delete_api_documents_by_id_fields_by_id(["DELETE /api/documents/:param/fields/:param"])
  ENT_document[("Document")]
  ENT_field[("Field")]
  API_delete_api_documents_by_id_fields_by_id -->|writes| ENT_document
  API_delete_api_documents_by_id_fields_by_id -->|writes| ENT_field
```

**Evidence**

- `apps/web/pages/api/documents/[id]/fields/[fid].ts#L1-L33`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/documents/[id]/fields/[fid].ts#L1-L33` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
