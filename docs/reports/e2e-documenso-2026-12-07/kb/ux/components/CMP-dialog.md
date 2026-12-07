---
id: CMP-dialog
type: Component
title: Dialog
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-button
evidence:
  code:
    - packages/ui/components/dialog/Dialog.tsx#L26-L106
updated: '2026-12-07'
---

# Dialog

## Summary
<!-- kbx:auto:summary -->
The Dialog component displays a modal with a title, document title, and a count of unsent emails. It includes buttons for "Cancel" and "Send," which handle closing the dialog and sending signing requests, respectively. The "Send" button triggers a loading state and sends requests, then resets the loading state upon completion. This component is used in other pages like SignatureDialog and RecipientsPage.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md)
- Used by: [SignatureDialog](CMP-signature-dialog.md), [RecipientsPage](CMP-recipients-page.md)

```mermaid
flowchart LR
  CMP_dialog["Dialog"]
  CMP_button["Button"]
  CMP_dialog -->|renders| CMP_button
```

**Evidence**

- `packages/ui/components/dialog/Dialog.tsx#L26-L106`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/ui/components/dialog/Dialog.tsx#L26-L106` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
