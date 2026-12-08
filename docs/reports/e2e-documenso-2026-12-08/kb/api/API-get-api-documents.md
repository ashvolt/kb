---
id: API-get-api-documents
type: Endpoint
title: GET /api/documents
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
  path: /api/documents
  rawPath: /api/documents
  responses:
    - 200
edges:
  implements:
    - FEAT-get-all-documents
  part_of:
    - MOD-documents
  reads:
    - ENT-document
evidence:
  code:
    - apps/web/pages/api/documents/index.ts#L1-L71
updated: '2026-12-07'
---

# GET /api/documents

## Summary
<!-- kbx:auto:summary -->
This endpoint, `GET /api/documents`, retrieves a list of documents for the authenticated user. It is used by the web application to fetch documents associated with the user's account. The endpoint requires the user to be authenticated via a token, and it returns a JSON response containing the documents. Notably, the endpoint does not handle form data or document uploads; it only reads documents for the user.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/documents` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Reads: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_get_api_documents(["GET /api/documents"])
  ENT_document[("Document")]
  API_get_api_documents -->|reads| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/index.ts#L1-L71`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states this is a GET endpoint, but the code shows it also handles POST requests for document uploads.
- ✅ **code**: `apps/web/pages/api/documents/index.ts#L1-L71` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
