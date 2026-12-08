---
id: PAGE-orders-detail
type: Page
title: Order Detail Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: OrderDetailPage
  framework: react-router
  rawRoute: '/orders/:id'
  route: '/orders/:param'
edges:
  implements:
    - FEAT-view-orders
  part_of:
    - MOD-orders
  renders:
    - CMP-order-detail-page
evidence:
  code:
    - frontend/src/App.tsx#L11-L11
updated: '2026-12-07'
---

# Order Detail Page

## Summary
<!-- kbx:auto:summary -->
The Order Detail Page displays detailed information about a specific order and allows deletion of the order. It is accessible via the route `/orders/:param` and renders the `OrderDetailPage` component. This page fetches order details via a GET API call and can delete an order via a DELETE API call. The page is part of the Orders module and is used to view and manage individual order records.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/orders/:param`
- **Component:** `OrderDetailPage`

**Relationships**

- Renders: [OrderDetailPage](../components/CMP-order-detail-page.md)
- Part of: [Orders](../../business/modules/MOD-orders.md)

```mermaid
flowchart LR
  PAGE_orders_detail[["Order Detail Page"]]
  CMP_order_detail_page["OrderDetailPage"]
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  ENT_order[("Order")]
  API_get_api_orders_by_id(["GET /api/orders/:param"])
  PAGE_orders_detail -->|renders| CMP_order_detail_page
  CMP_order_detail_page -->|calls| API_delete_api_orders_by_id
  API_delete_api_orders_by_id -->|writes| ENT_order
  CMP_order_detail_page -->|calls| API_get_api_orders_by_id
  API_get_api_orders_by_id -->|reads| ENT_order
```

**Evidence**

- `frontend/src/App.tsx#L11-L11`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The route is specified as `/orders/:param` in the summary, but the code shows `/orders/:id`.
- ✅ **code**: `frontend/src/App.tsx#L11-L11` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
