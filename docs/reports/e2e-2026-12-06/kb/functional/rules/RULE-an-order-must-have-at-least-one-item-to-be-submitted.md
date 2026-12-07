---
id: RULE-an-order-must-have-at-least-one-item-to-be-submitted
type: BusinessRule
title: An order must have at least one item to be submitted
status: proposed
confidence: 0.7
origin: discovery.intake
tags:
  - intake
edges:
  part_of:
    - FEAT-place-an-order-online
  sourced_from:
    - SRC-orders-brd
evidence:
  sources:
    - SRC-orders-brd
updated: '2026-12-06'
---

# An order must have at least one item to be submitted

## Summary
<!-- kbx:auto:summary -->
Orders without at least one item cannot be submitted.
<!-- /kbx:auto:summary -->

## From the sources
<!-- kbx:auto:sources -->
> An order without at least one item cannot be submitted.
>
> — [SRC-orders-brd](../../sources/SRC-orders-brd.md)
<!-- /kbx:auto:sources -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
