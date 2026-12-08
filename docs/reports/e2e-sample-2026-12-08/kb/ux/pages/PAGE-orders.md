---
id: PAGE-orders
type: Page
title: Orders Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: OrdersPage
  framework: react-router
  rawRoute: /orders
  route: /orders
edges:
  implements:
    - FEAT-view-orders
  part_of:
    - MOD-orders
  renders:
    - CMP-orders-page
evidence:
  code:
    - frontend/src/App.tsx#L10-L10
updated: '2026-12-07'
---

# Orders Page

## Summary
<!-- kbx:auto:summary -->
The Orders Page displays a list of orders and allows users to create new orders. It renders the `OrdersPage` component, which in turn displays an `OrderTable` and a `NewOrderForm`. The page fetches order data from the `/api/orders` endpoint and posts new orders to the same endpoint. The Orders Page is accessible via the `/orders` route.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/orders`
- **Component:** `OrdersPage`

**Relationships**

- Renders: [OrdersPage](../components/CMP-orders-page.md)
- Part of: [Orders](../../business/modules/MOD-orders.md)

```mermaid
flowchart LR
  PAGE_orders[["Orders Page"]]
  CMP_orders_page["OrdersPage"]
  CMP_new_order_form["NewOrderForm"]
  API_post_api_orders(["POST /api/orders"])
  CMP_order_table["OrderTable"]
  API_get_api_orders(["GET /api/orders"])
  ENT_order[("Order")]
  PAGE_orders -->|renders| CMP_orders_page
  CMP_orders_page -->|renders| CMP_new_order_form
  CMP_new_order_form -->|calls| API_post_api_orders
  CMP_orders_page -->|renders| CMP_order_table
  CMP_orders_page -->|calls| API_get_api_orders
  API_get_api_orders -->|reads| ENT_order
```

**Evidence**

- `frontend/src/App.tsx#L10-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary does not show that the Orders Page component is rendered using react-router.
- ✅ **code**: `frontend/src/App.tsx#L10-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
