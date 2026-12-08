---
id: FEAT-view-document-statistics
type: Feature
title: View document statistics
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-dashboard
updated: '2026-12-07'
---

# View document statistics

## Summary
<!-- kbx:auto:summary -->
Display a summary of document statuses on the dashboard.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Component [DashboardPage](../../ux/components/CMP-dashboard-page.md)
- Page [Dashboard Page](../../ux/pages/PAGE-dashboard.md)

Evidence: `stats`, `/documents?filter=DRAFT`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=f1c486694c49dc4b out=729fa43323688742 -->
- **Actor:** User
- **Goal:** View document statistics on the dashboard
- **Preconditions:** User has a subscription
- **Trigger:** User navigates to the dashboard

**Main flow**

1. User clicks on the Dashboard Page link
2. DashboardPage component displays the number of draft, waiting, and completed documents
3. User can see counts of documents in each status
4. User can click on links to view documents in each status

**Outcome:** User successfully views the document statistics on the dashboard

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
