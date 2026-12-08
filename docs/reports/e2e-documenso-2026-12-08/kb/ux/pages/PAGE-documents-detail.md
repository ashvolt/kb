---
id: PAGE-documents-detail
type: Page
title: Documents Detail Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: DocumentsDetailPage
  framework: nextjs-pages
  rawRoute: '/documents/[id]'
  route: '/documents/:param'
edges:
  implements:
    - FEAT-view-document-details
  part_of:
    - MOD-documents
  renders:
    - CMP-documents-detail-page
evidence:
  code:
    - 'apps/web/pages/documents/[id]/index.tsx#L1-L131'
updated: '2026-12-07'
---

# Documents Detail Page

## Summary
<!-- kbx:auto:summary -->
The Documents Detail Page displays detailed information about a specific document, including its title, status, and number of recipients. It also includes a breadcrumb navigation and a button to prepare the document for sending. The page requires authentication and retrieves document details using server-side props, handling potential errors by redirecting to the login page if the user is not authenticated.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/documents/:param`
- **Component:** `DocumentsDetailPage`

**Relationships**

- Renders: [DocumentsDetailPage](../components/CMP-documents-detail-page.md)
- Part of: [Documents](../../business/modules/MOD-documents.md)

```mermaid
flowchart LR
  PAGE_documents_detail[["Documents Detail Page"]]
  CMP_documents_detail_page["DocumentsDetailPage"]
  CMP_breadcrumb["Breadcrumb"]
  CMP_button["Button"]
  CMP_pdfeditor["PDFEditor"]
  CMP_field_type_selector["FieldTypeSelector"]
  CMP_pdfviewer["PDFViewer"]
  CMP_recipient_selector["RecipientSelector"]
  PAGE_documents_detail -->|renders| CMP_documents_detail_page
  CMP_documents_detail_page -->|renders| CMP_breadcrumb
  CMP_documents_detail_page -->|renders| CMP_button
  CMP_documents_detail_page -->|renders| CMP_pdfeditor
  CMP_pdfeditor -->|renders| CMP_field_type_selector
  CMP_pdfeditor -->|renders| CMP_pdfviewer
  CMP_pdfeditor -->|renders| CMP_recipient_selector
```

**Evidence**

- `apps/web/pages/documents/[id]/index.tsx#L1-L131`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The page requires authentication and retrieves document details using server-side props, handling potential errors by redirecting to the login page if the user is not authenticated.
- ✅ **code**: `apps/web/pages/documents/[id]/index.tsx#L1-L131` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
