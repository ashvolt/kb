---
id: CMP-subscription-provider
type: Component
title: SubscriptionProvider
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - packages/lib/stripe/providers/subscription-provider.tsx#L34-L89
updated: '2026-12-07'
---

# SubscriptionProvider

## Summary
<!-- kbx:auto:summary -->
SubscriptionProvider manages and provides subscription data to components within the application. It uses the `useSession` hook to check if a user is authenticated and fetches the subscription status if subscriptions are allowed. The provider context includes the current subscription, whether a subscription exists, and a loading state. Notably, the provider logs subscription details and checks if subscriptions are enabled via an environment variable.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [App](CMP-app.md)

**Evidence**

- `packages/lib/stripe/providers/subscription-provider.tsx#L34-L89`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/lib/stripe/providers/subscription-provider.tsx#L34-L89` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
