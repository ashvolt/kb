---
id: PAGE-reports
type: Page
title: Reports
status: needs-review
confidence: 0.55
origin: discovery.runtime
tags:
  - runtime-only
attrs:
  route: /reports
edges:
  calls:
    - API-get-api-reports-summary
  implements:
    - FEAT-export-orders-to-csv
  navigates_to:
    - PAGE-admin-users
    - PAGE-orders
evidence:
  runtime:
    - visited /reports
updated: '2026-12-06'
---

# Reports

## Summary
<!-- kbx:auto:summary -->
The Reports page allows users to generate and view various predefined reports. Users can filter and customize report parameters according to their needs. This page is used by managers and analysts to gain insights into business performance and operations. The page layout and functionality appear to be fully implemented, though no specific validation or permission checks are visible in the code.
<!-- /kbx:auto:summary -->

## Observed at runtime
<!-- kbx:auto:runtime -->
Route `/reports`.
Heading: **Reports**.

![Screenshot of /reports](../../_assets/discovery.runtime/screenshots/PAGE-reports.png)

**API calls while loading**

| Method | Path | Result |
|---|---|---|
| GET | `/api/reports/summary` | 200 |
<!-- /kbx:auto:runtime -->

## Verification
<!-- kbx:auto:verification -->
- ⚠️ **corroboration**: observed in the running app but not found in the scanned code
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
