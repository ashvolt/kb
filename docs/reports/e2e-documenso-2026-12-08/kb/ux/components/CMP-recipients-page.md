---
id: CMP-recipients-page
type: Component
title: RecipientsPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-breadcrumb
    - CMP-button
    - CMP-dialog
    - CMP-icon-button
    - CMP-tooltip
evidence:
  code:
    - 'apps/web/pages/documents/[id]/recipients.tsx#L32-L350'
updated: '2026-12-07'
---

# RecipientsPage

## Summary
<!-- kbx:auto:summary -->
RecipientsPage displays and manages document recipients. It renders various UI components like Breadcrumb, Button, Dialog, IconButton, and Tooltip. The page includes a breadcrumb navigation, buttons for downloading and editing the document, and a form to manage signers. Validation checks ensure that at least one valid email address is provided before sending the document. The page is used to view and update the list of signers for a document.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Breadcrumb](CMP-breadcrumb.md), [Button](CMP-button.md), [Dialog](CMP-dialog.md), [IconButton](CMP-icon-button.md), [Tooltip](CMP-tooltip.md)
- Used by: [Recipients Page](../pages/PAGE-documents-detail-recipients.md)

```mermaid
flowchart LR
  CMP_recipients_page["RecipientsPage"]
  CMP_breadcrumb["Breadcrumb"]
  CMP_button["Button"]
  CMP_dialog["Dialog"]
  CMP_icon_button["IconButton"]
  CMP_tooltip["Tooltip"]
  CMP_recipients_page -->|renders| CMP_breadcrumb
  CMP_recipients_page -->|renders| CMP_button
  CMP_recipients_page -->|renders| CMP_dialog
  CMP_dialog -->|renders| CMP_button
  CMP_recipients_page -->|renders| CMP_icon_button
  CMP_recipients_page -->|renders| CMP_tooltip
```

**Evidence**

- `apps/web/pages/documents/[id]/recipients.tsx#L32-L350`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation checks ensure that at least one valid email address is provided before sending the document.
- ✅ **code**: `apps/web/pages/documents/[id]/recipients.tsx#L32-L350` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
