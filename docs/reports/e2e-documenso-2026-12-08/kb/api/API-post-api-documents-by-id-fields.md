---
id: API-post-api-documents-by-id-fields
type: Endpoint
title: 'POST /api/documents/:param/fields'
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
  method: POST
  path: '/api/documents/:param/fields'
  rawPath: '/api/documents/[id]/fields'
  request:
    path:
      - id
    query:
      - token
  responses:
    - 201
    - 400
    - 401
edges:
  implements:
    - FEAT-add-a-field-to-a-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
    - ENT-field
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102'
updated: '2026-12-07'
---

# POST /api/documents/:param/fields

## Summary
<!-- kbx:auto:summary -->
This endpoint allows users to create or update fields within a document. It is used by developers to handle POST requests to `/api/documents/[id]/fields`. The endpoint requires a `documentId` and a `body` containing field details such as `id`, `type`, `page`, `positionX`, `positionY`, and `customText`. It performs validation to ensure `documentId` is provided and checks if the user has access to the document. If a `recipientToken` is provided, it also verifies the recipient's access. The endpoint updates existing fields or creates new ones as specified in the request body.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/documents/:param/fields` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Query parameters:** `token`
- **Responses:** `201`, `400`, `401`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md), [Field](../data/entities/ENT-field.md)

```mermaid
flowchart LR
  API_post_api_documents_by_id_fields(["POST /api/documents/:param/fields"])
  ENT_document[("Document")]
  ENT_field[("Field")]
  API_post_api_documents_by_id_fields -->|writes| ENT_document
  API_post_api_documents_by_id_fields -->|writes| ENT_field
```

**Evidence**

- `apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint does not perform entity ownership checks as noted in the code comments.
- ✅ **code**: `apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
