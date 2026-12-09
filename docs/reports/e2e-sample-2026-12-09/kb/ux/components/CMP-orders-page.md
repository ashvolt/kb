---
id: CMP-orders-page
type: Component
title: OrdersPage
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
  - react
attrs:
  framework: react
  isPage: true
edges:
  calls:
    - API-get-api-orders
    - API-get-api-orders-export-csv
  renders:
    - CMP-new-order-form
    - CMP-order-table
evidence:
  code:
    - frontend/src/pages/OrdersPage.tsx#L11-L11
    - frontend/src/pages/OrdersPage.tsx#L14-L14
    - frontend/src/pages/OrdersPage.tsx#L6-L29
updated: '2026-12-09'
---

# OrdersPage

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**What the user can do**

- “Export CSV” (click): sends [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md); _no message when it fails_.

**Events**

| Element | Event | Handler | Runs | API | After |
|---|---|---|---|---|---|
| `<button>` “Export CSV” | `click` | `exportCsv` | `OrdersPage.exportCsv` | [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md) |  |

**Relationships**

- Renders: [NewOrderForm](CMP-new-order-form.md), [OrderTable](CMP-order-table.md)
- Calls: [GET /api/orders](../../api/API-get-api-orders.md), [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md)
- Used by: [App](CMP-app.md), [Orders Page](../pages/PAGE-orders.md), [Orders Page: “Export CSV” (click)](../interactions/ACT-orders-page-click-export-csv.md)

```mermaid
flowchart LR
  CMP_orders_page["OrdersPage"]
  CMP_new_order_form["NewOrderForm"]
  API_post_api_orders(["POST /api/orders"])
  ENT_order[("Order")]
  CMP_order_table["OrderTable"]
  API_get_api_orders(["GET /api/orders"])
  API_get_api_orders_export_csv(["GET /api/orders/export/csv"])
  CMP_orders_page -->|renders| CMP_new_order_form
  CMP_new_order_form -->|calls| API_post_api_orders
  API_post_api_orders -->|writes| ENT_order
  CMP_orders_page -->|renders| CMP_order_table
  CMP_orders_page -->|calls| API_get_api_orders
  API_get_api_orders -->|reads| ENT_order
  CMP_orders_page -->|calls| API_get_api_orders_export_csv
  API_get_api_orders_export_csv -->|reads| ENT_order
```

**Evidence**

- `frontend/src/pages/OrdersPage.tsx#L11-L11`
- `frontend/src/pages/OrdersPage.tsx#L14-L14`
- `frontend/src/pages/OrdersPage.tsx#L6-L29`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L14-L14` exists
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L6-L29` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
