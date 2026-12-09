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
updated: '2026-12-09'
---

# Orders Page

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
  API_get_api_orders_export_csv(["GET /api/orders/export/csv"])
  PAGE_orders -->|renders| CMP_orders_page
  CMP_orders_page -->|renders| CMP_new_order_form
  CMP_new_order_form -->|calls| API_post_api_orders
  CMP_orders_page -->|renders| CMP_order_table
  CMP_orders_page -->|calls| API_get_api_orders
  API_get_api_orders -->|reads| ENT_order
  CMP_orders_page -->|calls| API_get_api_orders_export_csv
  API_get_api_orders_export_csv -->|reads| ENT_order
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
- ✅ **code**: `frontend/src/App.tsx#L10-L10` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
