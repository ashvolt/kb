---
id: FEAT-cancel-an-order
type: Feature
title: Cancel an order
status: proposed
confidence: 0.7
origin: discovery.intake
tags:
  - intake
edges:
  realizes:
    - CAP-order-management
  sourced_from:
    - SRC-orders-brd
evidence:
  sources:
    - SRC-orders-brd
updated: '2026-12-07'
---

# Cancel an order

## Summary
<!-- kbx:auto:summary -->
Customers can cancel an order before it ships.
<!-- /kbx:auto:summary -->

## From the sources
<!-- kbx:auto:sources -->
> Customers must be able to cancel an order as long as it has not shipped.
>
> — [SRC-orders-brd](../../sources/SRC-orders-brd.md)
<!-- /kbx:auto:sources -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=5440be1ae185589d out=a73dc490157b472d -->
- **Actor:** User
- **Goal:** Cancel an order
- **Preconditions:** The user has the 'admin' role
- **Trigger:** The user identifies an order to cancel

**Main flow**

1. The user navigates to the OrderDetailPage for the specific order
2. The user clicks the 'Cancel' button on the OrderDetailPage
3. The system sends a DELETE request to the API endpoint /api/orders/:id
4. The system checks if the user has the 'admin' role
5. The system deletes the order if the user is an admin and returns a 204 No Content response
6. The system displays an error message if the user does not have the 'admin' role

**Alternative and error flows**

- If the order does not exist, the system returns a 404 status

**Outcome:** The order is successfully canceled if the user is an admin, or an error is shown if the user does not have the 'admin' role

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
