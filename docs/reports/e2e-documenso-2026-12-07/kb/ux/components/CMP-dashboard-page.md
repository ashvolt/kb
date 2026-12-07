---
id: CMP-dashboard-page
type: Component
title: DashboardPage
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  implements:
    - FEAT-view-document-statistics
evidence:
  code:
    - apps/web/pages/dashboard.tsx#L29-L128
updated: '2026-12-07'
---

# DashboardPage

## Summary
<!-- kbx:auto:summary -->
The DashboardPage component displays key statistics and provides a file upload option for PDF documents. It shows the number of draft, waiting, and completed documents, and includes a button to upload a new PDF. The page checks if the user has a subscription before allowing document uploads.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [Dashboard Page](../pages/PAGE-dashboard.md)

**Evidence**

- `apps/web/pages/dashboard.tsx#L29-L128`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/dashboard.tsx#L29-L128` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
