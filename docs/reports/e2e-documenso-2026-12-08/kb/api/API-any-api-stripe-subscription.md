---
id: API-any-api-stripe-subscription
type: Endpoint
title: ANY /api/stripe/subscription
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: ANY
  path: /api/stripe/subscription
  rawPath: /api/stripe/subscription
edges:
  implements:
    - FEAT-process-stripe-subscriptions
  part_of:
    - MOD-stripe
  writes:
    - ENT-subscription
evidence:
  code:
    - apps/web/pages/api/stripe/subscription.ts#L1-L1
updated: '2026-12-07'
---

# ANY /api/stripe/subscription

## Summary
<!-- kbx:auto:summary -->
This endpoint handles subscription-related requests to the Stripe API. It uses the `ANY` HTTP method and is part of the Stripe module. The endpoint writes to the `Subscription` entity. The code indicates that it uses a handler from the `@documenso/lib/stripe/handlers` module for processing subscription requests, but the specific implementation details are not shown in the provided code snippet.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `ANY` | `/api/stripe/subscription` | nextjs-pages | inline |

**Relationships**

- Part of: [Stripe](../business/modules/MOD-stripe.md)
- Writes: [Subscription](../data/entities/ENT-subscription.md)

```mermaid
flowchart LR
  API_any_api_stripe_subscription(["ANY /api/stripe/subscription"])
  ENT_subscription[("Subscription")]
  API_any_api_stripe_subscription -->|writes| ENT_subscription
```

**Evidence**

- `apps/web/pages/api/stripe/subscription.ts#L1-L1`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/stripe/subscription.ts#L1-L1` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
