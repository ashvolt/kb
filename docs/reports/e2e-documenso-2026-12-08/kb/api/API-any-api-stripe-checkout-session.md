---
id: API-any-api-stripe-checkout-session
type: Endpoint
title: ANY /api/stripe/checkout-session
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: ANY
  path: /api/stripe/checkout-session
  rawPath: /api/stripe/checkout-session
edges:
  implements:
    - FEAT-initiate-stripe-checkout
  part_of:
    - MOD-stripe
evidence:
  code:
    - apps/web/pages/api/stripe/checkout-session.ts#L1-L1
updated: '2026-12-07'
---

# ANY /api/stripe/checkout-session

## Summary
<!-- kbx:auto:summary -->
This endpoint handles checkout sessions for Stripe. It uses the `ANY` HTTP method and is part of the Stripe module. The handler is defined in the `@documenso/lib/stripe/handlers/checkout-session` module. Note that the implementation details are not provided in the code snippet, so the exact functionality remains unclear.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `ANY` | `/api/stripe/checkout-session` | nextjs-pages | inline |

**Relationships**

- Part of: [Stripe](../business/modules/MOD-stripe.md)

**Evidence**

- `apps/web/pages/api/stripe/checkout-session.ts#L1-L1`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/stripe/checkout-session.ts#L1-L1` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
