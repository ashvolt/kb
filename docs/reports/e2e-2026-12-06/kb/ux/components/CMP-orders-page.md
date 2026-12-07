---
id: CMP-orders-page
type: Component
title: OrdersPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: true
edges:
  calls:
    - API-get-api-orders
  implements:
    - FEAT-cancel-an-order
  renders:
    - CMP-new-order-form
    - CMP-order-table
evidence:
  code:
    - frontend/src/pages/OrdersPage.tsx#L11-L11
    - frontend/src/pages/OrdersPage.tsx#L6-L29
updated: '2026-12-06'
---

# OrdersPage

## Summary
<!-- kbx:auto:summary -->
The OrdersPage component displays a list of orders and allows users to filter them by status. It fetches orders from the API based on the selected status and updates the order list dynamically. Users can also export the order data as a CSV file. The page uses a select dropdown to filter orders and a button to trigger CSV export. Validation and permissions are not explicitly shown in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [NewOrderForm](CMP-new-order-form.md), [OrderTable](CMP-order-table.md)
- Calls: [GET /api/orders](../../api/API-get-api-orders.md)
- Used by: [App](CMP-app.md), [Orders Page](../pages/PAGE-orders.md)

```mermaid
flowchart LR
  CMP_orders_page["OrdersPage"]
  CMP_new_order_form["NewOrderForm"]
  API_post_api_orders(["POST /api/orders"])
  ENT_order[("Order")]
  CMP_order_table["OrderTable"]
  API_get_api_orders(["GET /api/orders"])
  CMP_orders_page -->|renders| CMP_new_order_form
  CMP_new_order_form -->|calls| API_post_api_orders
  API_post_api_orders -->|writes| ENT_order
  CMP_orders_page -->|renders| CMP_order_table
  CMP_orders_page -->|calls| API_get_api_orders
  API_get_api_orders -->|reads| ENT_order
```

**Evidence**

- `frontend/src/pages/OrdersPage.tsx#L11-L11`
- `frontend/src/pages/OrdersPage.tsx#L6-L29`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Validation and permissions are not explicitly shown in the code.
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L6-L29` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
