---
id: MOD-orders
type: Module
title: Orders
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: orders
edges:
  part_of:
    - PRD-sample-app
updated: '2026-12-09'
---

# Orders

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Sample App](../products/PRD-sample-app.md)
- Used by: [GET /api/orders](../../api/API-get-api-orders.md), [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md), [POST /api/orders](../../api/API-post-api-orders.md), [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md), [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md), [Order](../../data/entities/ENT-order.md), [Orders Page](../../ux/pages/PAGE-orders.md), [Order Detail Page](../../ux/pages/PAGE-orders-detail.md), [New Order Form: “Create order” (submit)](../../ux/interactions/ACT-new-order-form-submit-create-order.md), [Order Detail Page: “Cancel order” (click)](../../ux/interactions/ACT-order-detail-page-click-cancel-order.md), [Orders Page: “Export CSV” (click)](../../ux/interactions/ACT-orders-page-click-export-csv.md)

```mermaid
flowchart LR
  MOD_orders{{"Orders"}}
  API_get_api_orders(["GET /api/orders"])
  API_get_api_orders_by_id(["GET /api/orders/:param"])
  API_post_api_orders(["POST /api/orders"])
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  API_get_api_orders_export_csv(["GET /api/orders/export/csv"])
  ENT_order[("Order")]
  PAGE_orders[["Orders Page"]]
  PAGE_orders_detail[["Order Detail Page"]]
  ACT_new_order_form_submit_create_order["New Order Form: “Create order” (submit)"]
  ACT_order_detail_page_click_cancel_order["Order Detail Page: “Cancel order” (click)"]
  ACT_orders_page_click_export_csv["Orders Page: “Export CSV” (click)"]
  API_get_api_orders -.->|part of| MOD_orders
  API_get_api_orders_by_id -.->|part of| MOD_orders
  API_post_api_orders -.->|part of| MOD_orders
  API_delete_api_orders_by_id -.->|part of| MOD_orders
  API_get_api_orders_export_csv -.->|part of| MOD_orders
  ENT_order -.->|part of| MOD_orders
  PAGE_orders -.->|part of| MOD_orders
  PAGE_orders_detail -.->|part of| MOD_orders
  ACT_new_order_form_submit_create_order -.->|part of| MOD_orders
  ACT_order_detail_page_click_cancel_order -.->|part of| MOD_orders
  ACT_orders_page_click_export_csv -.->|part of| MOD_orders
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
