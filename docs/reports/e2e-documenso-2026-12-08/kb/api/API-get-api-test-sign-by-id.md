---
id: API-get-api-test-sign-by-id
type: Endpoint
title: 'GET /api/test-sign/:param'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: GET
  path: '/api/test-sign/:param'
  rawPath: '/api/test-sign/[id]'
  request:
    path:
      - id
  responses:
    - 200
edges:
  implements:
    - FEAT-fetch-test-sign-by-id
  part_of:
    - MOD-test-sign
evidence:
  code:
    - 'apps/web/pages/api/test-sign/[id].ts#L1-L24'
updated: '2026-12-07'
---

# GET /api/test-sign/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a signed document by its ID. When accessed via a GET request to `/api/test-sign/[id]`, it fetches the document using the `getDocument` function, adds a digital signature, and returns the signed PDF to the user. The endpoint sets appropriate headers for the response, including the content type, length, and filename. Note that the `documentId` is optional and defaults to `1` if not provided.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/test-sign/:param` | nextjs-pages | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `200`

**Relationships**

- Part of: [Test Sign](../business/modules/MOD-test-sign.md)

**Evidence**

- `apps/web/pages/api/test-sign/[id].ts#L1-L24`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The documentId defaults to 1 if not provided, not the ID parameter.
- ✅ **code**: `apps/web/pages/api/test-sign/[id].ts#L1-L24` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
