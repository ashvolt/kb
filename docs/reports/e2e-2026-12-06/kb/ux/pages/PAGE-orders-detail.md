---
id: PAGE-orders-detail
type: Page
title: Order Detail Page
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - ux
attrs:
  component: OrderDetailPage
  framework: react-router
  rawRoute: '/orders/:id'
  route: '/orders/:param'
edges:
  calls:
    - API-delete-api-orders-by-id
    - API-get-api-orders-by-id
  implements:
    - FEAT-cancel-an-order
    - FEAT-view-order-details
  navigates_to:
    - PAGE-admin-users
    - PAGE-orders
    - PAGE-reports
  part_of:
    - MOD-orders
  renders:
    - CMP-order-detail-page
evidence:
  code:
    - frontend/src/App.tsx#L11-L11
  runtime:
    - 'visited /orders/:param'
updated: '2026-12-06'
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

## Observed at runtime
<!-- kbx:auto:runtime -->
Route `/orders/:param`, seen as `/orders/1`.

![Screenshot of /orders/:param](../../_assets/discovery.runtime/screenshots/PAGE-orders-detail.png)

**API calls while loading**

| Method | Path | Result |
|---|---|---|
| GET | `/api/orders/:param` | 200 |

**What the actions call**

| Action | Method | Path | Result |
|---|---|---|---|
| “Cancel order” | DELETE | `/api/orders/:param` | blocked (read-only crawl) |

**Actions offered**: “Cancel order”
<!-- /kbx:auto:runtime -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: It is accessible via the route /orders/:param.
- ✅ **code**: `frontend/src/App.tsx#L11-L11` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
