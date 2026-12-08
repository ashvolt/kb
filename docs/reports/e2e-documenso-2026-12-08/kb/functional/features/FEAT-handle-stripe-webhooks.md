---
id: FEAT-handle-stripe-webhooks
type: Feature
title: Handle Stripe webhooks
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-stripe
updated: '2026-12-07'
---

# Handle Stripe webhooks

## Summary
<!-- kbx:auto:summary -->
Process incoming Stripe webhook events.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [ANY /api/stripe/webhook](../../api/API-any-api-stripe-webhook.md)

Evidence: `ANY /api/stripe/webhook`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=60eeb294ecdea83b out=e0d975f5715ff58b -->
- **Actor:** User
- **Goal:** Process incoming Stripe webhook events
- **Preconditions:** none shown in the code
- **Trigger:** A Stripe webhook event is received

**Main flow**

1. The system receives an HTTP request to the endpoint ANY /api/stripe/webhook
2. The request is handled by the default handler imported from @documenso/lib/stripe/handlers/webhook
3. The handler processes the webhook event according to the Stripe module's logic

**Outcome:** The webhook event is processed and the appropriate actions are taken within the system

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
