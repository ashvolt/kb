---
id: CMP-icon-button
type: Component
title: IconButton
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - packages/ui/components/button/IconButton.tsx#L5-L48
updated: '2026-12-07'
---

# IconButton

## Summary
<!-- kbx:auto:summary -->
The `IconButton` component is used throughout the application in various pages and fields such as `EditableField`, `SignableField`, `SignatureDialog`, `DocumentsPage`, and `RecipientsPage`. It renders either a link or a button based on the `href` prop, applying different styles depending on the `color` prop (defaulting to "primary"). The component supports icons and can be disabled or hidden as needed.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [EditableField](CMP-editable-field.md), [SignableField](CMP-signable-field.md), [SignatureDialog](CMP-signature-dialog.md), [DocumentsPage](CMP-documents-page.md), [RecipientsPage](CMP-recipients-page.md)

**Evidence**

- `packages/ui/components/button/IconButton.tsx#L5-L48`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/ui/components/button/IconButton.tsx#L5-L48` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
