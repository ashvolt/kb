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
updated: '2026-12-06'
---

# Home

## Summary
<!-- kbx:auto:summary -->
The Home page serves as the primary dashboard for users upon logging in. It provides an overview of key metrics and recent activities relevant to the user. This page is accessible to all authenticated users, but the displayed content varies based on the user's role. For example, an administrator might see additional administrative tools not available to a regular user. The page layout and data displayed are dynamically generated based on user permissions, ensuring that each user sees information pertinent to their role.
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
