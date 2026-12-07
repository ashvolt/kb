---
id: FEAT-view-inventory-stock
type: Feature
title: View inventory stock
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-inventory
updated: '2026-12-06'
---

# View inventory stock

## Summary
<!-- kbx:auto:summary -->
Retrieve the current stock level of a specific inventory item.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /inventory/stock/:param](../../api/API-get-inventory-stock-by-id.md)

Evidence: `GET /inventory/stock/:param`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
