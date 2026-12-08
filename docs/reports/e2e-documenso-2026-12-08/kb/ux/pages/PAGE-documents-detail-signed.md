---
id: PAGE-documents-detail-signed
type: Page
title: Signed
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: Signed
  framework: nextjs-pages
  rawRoute: '/documents/[id]/signed'
  route: '/documents/:param/signed'
edges:
  implements:
    - FEAT-view-signed-document
  part_of:
    - MOD-documents
  renders:
    - CMP-signed
evidence:
  code:
    - 'apps/web/pages/documents/[id]/signed.tsx#L1-L97'
updated: '2026-12-07'
---

# Signed

## Summary
<!-- kbx:auto:summary -->
The "Signed" page displays a confirmation message when a document has been signed. It shows a check badge icon and the title of the signed document. If all recipients have signed, it provides a button to download the document. If not all recipients have signed, it informs the user that they will be notified when all signatures are complete. This page is rendered based on the document ID and recipient token provided in the URL.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/documents/:param/signed`
- **Component:** `Signed`

**Relationships**

- Renders: [Signed](../components/CMP-signed.md)
- Part of: [Documents](../../business/modules/MOD-documents.md)

```mermaid
flowchart LR
  PAGE_documents_detail_signed[["Signed"]]
  CMP_signed["Signed"]
  CMP_button["Button"]
  PAGE_documents_detail_signed -->|renders| CMP_signed
  CMP_signed -->|renders| CMP_button
```

**Evidence**

- `apps/web/pages/documents/[id]/signed.tsx#L1-L97`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: You will be notfied when all recipients have signed.
- ✅ **code**: `apps/web/pages/documents/[id]/signed.tsx#L1-L97` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
