---
id: API-delete-api-documents-by-id
type: Endpoint
title: 'DELETE /api/documents/:param'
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
  path: '/api/documents/:param'
  rawPath: '/api/documents/[id]'
  request:
    path:
      - id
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
evidence:
  code:
    - 'apps/web/pages/api/documents/[id].ts#L1-L96'
updated: '2026-12-07'
---

# DELETE /api/documents/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the deletion of a document by its ID. It is used by users with valid tokens to delete documents they have access to. The code does not include explicit permission checks, but it ensures that a `documentId` is provided. Upon successful deletion, the endpoint returns a `200 OK` status. If the document does not exist, it returns a `404 Not Found` error. There are no visible validation or permission checks in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `DELETE` | `/api/documents/:param` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `200`, `400`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_delete_api_documents_by_id(["DELETE /api/documents/:param"])
  ENT_document[("Document")]
  API_delete_api_documents_by_id -->|writes| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/[id].ts#L1-L96`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code does not return a 404 Not Found error if the document does not exist.
- ✅ **code**: `apps/web/pages/api/documents/[id].ts#L1-L96` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
