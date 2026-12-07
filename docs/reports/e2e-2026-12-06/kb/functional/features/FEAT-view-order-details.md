---
id: FEAT-view-order-details
type: Feature
title: View order details
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-orders
updated: '2026-12-06'
---

# View order details

## Summary
<!-- kbx:auto:summary -->
Allows users to view detailed information about an order.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md)
- Page [Order Detail Page](../../ux/pages/PAGE-orders-detail.md)

Evidence: `/orders/:id`, `GET /api/orders/:param`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
