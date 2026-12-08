---
id: CMP-signable-field
type: Component
title: SignableField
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
    - apps/web/components/editor/signable-field.tsx#L23-L90
updated: '2026-12-07'
---

# SignableField

## Summary
<!-- kbx:auto:summary -->
SignableField is a component that renders a signature or date field in a PDF document. It is used by the PDFViewer component to display and manage these fields. The component allows users to click on the field to trigger an action, such as signing or deleting the signature. Notably, the component includes an IconButton for removing signatures, which is only visible when a signature exists.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [IconButton](CMP-icon-button.md)
- Used by: [PDFViewer](CMP-pdfviewer.md)

```mermaid
flowchart LR
  CMP_signable_field["SignableField"]
  CMP_icon_button["IconButton"]
  CMP_signable_field -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/components/editor/signable-field.tsx#L23-L90`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The component does not render a date field with a filled date on sign, it only shows a placeholder text for date fields.
- ✅ **code**: `apps/web/components/editor/signable-field.tsx#L23-L90` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
