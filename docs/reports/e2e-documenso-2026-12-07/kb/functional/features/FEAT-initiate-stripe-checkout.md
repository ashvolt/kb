---
id: FEAT-initiate-stripe-checkout
type: Feature
title: Initiate Stripe Checkout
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

# Initiate Stripe Checkout

## Summary
<!-- kbx:auto:summary -->
Allow users to initiate a payment session with Stripe.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [ANY /api/stripe/checkout-session](../../api/API-any-api-stripe-checkout-session.md)

Evidence: `/api/stripe/checkout-session`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
