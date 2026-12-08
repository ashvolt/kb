---
id: CMP-pdfsigner
type: Component
title: PDFSigner
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-sign-document
  renders:
    - CMP-button
    - CMP-logo
    - CMP-pdfviewer
    - CMP-signature-dialog
evidence:
  code:
    - apps/web/components/editor/pdf-signer.tsx#L17-L186
updated: '2026-12-07'
---

# PDFSigner

## Summary
<!-- kbx:auto:summary -->
PDFSigner is a component that renders a signature dialog and integrates with a PDF viewer to allow users to sign documents. It displays a document and prompts the user to sign any signature fields present. If no signature fields are found, it informs the user to look for a signature line. The component uses a button to initiate the signing process and updates the document with the user's signature upon completion. Users can only sign the document if all required fields are filled, as indicated by the "Done" button being disabled until signing is complete.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Logo](CMP-logo.md), [PDFViewer](CMP-pdfviewer.md), [SignatureDialog](CMP-signature-dialog.md)
- Used by: [SignPage](CMP-sign-page.md)

```mermaid
flowchart LR
  CMP_pdfsigner["PDFSigner"]
  CMP_button["Button"]
  CMP_logo["Logo"]
  CMP_pdfviewer["PDFViewer"]
  CMP_document["Document"]
  CMP_editable_field["EditableField"]
  CMP_icon_button["IconButton"]
  CMP_signable_field["SignableField"]
  CMP_signature_dialog["SignatureDialog"]
  CMP_dialog["Dialog"]
  CMP_pdfsigner -->|renders| CMP_button
  CMP_pdfsigner -->|renders| CMP_logo
  CMP_pdfsigner -->|renders| CMP_pdfviewer
  CMP_pdfviewer -->|renders| CMP_document
  CMP_pdfviewer -->|renders| CMP_editable_field
  CMP_editable_field -->|renders| CMP_icon_button
  CMP_pdfviewer -->|renders| CMP_signable_field
  CMP_signable_field -->|renders| CMP_icon_button
  CMP_pdfsigner -->|renders| CMP_signature_dialog
  CMP_signature_dialog -->|renders| CMP_button
  CMP_signature_dialog -->|renders| CMP_dialog
  CMP_dialog -->|renders| CMP_button
  CMP_signature_dialog -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/components/editor/pdf-signer.tsx#L17-L186`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Users can only sign the document if all required fields are filled, as indicated by the "Done" button being disabled until signing is complete.
- ✅ **code**: `apps/web/components/editor/pdf-signer.tsx#L17-L186` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
