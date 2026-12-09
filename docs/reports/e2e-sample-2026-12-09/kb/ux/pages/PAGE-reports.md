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
  navigates_to:
    - PAGE-admin-users
    - PAGE-orders
evidence:
  runtime:
    - visited /reports
updated: '2026-12-05'
---

# Reports

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
