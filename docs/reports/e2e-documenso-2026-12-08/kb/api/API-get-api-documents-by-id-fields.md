---
id: API-get-api-documents-by-id-fields
type: Endpoint
title: 'GET /api/documents/:param/fields'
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
  path: '/api/documents/:param/fields'
  rawPath: '/api/documents/[id]/fields'
  request:
    path:
      - id
  responses:
    - 200
    - 400
edges:
  implements:
    - FEAT-get-document-fields
  part_of:
    - MOD-documents
  reads:
    - ENT-document
    - ENT-field
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102'
updated: '2026-12-07'
---

# GET /api/documents/:param/fields

## Summary
<!-- kbx:auto:summary -->
This endpoint, `GET /api/documents/[id]/fields`, retrieves fields associated with a specific document. It requires a `documentId` parameter and returns fields along with their recipients. The endpoint performs basic validation, checking for the presence of `documentId` and ensuring the user has access to the document. Notably, it does not currently implement entity ownership checks, which could be added in the future.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/documents/:param/fields` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `200`, `400`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Reads: [Document](../data/entities/ENT-document.md), [Field](../data/entities/ENT-field.md)

```mermaid
flowchart LR
  API_get_api_documents_by_id_fields(["GET /api/documents/:param/fields"])
  ENT_document[("Document")]
  ENT_field[("Field")]
  API_get_api_documents_by_id_fields -->|reads| ENT_document
  API_get_api_documents_by_id_fields -->|reads| ENT_field
```

**Evidence**

- `apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint does not perform user access checks for GET requests.
- ✅ **code**: `apps/web/pages/api/documents/[id]/fields/index.ts#L1-L102` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
