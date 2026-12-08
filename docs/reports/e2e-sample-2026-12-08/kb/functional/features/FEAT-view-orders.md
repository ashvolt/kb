---
id: FEAT-view-orders
type: Feature
title: View orders
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-orders
updated: '2026-12-07'
---

# View orders

## Summary
<!-- kbx:auto:summary -->
Displays a list of orders and allows navigating to the detail page of a specific order.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/orders](../../api/API-get-api-orders.md)
- Endpoint [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md)
- Component [OrderDetailPage](../../ux/components/CMP-order-detail-page.md)
- Component [OrderTable](../../ux/components/CMP-order-table.md)
- Component [OrdersPage](../../ux/components/CMP-orders-page.md)
- Page [Orders Page](../../ux/pages/PAGE-orders.md)
- Page [Order Detail Page](../../ux/pages/PAGE-orders-detail.md)

Evidence: `/orders`, `GET /api/orders`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=ca628137ab1a45b0 out=3eb6826c84bbcf91 -->
- **Actor:** User
- **Goal:** View and manage orders
- **Preconditions:** User is logged in; User has access to the Orders module
- **Trigger:** User navigates to the Orders Page

**Main flow**

1. User opens the Orders Page and sees a list of orders filtered by status
2. User can click on an order to view its details on the Order Detail Page
3. On the Order Detail Page, user can see the order's total amount and status
4. If the user has the 'admin' role, they can click a 'Cancel' button to delete the order via a DELETE request to `/api/orders/:id`

**Alternative and error flows**

- If the order ID is invalid, the system returns a 404 status
- If the user does not have the 'admin' role, they cannot cancel the order

**Outcome:** User successfully views and manages orders, or encounters an error if the order ID is invalid or the user does not have the necessary permissions

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
