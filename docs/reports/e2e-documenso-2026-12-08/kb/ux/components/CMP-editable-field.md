---
id: CMP-editable-field
type: Component
title: EditableField
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-icon-button
evidence:
  code:
    - apps/web/components/editor/editable-field.tsx#L24-L86
updated: '2026-12-07'
---

# EditableField

## Summary
<!-- kbx:auto:summary -->
EditableField is a component that renders a draggable field with an icon button for deletion. It is used by the PDFViewer to manage fields within a PDF document. The component allows users to drag and drop fields, and provides an option to delete a field by clicking the icon button. The field's type and recipient information are displayed, and the background color is set based on the recipient's email. Notably, the component includes validation to prevent the icon button from being interacted with on mobile devices.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [IconButton](CMP-icon-button.md)
- Used by: [PDFViewer](CMP-pdfviewer.md)

```mermaid
flowchart LR
  CMP_editable_field["EditableField"]
  CMP_icon_button["IconButton"]
  CMP_editable_field -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/components/editor/editable-field.tsx#L24-L86`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The component includes validation to prevent the icon button from being interacted with on mobile devices.
- ✅ **code**: `apps/web/components/editor/editable-field.tsx#L24-L86` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
