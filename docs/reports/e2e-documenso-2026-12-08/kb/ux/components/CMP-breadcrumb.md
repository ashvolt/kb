---
id: CMP-breadcrumb
type: Component
title: Breadcrumb
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - packages/ui/components/breadcrumb/breadcrumb.tsx#L5-L48
updated: '2026-12-07'
---

# Breadcrumb

## Summary
<!-- kbx:auto:summary -->
The Breadcrumb component displays navigation links to help users understand their location within the application. It is used on the DocumentsDetailPage and RecipientsPage. The component maps through an array of items to display a breadcrumb trail, with a "Back" link available if there are at least two items in the array. If there is only one item, the "Back" link points to the first item.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [DocumentsDetailPage](CMP-documents-detail-page.md), [RecipientsPage](CMP-recipients-page.md)

**Evidence**

- `packages/ui/components/breadcrumb/breadcrumb.tsx#L5-L48`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: If there is only one item, the "Back" link points to the first item.
- ✅ **code**: `packages/ui/components/breadcrumb/breadcrumb.tsx#L5-L48` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
