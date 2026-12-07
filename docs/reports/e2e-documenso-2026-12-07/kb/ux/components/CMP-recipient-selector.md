---
id: CMP-recipient-selector
type: Component
title: RecipientSelector
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-edit-document-recipients
evidence:
  code:
    - apps/web/components/editor/recipient-selector.tsx#L8-L93
updated: '2026-12-07'
---

# RecipientSelector

## Summary
<!-- kbx:auto:summary -->
The RecipientSelector component allows users to select a recipient from a list of available recipients in the PDFEditor. It displays the selected recipient's name and email, and updates the selected recipient when the user makes a choice. The component uses a Listbox from the Headless UI library to provide a dropdown menu for selecting recipients. Notably, the component checks if a recipient has an email before displaying it, and marks the selected recipient with a checkmark icon.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [PDFEditor](CMP-pdfeditor.md)

**Evidence**

- `apps/web/components/editor/recipient-selector.tsx#L8-L93`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/components/editor/recipient-selector.tsx#L8-L93` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
