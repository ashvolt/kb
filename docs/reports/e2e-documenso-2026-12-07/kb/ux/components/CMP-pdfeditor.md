---
id: CMP-pdfeditor
type: Component
title: PDFEditor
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
    - CMP-field-type-selector
    - CMP-pdfviewer
    - CMP-recipient-selector
evidence:
  code:
    - apps/web/components/editor/pdf-editor.tsx#L18-L120
updated: '2026-12-07'
---

# PDFEditor

## Summary
<!-- kbx:auto:summary -->
PDFEditor renders a PDF document with editable fields and allows users to add, move, and delete fields. It displays a warning if the document has no recipients, prompting users to add recipients to create fields. The component uses `PDFViewer` to display the document and interacts with `RecipientSelector` and `FieldTypeSelector` to manage field types and recipients. Users can position fields by dragging them on the PDF, and fields can be deleted by right-clicking. No specific permissions or validation checks are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [FieldTypeSelector](CMP-field-type-selector.md), [PDFViewer](CMP-pdfviewer.md), [RecipientSelector](CMP-recipient-selector.md)
- Used by: [DocumentsDetailPage](CMP-documents-detail-page.md)

```mermaid
flowchart LR
  CMP_pdfeditor["PDFEditor"]
  CMP_field_type_selector["FieldTypeSelector"]
  CMP_pdfviewer["PDFViewer"]
  CMP_document["Document"]
  CMP_editable_field["EditableField"]
  CMP_icon_button["IconButton"]
  CMP_signable_field["SignableField"]
  CMP_recipient_selector["RecipientSelector"]
  CMP_pdfeditor -->|renders| CMP_field_type_selector
  CMP_pdfeditor -->|renders| CMP_pdfviewer
  CMP_pdfviewer -->|renders| CMP_document
  CMP_pdfviewer -->|renders| CMP_editable_field
  CMP_editable_field -->|renders| CMP_icon_button
  CMP_pdfviewer -->|renders| CMP_signable_field
  CMP_signable_field -->|renders| CMP_icon_button
  CMP_pdfeditor -->|renders| CMP_recipient_selector
```

**Evidence**

- `apps/web/components/editor/pdf-editor.tsx#L18-L120`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Users can position fields by dragging them on the PDF, and fields can be deleted by right-clicking.
- ✅ **code**: `apps/web/components/editor/pdf-editor.tsx#L18-L120` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
