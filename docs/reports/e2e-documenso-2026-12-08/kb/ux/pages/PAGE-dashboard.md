---
id: PAGE-dashboard
type: Page
title: Dashboard Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: DashboardPage
  framework: nextjs-pages
  rawRoute: /dashboard
  route: /dashboard
edges:
  implements:
    - FEAT-view-document-statistics
  part_of:
    - MOD-dashboard
  renders:
    - CMP-dashboard-page
evidence:
  code:
    - apps/web/pages/dashboard.tsx#L1-L178
updated: '2026-12-07'
---

# Dashboard Page

## Summary
<!-- kbx:auto:summary -->
The Dashboard Page (`/dashboard`) provides an overview of document statuses for the user. It displays counts of documents in draft, waiting for others, and completed states, along with links to view each category. Users can also upload a new PDF document by clicking a button that triggers a file input. The page is accessible only to users with a subscription, as indicated by the conditional rendering of the upload button.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/dashboard`
- **Component:** `DashboardPage`

**Relationships**

- Renders: [DashboardPage](../components/CMP-dashboard-page.md)
- Part of: [Dashboard](../../business/modules/MOD-dashboard.md)

```mermaid
flowchart LR
  PAGE_dashboard[["Dashboard Page"]]
  CMP_dashboard_page["DashboardPage"]
  PAGE_dashboard -->|renders| CMP_dashboard_page
```

**Evidence**

- `apps/web/pages/dashboard.tsx#L1-L178`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The page does not display counts of documents in real-time; the stats are hardcoded to '0'.; The file input button is not hidden when the user does not have a subscription.
- ✅ **code**: `apps/web/pages/dashboard.tsx#L1-L178` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
