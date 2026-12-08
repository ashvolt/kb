---
id: MOD-stripe
type: Module
title: Stripe
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: stripe
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Stripe

## Summary
<!-- kbx:auto:summary -->
The Stripe module handles interactions with the Stripe payment processing service. It is used by various API endpoints including checkout sessions, portal sessions, subscriptions, and webhooks. The module is integrated into the Subscription entity and is essential for managing payment-related functionalities across different parts of the application.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [ANY /api/stripe/checkout-session](../../api/API-any-api-stripe-checkout-session.md), [ANY /api/stripe/portal-session](../../api/API-any-api-stripe-portal-session.md), [ANY /api/stripe/subscription](../../api/API-any-api-stripe-subscription.md), [ANY /api/stripe/webhook](../../api/API-any-api-stripe-webhook.md), [Subscription](../../data/entities/ENT-subscription.md)

```mermaid
flowchart LR
  MOD_stripe{{"Stripe"}}
  API_any_api_stripe_checkout_session(["ANY /api/stripe/checkout-session"])
  API_any_api_stripe_portal_session(["ANY /api/stripe/portal-session"])
  API_any_api_stripe_subscription(["ANY /api/stripe/subscription"])
  API_any_api_stripe_webhook(["ANY /api/stripe/webhook"])
  ENT_subscription[("Subscription")]
  API_any_api_stripe_checkout_session -.->|part of| MOD_stripe
  API_any_api_stripe_portal_session -.->|part of| MOD_stripe
  API_any_api_stripe_subscription -.->|part of| MOD_stripe
  API_any_api_stripe_webhook -.->|part of| MOD_stripe
  ENT_subscription -.->|part of| MOD_stripe
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Handle Stripe webhooks](../../functional/features/FEAT-handle-stripe-webhooks.md)
- [Initiate Stripe Checkout](../../functional/features/FEAT-initiate-stripe-checkout.md)
- [Open Stripe Portal Session](../../functional/features/FEAT-open-stripe-portal-session.md)
- [Process Stripe subscriptions](../../functional/features/FEAT-process-stripe-subscriptions.md)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
