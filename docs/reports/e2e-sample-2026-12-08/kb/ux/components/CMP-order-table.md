---
id: CMP-order-table
type: Component
title: OrderTable
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  implements:
    - FEAT-view-orders
evidence:
  code:
    - frontend/src/components/OrderTable.tsx#L3-L13
updated: '2026-12-07'
---

# OrderTable

## Summary
<!-- kbx:auto:summary -->
OrderTable is a component used on the OrdersPage to display a table of orders. It maps through an array of orders, rendering each as a table row with links to individual order details, the total amount, and the order status. The component uses dynamic data passed as a prop, but the code does not include validation or role-based permissions.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [OrdersPage](CMP-orders-page.md)

**Evidence**

- `frontend/src/components/OrderTable.tsx#L3-L13`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `frontend/src/components/OrderTable.tsx#L3-L13` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
