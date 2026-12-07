---
id: PAGE-orders
type: Page
title: Orders Page
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - ux
attrs:
  component: OrdersPage
  framework: react-router
  rawRoute: /orders
  route: /orders
edges:
  calls:
    - API-get-api-orders
    - API-get-api-orders-export-csv
  implements:
    - FEAT-export-orders-to-csv
  navigates_to:
    - PAGE-admin-users
    - PAGE-orders-detail
    - PAGE-reports
  part_of:
    - MOD-orders
  renders:
    - CMP-orders-page
evidence:
  code:
    - frontend/src/App.tsx#L10-L10
  runtime:
    - visited /orders
updated: '2026-12-06'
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

## Observed at runtime
<!-- kbx:auto:runtime -->
Route `/orders`.
Heading: **Orders**.

![Screenshot of /orders](../../_assets/discovery.runtime/screenshots/PAGE-orders.png)

**API calls while loading**

| Method | Path | Result |
|---|---|---|
| GET | `/api/orders` | 200 |

**What the actions call**

| Action | Method | Path | Result |
|---|---|---|---|
| “Export CSV” | GET | `/api/orders/export/csv` |  |

**Actions offered**: “Export CSV”

**Forms**: New order
<!-- /kbx:auto:runtime -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Posts new orders to the same endpoint
- ✅ **code**: `frontend/src/App.tsx#L10-L10` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
