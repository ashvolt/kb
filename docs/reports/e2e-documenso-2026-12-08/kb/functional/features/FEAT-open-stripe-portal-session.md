---
id: FEAT-open-stripe-portal-session
type: Feature
title: Open Stripe Portal Session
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

# Open Stripe Portal Session

## Summary
<!-- kbx:auto:summary -->
Provide a session for users to manage their Stripe account.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [ANY /api/stripe/portal-session](../../api/API-any-api-stripe-portal-session.md)

Evidence: `/api/stripe/portal-session`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=0a36bf64f6cbd274 out=5320b39c186149d7 -->
- **Actor:** User
- **Goal:** Initiate a Stripe portal session to manage their account
- **Preconditions:** none shown in the code
- **Trigger:** User needs to access their Stripe account settings

**Main flow**

1. Send a request to the `/api/stripe/portal-session` endpoint using the `ANY` HTTP method
2. The application processes the request and generates a Stripe portal session
3. The application returns a response with a URL to the Stripe portal session
4. User is redirected to the Stripe portal where they can manage their account

**Outcome:** User successfully initiates a Stripe portal session to manage their account

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
