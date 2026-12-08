---
id: CMP-pdfviewer
type: Component
title: PDFViewer
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-document
    - CMP-editable-field
    - CMP-signable-field
evidence:
  code:
    - apps/web/components/editor/pdf-viewer.jsx#L8-L168
updated: '2026-12-07'
---

# PDFViewer

## Summary
<!-- kbx:auto:summary -->
The PDFViewer component renders documents, editable fields, and signable fields. It loads a PDF document from a URL and displays it page by page, allowing interaction with fields such as signable and editable areas. The component handles page rendering, field visibility based on read-only status, and updates the page height upon loading. Validation or permissions are not explicitly shown in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Document](CMP-document.md), [EditableField](CMP-editable-field.md), [SignableField](CMP-signable-field.md)
- Used by: [PDFEditor](CMP-pdfeditor.md), [PDFSigner](CMP-pdfsigner.md)

```mermaid
flowchart LR
  CMP_pdfviewer["PDFViewer"]
  CMP_document["Document"]
  CMP_editable_field["EditableField"]
  CMP_icon_button["IconButton"]
  CMP_signable_field["SignableField"]
  CMP_pdfviewer -->|renders| CMP_document
  CMP_pdfviewer -->|renders| CMP_editable_field
  CMP_editable_field -->|renders| CMP_icon_button
  CMP_pdfviewer -->|renders| CMP_signable_field
  CMP_signable_field -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/components/editor/pdf-viewer.jsx#L8-L168`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation or permissions are not explicitly shown in the code.
- ✅ **code**: `apps/web/components/editor/pdf-viewer.jsx#L8-L168` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
