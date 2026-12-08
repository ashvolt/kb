---
id: CMP-signed
type: Component
title: Signed
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-view-signed-document
  renders:
    - CMP-button
evidence:
  code:
    - 'apps/web/pages/documents/[id]/signed.tsx#L10-L64'
updated: '2026-12-07'
---

# Signed

## Summary
<!-- kbx:auto:summary -->
The Signed component displays a confirmation message when a document has been signed by all recipients. It renders a button to allow the user to download the signed document. The component checks if all recipients have signed the document and updates the UI accordingly, showing different messages based on the signing status. The component is used on the Documents Detail page when a document is in the signed state.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md)
- Used by: [Signed](../pages/PAGE-documents-detail-signed.md)

```mermaid
flowchart LR
  CMP_signed["Signed"]
  CMP_button["Button"]
  CMP_signed -->|renders| CMP_button
```

**Evidence**

- `apps/web/pages/documents/[id]/signed.tsx#L10-L64`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states there is a notification message for when recipients have not signed, but the code shows a typo 'notfied' instead of 'notified' and does not indicate an active notification system.
- ✅ **code**: `apps/web/pages/documents/[id]/signed.tsx#L10-L64` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
