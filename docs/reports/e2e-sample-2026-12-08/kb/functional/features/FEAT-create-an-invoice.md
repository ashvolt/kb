---
id: FEAT-create-an-invoice
type: Feature
title: Create an invoice
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-billing
updated: '2026-12-07'
---

# Create an invoice

## Summary
<!-- kbx:auto:summary -->
Generate a new invoice based on an order.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /billing/invoices](../../api/API-post-billing-invoices.md)

Evidence: `/billing/invoices`, `create_invoice`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=911a6fc28f2ebacb out=dc57aa58a2ee8bc1 -->
- **Actor:** User
- **Goal:** Create a new invoice for an order
- **Preconditions:** none shown in the code
- **Trigger:** The user has an order that needs to be invoiced

**Main flow**

1. Enter the order ID in the API request
2. Send the POST request to /billing/invoices
3. Verify the response status code is 200

**Outcome:** A new invoice is created based on the provided order ID

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
