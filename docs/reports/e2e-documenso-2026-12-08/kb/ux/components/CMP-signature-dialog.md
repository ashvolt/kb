---
id: CMP-signature-dialog
type: Component
title: SignatureDialog
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-button
    - CMP-dialog
    - CMP-icon-button
evidence:
  code:
    - apps/web/components/editor/signature-dialog.tsx#L15-L207
updated: '2026-12-07'
---

# SignatureDialog

## Summary
<!-- kbx:auto:summary -->
SignatureDialog is a component that renders a dialog for signing documents. It includes tabs for typing and drawing signatures. When the "Sign" button is clicked after typing a signature, the typed signature is saved to local storage. The dialog can be closed by clicking the "Cancel" button. Permissions or role-based access controls are not evident in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [Dialog](CMP-dialog.md), [IconButton](CMP-icon-button.md)
- Used by: [PDFSigner](CMP-pdfsigner.md)

```mermaid
flowchart LR
  CMP_signature_dialog["SignatureDialog"]
  CMP_button["Button"]
  CMP_dialog["Dialog"]
  CMP_icon_button["IconButton"]
  CMP_signature_dialog -->|renders| CMP_button
  CMP_signature_dialog -->|renders| CMP_dialog
  CMP_dialog -->|renders| CMP_button
  CMP_signature_dialog -->|renders| CMP_icon_button
```

**Evidence**

- `apps/web/components/editor/signature-dialog.tsx#L15-L207`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: When the "Sign" button is clicked after typing a signature, the typed signature is saved to local storage.
- ✅ **code**: `apps/web/components/editor/signature-dialog.tsx#L15-L207` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
