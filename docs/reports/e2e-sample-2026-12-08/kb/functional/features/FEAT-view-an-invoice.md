---
id: FEAT-view-an-invoice
type: Feature
title: View an invoice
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

# View an invoice

## Summary
<!-- kbx:auto:summary -->
Retrieve details of a specific invoice.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /billing/invoices/:param](../../api/API-get-billing-invoices-by-id.md)

Evidence: `/billing/invoices/:param`, `ENT-invoice`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=25bbce03308de3a7 out=aea1e80fdaef446b -->
- **Actor:** User
- **Goal:** View an invoice
- **Preconditions:** none shown in the code
- **Trigger:** The user needs to see the details of a specific invoice.

**Main flow**

1. Open the billing module.
2. Enter the invoice ID into the search field.
3. Click the 'View' button next to the invoice ID.
4. The system displays the invoice details page.
5. Review the invoice information displayed on the page.

**Outcome:** The user successfully views the details of the specified invoice.

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
