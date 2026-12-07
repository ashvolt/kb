---
id: API-post-api-documents-by-id-send
type: Endpoint
title: 'POST /api/documents/:param/send'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: POST
  path: '/api/documents/:param/send'
  rawPath: '/api/documents/[id]/send'
edges:
  implements:
    - FEAT-send-a-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/send.ts#L1-L73'
updated: '2026-12-07'
---

# POST /api/documents/:param/send

## Summary
<!-- kbx:auto:summary -->
This endpoint sends signing requests for a document. When a POST request is made to `/api/documents/[id]/send`, it retrieves the document and any recipients who have not yet received a signing request. It then sends a signing request to each recipient and returns the number of successful requests. If no recipients need to be sent a request, it returns the count of existing unsent requests. Validation checks ensure that the `documentId` is provided and that the user is authenticated. If any step fails, it returns an appropriate error status.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/documents/:param/send` | nextjs-pages | inline |

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md)

```mermaid
flowchart LR
  API_post_api_documents_by_id_send(["POST /api/documents/:param/send"])
  ENT_document[("Document")]
  API_post_api_documents_by_id_send -->|writes| ENT_document
```

**Evidence**

- `apps/web/pages/api/documents/[id]/send.ts#L1-L73`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation checks ensure that the `documentId` is provided and that the user is authenticated.
- ✅ **code**: `apps/web/pages/api/documents/[id]/send.ts#L1-L73` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
