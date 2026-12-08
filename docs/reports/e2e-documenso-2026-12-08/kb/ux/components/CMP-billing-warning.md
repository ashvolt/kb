---
id: CMP-billing-warning
type: Component
title: BillingWarning
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - apps/web/components/billing-warning.tsx#L6-L51
updated: '2026-12-07'
---

# BillingWarning

## Summary
<!-- kbx:auto:summary -->
The BillingWarning component displays alerts to users based on their subscription status. If the subscription is past due, it shows a yellow warning prompting the user to update their payment information. If the subscription is inactive, it shows a red warning informing the user that they can still view and edit documents but will not be able to send or create new ones, with links to update their payment information. This component is used by the Layout component.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [Layout](CMP-layout.md)

**Evidence**

- `apps/web/components/billing-warning.tsx#L6-L51`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/components/billing-warning.tsx#L6-L51` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
