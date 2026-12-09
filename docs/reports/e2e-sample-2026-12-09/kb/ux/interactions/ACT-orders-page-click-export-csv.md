---
id: ACT-orders-page-click-export-csv
type: Interaction
title: 'Orders Page: “Export CSV” (click)'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
  - interaction
  - react
attrs:
  chain:
    - OrdersPage.exportCsv
  component: OrdersPage
  element:
    tag: button
    label: Export CSV
  event: click
  framework: react
  handler: exportCsv
edges:
  calls:
    - API-get-api-orders-export-csv
  part_of:
    - CMP-orders-page
    - MOD-orders
evidence:
  code:
    - frontend/src/pages/OrdersPage.tsx#L14-L14
    - frontend/src/pages/OrdersPage.tsx#L24-L24
updated: '2026-12-09'
---

# Orders Page: “Export CSV” (click)

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Element:** `<button>` “Export CSV”
- **Event:** `click`
- **Handler:** `exportCsv`
- **Runs:** `OrdersPage.exportCsv`

**Relationships**

- Part of: [OrdersPage](../components/CMP-orders-page.md), [Orders](../../business/modules/MOD-orders.md)
- Calls: [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md)

```mermaid
flowchart LR
  ACT_orders_page_click_export_csv["Orders Page: “Export CSV” (click)"]
  API_get_api_orders_export_csv(["GET /api/orders/export/csv"])
  ENT_order[("Order")]
  ACT_orders_page_click_export_csv -->|calls| API_get_api_orders_export_csv
  API_get_api_orders_export_csv -->|reads| ENT_order
```

**Evidence**

- `frontend/src/pages/OrdersPage.tsx#L14-L14`
- `frontend/src/pages/OrdersPage.tsx#L24-L24`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **thread**: shows the user nothing when the API call fails (no error message or navigation in an error branch)
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L14-L14` exists
- ✅ **code**: `frontend/src/pages/OrdersPage.tsx#L24-L24` exists
- ✅ **thread**: thread complete: Orders Page: “Export CSV” (click) → GET /api/orders/export/csv → Order
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
