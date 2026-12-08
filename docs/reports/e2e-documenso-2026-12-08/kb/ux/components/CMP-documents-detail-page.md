---
id: CMP-documents-detail-page
type: Component
title: DocumentsDetailPage
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-breadcrumb
    - CMP-button
    - CMP-pdfeditor
evidence:
  code:
    - 'apps/web/pages/documents/[id]/index.tsx#L16-L84'
updated: '2026-12-07'
---

# DocumentsDetailPage

## Summary
<!-- kbx:auto:summary -->
The DocumentsDetailPage displays detailed information about a document, including its title, status, and number of recipients. It renders a Breadcrumb, a Button, and a PDFEditor. The page also includes links to view recipients and prepare to send the document. The Button includes a confirmation dialog before allowing the user to proceed.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Breadcrumb](CMP-breadcrumb.md), [Button](CMP-button.md), [PDFEditor](CMP-pdfeditor.md)
- Used by: [Documents Detail Page](../pages/PAGE-documents-detail.md)

```mermaid
flowchart LR
  CMP_documents_detail_page["DocumentsDetailPage"]
  CMP_breadcrumb["Breadcrumb"]
  CMP_button["Button"]
  CMP_pdfeditor["PDFEditor"]
  CMP_field_type_selector["FieldTypeSelector"]
  CMP_pdfviewer["PDFViewer"]
  CMP_document["Document"]
  CMP_editable_field["EditableField"]
  CMP_signable_field["SignableField"]
  CMP_recipient_selector["RecipientSelector"]
  CMP_documents_detail_page -->|renders| CMP_breadcrumb
  CMP_documents_detail_page -->|renders| CMP_button
  CMP_documents_detail_page -->|renders| CMP_pdfeditor
  CMP_pdfeditor -->|renders| CMP_field_type_selector
  CMP_pdfeditor -->|renders| CMP_pdfviewer
  CMP_pdfviewer -->|renders| CMP_document
  CMP_pdfviewer -->|renders| CMP_editable_field
  CMP_pdfviewer -->|renders| CMP_signable_field
  CMP_pdfeditor -->|renders| CMP_recipient_selector
```

**Evidence**

- `apps/web/pages/documents/[id]/index.tsx#L16-L84`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/documents/[id]/index.tsx#L16-L84` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
