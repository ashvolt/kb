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

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=17fdd20818ab8c79 out=97a4cbc9e7598541 -->
- **Actor:** User
- **Goal:** Initiate a payment session with Stripe
- **Preconditions:** none shown in the code
- **Trigger:** User wants to make a payment

**Main flow**

1. Send a request to the '/api/stripe/checkout-session' endpoint
2. Receive a response containing a Stripe checkout session URL
3. Navigate to the provided URL to start the payment process

**Outcome:** User is redirected to Stripe for payment

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
