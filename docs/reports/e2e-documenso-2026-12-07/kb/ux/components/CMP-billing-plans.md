---
id: CMP-billing-plans
type: Component
title: BillingPlans
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-button
evidence:
  code:
    - apps/web/components/billing-plans.tsx#L7-L70
updated: '2026-12-07'
---

# BillingPlans

## Summary
<!-- kbx:auto:summary -->
The `BillingPlans` component renders a list of subscription plans with options for annual or monthly billing. It displays the plan name, price, and a switch to toggle between annual and monthly billing. When a plan is selected, it triggers a fetch to create a checkout session and redirects the user to Stripe for payment. This component is used in the `Settings` page.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Button](CMP-button.md)
- Used by: [Setttings](CMP-setttings.md)

```mermaid
flowchart LR
  CMP_billing_plans["BillingPlans"]
  CMP_button["Button"]
  CMP_billing_plans -->|renders| CMP_button
```

**Evidence**

- `apps/web/components/billing-plans.tsx#L7-L70`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: This component is not specifically stated to be used in the `Settings` page, though it is rendered by `Settings`.
- ✅ **code**: `apps/web/components/billing-plans.tsx#L7-L70` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
