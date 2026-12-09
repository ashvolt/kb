---
id: PAGE-home
type: Page
title: Home
status: needs-review
confidence: 0.55
origin: discovery.runtime
tags:
  - runtime-only
attrs:
  route: /
edges:
  navigates_to:
    - PAGE-admin-users
    - PAGE-orders
    - PAGE-reports
evidence:
  runtime:
    - visited /
updated: '2026-12-05'
---

# Home

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Observed at runtime
<!-- kbx:auto:runtime -->
Route `/`.
Heading: **Welcome**.

![Screenshot of /](../../_assets/discovery.runtime/screenshots/PAGE-home.png)
<!-- /kbx:auto:runtime -->

## Verification
<!-- kbx:auto:verification -->
- ⚠️ **corroboration**: observed in the running app but not found in the scanned code
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
