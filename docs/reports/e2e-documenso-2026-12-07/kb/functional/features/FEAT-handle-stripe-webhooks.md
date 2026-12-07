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

## Notes
<!-- Free text for everyone. Tools never write here. -->
