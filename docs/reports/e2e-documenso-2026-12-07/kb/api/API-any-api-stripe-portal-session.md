---
id: API-any-api-stripe-portal-session
type: Endpoint
title: ANY /api/stripe/portal-session
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: ANY
  path: /api/stripe/portal-session
  rawPath: /api/stripe/portal-session
edges:
  implements:
    - FEAT-open-stripe-portal-session
  part_of:
    - MOD-stripe
evidence:
  code:
    - apps/web/pages/api/stripe/portal-session.ts#L1-L1
updated: '2026-12-07'
---

# ANY /api/stripe/portal-session

## Summary
<!-- kbx:auto:summary -->
This endpoint handles requests to `/api/stripe/portal-session` using the `ANY` HTTP method in a Next.js application. It is part of the Stripe module and uses a handler from the `@documenso/lib/stripe/handlers/portal-session` library. The endpoint is currently a placeholder, as it simply re-exports the handler without additional logic.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `ANY` | `/api/stripe/portal-session` | nextjs-pages | inline |

**Relationships**

- Part of: [Stripe](../business/modules/MOD-stripe.md)

**Evidence**

- `apps/web/pages/api/stripe/portal-session.ts#L1-L1`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/stripe/portal-session.ts#L1-L1` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
