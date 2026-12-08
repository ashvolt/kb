---
id: API-delete-api-documents-by-id-recipients-by-id
type: Endpoint
title: 'DELETE /api/documents/:param/recipients/:param'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  auth:
    - 'getUserFromToken(req, res)'
  framework: nextjs-pages
  method: DELETE
  path: '/api/documents/:param/recipients/:param'
  rawPath: '/api/documents/[id]/recipients/[rid]'
  request:
    path:
      - id
      - rid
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
    - ENT-recipient
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/recipients/[rid].ts#L1-L30'
updated: '2026-12-07'
---

# DELETE /api/documents/:param/recipients/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the deletion of a specific recipient associated with a document. When a DELETE request is made to `/api/documents/[id]/recipients/[rid]`, the system verifies the presence of `recipientId` and deletes the corresponding recipient record from the database. The endpoint also ensures that the user making the request is authenticated before proceeding. If `recipientId` is missing, the request returns a 400 Bad Request response.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `DELETE` | `/api/documents/:param/recipients/:param` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`, `rid`
- **Responses:** `200`, `400`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md), [Recipient](../data/entities/ENT-recipient.md)

```mermaid
flowchart LR
  API_delete_api_documents_by_id_recipients_by_id(["DELETE /api/documents/:param/recipients/:param"])
  ENT_document[("Document")]
  ENT_recipient[("Recipient")]
  API_delete_api_documents_by_id_recipients_by_id -->|writes| ENT_document
  API_delete_api_documents_by_id_recipients_by_id -->|writes| ENT_recipient
```

**Evidence**

- `apps/web/pages/api/documents/[id]/recipients/[rid].ts#L1-L30`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint does not delete the document itself, only the recipient.
- ✅ **code**: `apps/web/pages/api/documents/[id]/recipients/[rid].ts#L1-L30` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
