---
id: FEAT-process-stripe-subscriptions
type: Feature
title: Process Stripe subscriptions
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

# Process Stripe subscriptions

## Summary
<!-- kbx:auto:summary -->
Handle subscription creation and management through Stripe API.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [ANY /api/stripe/subscription](../../api/API-any-api-stripe-subscription.md)

Evidence: `ANY /api/stripe/subscription`, `writes: ENT-subscription (Subscription)`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
