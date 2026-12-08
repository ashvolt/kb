---
id: CMP-order-detail-page
type: Component
title: OrderDetailPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  calls:
    - API-delete-api-orders-by-id
    - API-get-api-orders-by-id
  implements:
    - FEAT-cancel-an-order
    - FEAT-view-orders
evidence:
  code:
    - frontend/src/pages/OrderDetailPage.tsx#L11-L11
    - frontend/src/pages/OrderDetailPage.tsx#L4-L21
    - frontend/src/pages/OrderDetailPage.tsx#L8-L8
updated: '2026-12-07'
---

# OrderDetailPage

## Summary
<!-- kbx:auto:summary -->
The OrderDetailPage displays detailed information about a specific order and allows users to cancel the order. This page fetches order details via a GET request to `/api/orders/:param` and provides a button to cancel the order by sending a DELETE request to the same endpoint. The page is used by the App and the Order Detail Page components. Notably, the page shows incomplete handling, as it does not include validation or role-based permissions checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Calls: [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md), [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md)
- Used by: [App](CMP-app.md), [Order Detail Page](../pages/PAGE-orders-detail.md)

```mermaid
flowchart LR
  CMP_order_detail_page["OrderDetailPage"]
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  ENT_order[("Order")]
  API_get_api_orders_by_id(["GET /api/orders/:param"])
  CMP_order_detail_page -->|calls| API_delete_api_orders_by_id
  API_delete_api_orders_by_id -->|writes| ENT_order
  CMP_order_detail_page -->|calls| API_get_api_orders_by_id
  API_get_api_orders_by_id -->|reads| ENT_order
```

**Evidence**

- `frontend/src/pages/OrderDetailPage.tsx#L11-L11`
- `frontend/src/pages/OrderDetailPage.tsx#L4-L21`
- `frontend/src/pages/OrderDetailPage.tsx#L8-L8`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The page is used by the App and the Order Detail Page components is incorrectly stated.
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L4-L21` exists
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L8-L8` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
