---
id: CMP-sign-page
type: Component
title: SignPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-sign-a-document
  renders:
    - CMP-pdfsigner
evidence:
  code:
    - 'apps/web/pages/documents/[id]/sign.tsx#L10-L48'
updated: '2026-12-07'
---

# SignPage

## Summary
<!-- kbx:auto:summary -->
The SignPage component renders the PDFSigner component, which displays a document for signing. If the signing link is expired, the SignPage shows a message indicating the link has expired and provides a link to create an account. The page also includes a logo, a clock icon, and a message about the expiration. No permissions or validations are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [PDFSigner](CMP-pdfsigner.md)
- Used by: [Sign Page](../pages/PAGE-documents-detail-sign.md)

```mermaid
flowchart LR
  CMP_sign_page["SignPage"]
  CMP_pdfsigner["PDFSigner"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_pdfviewer["PDFViewer"]
  CMP_document["Document"]
  CMP_editable_field["EditableField"]
  CMP_signable_field["SignableField"]
  CMP_signature_dialog["SignatureDialog"]
  CMP_dialog["Dialog"]
  CMP_icon_button["IconButton"]
  CMP_sign_page -->|renders| CMP_pdfsigner
  CMP_pdfsigner -->|renders| CMP_button
  CMP_pdfsigner -->|renders| CMP_logo
  CMP_pdfsigner -->|renders| CMP_pdfviewer
  CMP_pdfviewer -->|renders| CMP_document
  CMP_pdfviewer -->|renders| CMP_editable_field
  CMP_pdfviewer -->|renders| CMP_signable_field
  CMP_pdfsigner -->|renders| CMP_signature_dialog
  CMP_signature_dialog -->|renders| CMP_button
  CMP_signature_dialog -->|renders| CMP_dialog
  CMP_signature_dialog -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/pages/documents/[id]/sign.tsx#L10-L48`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary incorrectly states that the SignPage includes a logo.
- ✅ **code**: `apps/web/pages/documents/[id]/sign.tsx#L10-L48` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
