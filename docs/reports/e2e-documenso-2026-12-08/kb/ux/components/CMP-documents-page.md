---
id: CMP-documents-page
type: Component
title: DocumentsPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  renders:
    - CMP-button
    - CMP-icon-button
    - CMP-select-box
evidence:
  code:
    - apps/web/pages/documents.tsx#L25-L408
updated: '2026-12-07'
---

# DocumentsPage

## Summary
<!-- kbx:auto:summary -->
The DocumentsPage component renders buttons, icon buttons, and select boxes to manage document listings. It filters documents based on status and creation date, and updates the document list when the page loads or filters change. The page uses subscription status to enable or disable the "Add Document" button. Filtering is applied using selected status and creation date filters, and the document list is reloaded if no documents are initially present.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md), [IconButton](CMP-icon-button.md), [SelectBox](CMP-select-box.md)
- Used by: [Documents Page](../pages/PAGE-documents.md)

```mermaid
flowchart LR
  CMP_documents_page["DocumentsPage"]
  CMP_button["Button"]
  CMP_icon_button["IconButton"]
  CMP_select_box["SelectBox"]
  CMP_documents_page -->|renders| CMP_button
  CMP_documents_page -->|renders| CMP_icon_button
  CMP_documents_page -->|renders| CMP_select_box
```

**Evidence**

- `apps/web/pages/documents.tsx#L25-L408`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states the page uses subscription status to enable or disable the 'Add Document' button, which is not shown in the code or facts.
- ✅ **code**: `apps/web/pages/documents.tsx#L25-L408` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
