---
id: FEAT-reserve-inventory
type: Feature
title: Reserve inventory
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

# Reserve inventory

## Summary
<!-- kbx:auto:summary -->
Reserve a specific quantity of an item in stock.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /inventory/stock/:param/reserve](../../api/API-post-inventory-stock-by-id-reserve.md)

Evidence: `POST /inventory/stock/:param/reserve`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
