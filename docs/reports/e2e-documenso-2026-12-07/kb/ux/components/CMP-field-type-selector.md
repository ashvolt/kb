---
id: CMP-field-type-selector
type: Component
title: FieldTypeSelector
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-add-field-types
evidence:
  code:
    - apps/web/components/editor/field-type-selector.tsx#L8-L68
updated: '2026-12-07'
---

# FieldTypeSelector

## Summary
<!-- kbx:auto:summary -->
The `FieldTypeSelector` component allows users to select the type of field (Signature or Date) in the PDFEditor. It uses a RadioGroup to display and select field types, updating the selected field type whenever a user clicks on a field option. The selected field type is passed to the `onChange` prop defined in the parent component.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [PDFEditor](CMP-pdfeditor.md)

**Evidence**

- `apps/web/components/editor/field-type-selector.tsx#L8-L68`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary incorrectly states that the component uses onMouseDown to update the selected field type, when it actually uses onChange.
- ✅ **code**: `apps/web/components/editor/field-type-selector.tsx#L8-L68` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
