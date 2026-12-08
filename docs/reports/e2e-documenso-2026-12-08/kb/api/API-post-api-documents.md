---
id: API-post-api-documents
type: Endpoint
title: POST /api/documents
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
  method: POST
  path: /api/documents
  rawPath: /api/documents
  responses:
    - 201
    - 401
edges:
  implements:
    - FEAT-create-a-new-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
evidence:
  code:
    - apps/web/pages/api/documents/index.ts#L1-L71
updated: '2026-12-07'
---

# POST /api/documents

## Summary
<!-- kbx:auto:summary -->
This endpoint allows users to upload documents. When a POST request is made to `/api/documents`, the system first checks if the user is authenticated and subscribed. If the user is not subscribed, an error is thrown. Otherwise, the endpoint reads the uploaded document, converts it to a base64 string, and saves it to the database along with the user ID. The document ID is then returned to the user. This endpoint is used by users to upload their documents and is part of the Documents module.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/documents` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `201`, `401`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_post_api_documents(["POST /api/documents"])
  ENT_document[("Document")]
  API_post_api_documents -->|writes| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/index.ts#L1-L71`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/documents/index.ts#L1-L71` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
