---
id: API-any-api-stripe-webhook
type: Endpoint
title: ANY /api/stripe/webhook
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: ANY
  path: /api/stripe/webhook
  rawPath: /api/stripe/webhook
edges:
  implements:
    - FEAT-handle-stripe-webhooks
  part_of:
    - MOD-stripe
evidence:
  code:
    - apps/web/pages/api/stripe/webhook.ts#L1-L6
updated: '2026-12-07'
---

# ANY /api/stripe/webhook

## Summary
<!-- kbx:auto:summary -->
This endpoint handles Stripe webhook events. It is accessible via any HTTP method and is part of the Stripe module. The `config` object disables body parsing, and the default handler is imported from the `@documenso/lib/stripe/handlers/webhook` module. This endpoint does not show any specific permissions or validation checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `ANY` | `/api/stripe/webhook` | nextjs-pages | inline |

**Relationships**

- Part of: [Stripe](../business/modules/MOD-stripe.md)

**Evidence**

- `apps/web/pages/api/stripe/webhook.ts#L1-L6`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/stripe/webhook.ts#L1-L6` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
