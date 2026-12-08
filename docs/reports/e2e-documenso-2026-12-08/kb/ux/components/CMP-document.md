---
id: CMP-document
type: Component
title: Document
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - apps/web/pages/_document.tsx#L3-L19
updated: '2026-12-07'
---

# Document

## Summary
<!-- kbx:auto:summary -->
The Document component is used by the PDFViewer to display and manage PDF documents. It sets up the HTML structure and metadata for the page, including links to icons and a site manifest. The component does not include specific validation or permission checks and simply provides a basic layout for rendering the document.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [PDFViewer](CMP-pdfviewer.md)

**Evidence**

- `apps/web/pages/_document.tsx#L3-L19`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The Document component is used by the PDFViewer to display and manage PDF documents.
- ✅ **code**: `apps/web/pages/_document.tsx#L3-L19` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
