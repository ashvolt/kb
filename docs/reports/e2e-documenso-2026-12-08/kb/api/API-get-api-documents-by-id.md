---
id: API-get-api-documents-by-id
type: Endpoint
title: 'GET /api/documents/:param'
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
  method: GET
  path: '/api/documents/:param'
  rawPath: '/api/documents/[id]'
  request:
    path:
      - id
    query:
      - token
  responses:
    - 200
    - 400
    - 401
    - 404
edges:
  implements:
    - FEAT-get-a-document-by-id
  part_of:
    - MOD-documents
  reads:
    - ENT-document
evidence:
  code:
    - 'apps/web/pages/api/documents/[id].ts#L1-L96'
updated: '2026-12-07'
---

# GET /api/documents/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a document by its ID. It is accessible via a GET request to `/api/documents/[id]`. The endpoint first checks if the `documentId` parameter is provided and if the user is authenticated. If a `recipientToken` is present, it fetches the document associated with the recipient, otherwise, it uses the user from the token. The endpoint also checks if the document exists and adds a digital signature if necessary before sending the document as a PDF attachment. If the document is deleted, a DELETE request to the same endpoint will handle the deletion. The endpoint does not have explicit validation or permission checks visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/documents/:param` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Query parameters:** `token`
- **Responses:** `200`, `400`, `401`, `404`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Reads: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_get_api_documents_by_id(["GET /api/documents/:param"])
  ENT_document[("Document")]
  API_get_api_documents_by_id -->|reads| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/[id].ts#L1-L96`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states that the endpoint handles document deletion, but the provided code shows a separate deleteHandler function for DELETE requests, not integrated into the main document retrieval logic.
- ✅ **code**: `apps/web/pages/api/documents/[id].ts#L1-L96` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
