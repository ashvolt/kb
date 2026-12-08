---
id: FEAT-export-orders-to-csv
type: Feature
title: Export orders to CSV
status: proposed
confidence: 0.7
origin: discovery.intake
tags:
  - intake
edges:
  realizes:
    - CAP-order-management
  satisfies:
    - REQ-orders-must-load-quickly
  sourced_from:
    - SRC-orders-brd
evidence:
  sources:
    - SRC-orders-brd
updated: '2026-12-07'
---

# Export orders to CSV

## Summary
<!-- kbx:auto:summary -->
Operations managers can export all orders to CSV for finance reviews.
<!-- /kbx:auto:summary -->

## From the sources
<!-- kbx:auto:sources -->
> The operations manager must be able to export all orders to CSV for the weekly finance review.
>
> — [SRC-orders-brd](../../sources/SRC-orders-brd.md)
<!-- /kbx:auto:sources -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=7e77897a4af90326 out=ef52e1694268c0fc -->
- **Actor:** User
- **Goal:** Export all orders to CSV for finance reviews
- **Preconditions:** The user has the role 'manager'
- **Trigger:** The user needs to prepare a CSV file for finance reviews

**Main flow**

1. Send a GET request to /api/orders/export/csv
2. The system checks the user's role
3. If the user is a manager, the system retrieves all orders
4. The system generates a CSV file containing order IDs, customer emails, and totals
5. The system sends the CSV file as a download

**Outcome:** The user receives a CSV file containing all orders for finance reviews

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
