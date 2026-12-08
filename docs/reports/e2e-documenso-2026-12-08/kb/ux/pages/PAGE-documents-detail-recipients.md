---
id: PAGE-documents-detail-recipients
type: Page
title: Recipients Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: RecipientsPage
  framework: nextjs-pages
  rawRoute: '/documents/[id]/recipients'
  route: '/documents/:param/recipients'
edges:
  implements:
    - FEAT-manage-document-recipients
  part_of:
    - MOD-documents
  renders:
    - CMP-recipients-page
evidence:
  code:
    - 'apps/web/pages/documents/[id]/recipients.tsx#L1-L377'
updated: '2026-12-07'
---

# Recipients Page

## Summary
<!-- kbx:auto:summary -->
The Recipients Page allows users to manage recipients for a document. It displays a list of recipients and provides actions such as adding, editing, and deleting recipients. The page includes validation to ensure email addresses are valid before sending signing requests. Business analysts and document managers use this page to update document recipients. The page is accessible only after the document status is checked, and actions are disabled for completed documents.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/documents/:param/recipients`
- **Component:** `RecipientsPage`

**Relationships**

- Renders: [RecipientsPage](../components/CMP-recipients-page.md)
- Part of: [Documents](../../business/modules/MOD-documents.md)

```mermaid
flowchart LR
  PAGE_documents_detail_recipients[["Recipients Page"]]
  CMP_recipients_page["RecipientsPage"]
  CMP_breadcrumb["Breadcrumb"]
  CMP_button["Button"]
  CMP_dialog["Dialog"]
  CMP_icon_button["IconButton"]
  CMP_tooltip["Tooltip"]
  PAGE_documents_detail_recipients -->|renders| CMP_recipients_page
  CMP_recipients_page -->|renders| CMP_breadcrumb
  CMP_recipients_page -->|renders| CMP_button
  CMP_recipients_page -->|renders| CMP_dialog
  CMP_dialog -->|renders| CMP_button
  CMP_recipients_page -->|renders| CMP_icon_button
  CMP_recipients_page -->|renders| CMP_tooltip
```

**Evidence**

- `apps/web/pages/documents/[id]/recipients.tsx#L1-L377`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Business analysts and document managers use this page to update document recipients.; The page is accessible only after the document status is checked, and actions are disabled for completed documents.
- ✅ **code**: `apps/web/pages/documents/[id]/recipients.tsx#L1-L377` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
