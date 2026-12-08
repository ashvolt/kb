---
id: API-post-api-documents-by-id-recipients
type: Endpoint
title: 'POST /api/documents/:param/recipients'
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
  path: '/api/documents/:param/recipients'
  rawPath: '/api/documents/[id]/recipients'
  request:
    path:
      - id
    body:
      - name
  responses:
    - 200
    - 400
    - 401
edges:
  implements:
    - FEAT-add-a-recipient-to-a-document
  part_of:
    - MOD-documents
  writes:
    - ENT-document
    - ENT-recipient
evidence:
  code:
    - 'apps/web/pages/api/documents/[id]/recipients/index.ts#L1-L49'
updated: '2026-12-07'
---

# POST /api/documents/:param/recipients

## Summary
<!-- kbx:auto:summary -->
This endpoint allows adding or updating recipients for a specific document. Users must provide a `documentId` and recipient details including `name` and `email`. The endpoint checks if the user has access to the document before proceeding. If the user is unauthorized or the `documentId` is missing, appropriate error responses are returned. The endpoint uses a short UUID for recipient tokens and updates or creates recipient records in the database.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/documents/:param/recipients` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Request body:** `name`
- **Responses:** `200`, `400`, `401`
- **Access check:** `getUserFromToken(req, res)`

**Relationships**

- Part of: [Documents](../business/modules/MOD-documents.md)
- Writes: [Document](../data/entities/ENT-document.md), [Recipient](../data/entities/ENT-recipient.md)

```mermaid
flowchart LR
  API_post_api_documents_by_id_recipients(["POST /api/documents/:param/recipients"])
  ENT_document[("Document")]
  ENT_recipient[("Recipient")]
  API_post_api_documents_by_id_recipients -->|writes| ENT_document
  API_post_api_documents_by_id_recipients -->|writes| ENT_recipient
```

**Evidence**

- `apps/web/pages/api/documents/[id]/recipients/index.ts#L1-L49`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/documents/[id]/recipients/index.ts#L1-L49` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
