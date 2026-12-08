---
id: API-post-api-documents-by-id-sign
type: Endpoint
title: 'POST /api/documents/:param/sign'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: '/api/documents/:param/sign'
  rawPath: '/api/documents/[id]/sign'
  request:
    path:
      - id
    query:
      - token
    body:
      - signatures
  responses:
    - 200
    - 401
    - 404
edges:
  implements:
    - FEAT-sign-a-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/sign.ts#L1-L192'
updated: '2026-12-07'
---

# POST /api/documents/:param/sign

## Summary
<!-- kbx:auto:summary -->
This endpoint allows users to sign a document by adding signatures and other fields. When a POST request is made to `/api/documents/[id]/sign`, the system verifies the recipient token and checks if the document exists. It then processes the signatures and other fields provided in the request body, updating the document and recipient records in the database. If any invalid signatures are detected, the process stops with an error. Once all valid signatures and fields are inserted, the document is marked as signed, and any unsigned recipients are identified. This endpoint is used to finalize the signing process for a document.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/documents/:param/sign` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Query parameters:** `token`
- **Request body:** `signatures`
- **Responses:** `200`, `401`, `404`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_post_api_documents_by_id_sign(["POST /api/documents/:param/sign"])
  ENT_document[("Document")]
  API_post_api_documents_by_id_sign -->|writes| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/[id]/sign.ts#L1-L192`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/documents/[id]/sign.ts#L1-L192` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
