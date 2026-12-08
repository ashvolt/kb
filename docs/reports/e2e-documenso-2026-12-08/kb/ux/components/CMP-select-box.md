---
id: CMP-select-box
type: Component
title: SelectBox
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - packages/ui/components/selectBox/SelectBox.tsx#L6-L75
updated: '2026-12-07'
---

# SelectBox

## Summary
<!-- kbx:auto:summary -->
The SelectBox component is used on the DocumentsPage to provide a dropdown list for selecting options. It displays a label, a button with the selected value, and a list of options. When an option is selected, the `onChange` prop is called with the event. The component uses the `Listbox` and `Listbox.Option` components from a UI library to handle the dropdown functionality.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [DocumentsPage](CMP-documents-page.md)

**Evidence**

- `packages/ui/components/selectBox/SelectBox.tsx#L6-L75`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/ui/components/selectBox/SelectBox.tsx#L6-L75` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
