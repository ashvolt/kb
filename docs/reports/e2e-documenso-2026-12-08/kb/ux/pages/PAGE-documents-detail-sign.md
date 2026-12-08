---
id: PAGE-documents-detail-sign
type: Page
title: Sign Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: SignPage
  framework: nextjs-pages
  rawRoute: '/documents/[id]/sign'
  route: '/documents/:param/sign'
edges:
  implements:
    - FEAT-sign-a-document
  part_of:
    - MOD-documents
  renders:
    - CMP-sign-page
evidence:
  code:
    - 'apps/web/pages/documents/[id]/sign.tsx#L1-L121'
updated: '2026-12-07'
---

# Sign Page

## Summary
<!-- kbx:auto:summary -->
The Sign Page allows users to sign a document. It renders a `PDFSigner` component that displays the document and fields for signing. If the signing link is expired, it shows a message indicating the link has expired and provides a link to create an account. The page checks if the document has already been signed and redirects to the signed document page if necessary. It also cleans up any unsigned free signature fields from previous visits. Permissions and validation checks are not explicitly visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/documents/:param/sign`
- **Component:** `SignPage`

**Relationships**

- Renders: [SignPage](../components/CMP-sign-page.md)
- Part of: [Documents](../../business/modules/MOD-documents.md)

```mermaid
flowchart LR
  PAGE_documents_detail_sign[["Sign Page"]]
  CMP_sign_page["SignPage"]
  CMP_pdfsigner["PDFSigner"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_pdfviewer["PDFViewer"]
  CMP_signature_dialog["SignatureDialog"]
  PAGE_documents_detail_sign -->|renders| CMP_sign_page
  CMP_sign_page -->|renders| CMP_pdfsigner
  CMP_pdfsigner -->|renders| CMP_button
  CMP_pdfsigner -->|renders| CMP_logo
  CMP_pdfsigner -->|renders| CMP_pdfviewer
  CMP_pdfsigner -->|renders| CMP_signature_dialog
```

**Evidence**

- `apps/web/pages/documents/[id]/sign.tsx#L1-L121`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Permissions and validation checks are not explicitly visible in the code.
- ✅ **code**: `apps/web/pages/documents/[id]/sign.tsx#L1-L121` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
