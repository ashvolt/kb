---
id: FEAT-view-invoice-details
type: Feature
title: View invoice details
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-billing
updated: '2026-12-06'
---

# View invoice details

## Summary
<!-- kbx:auto:summary -->
Retrieve specific invoice information
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /billing/invoices/:param](../../api/API-get-billing-invoices-by-id.md)

Evidence: `GET /billing/invoices/:param`, `ENT-invoice (Invoice)`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
