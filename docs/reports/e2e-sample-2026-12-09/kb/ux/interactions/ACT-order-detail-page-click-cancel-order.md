---
id: ACT-order-detail-page-click-cancel-order
type: Interaction
title: 'Order Detail Page: “Cancel order” (click)'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
  - interaction
  - react
attrs:
  chain:
    - OrderDetailPage.cancel
  component: OrderDetailPage
  element:
    tag: button
    label: Cancel order
  event: click
  framework: react
  handler: cancel
edges:
  calls:
    - API-delete-api-orders-by-id
  part_of:
    - CMP-order-detail-page
    - MOD-orders
evidence:
  code:
    - frontend/src/pages/OrderDetailPage.tsx#L11-L11
    - frontend/src/pages/OrderDetailPage.tsx#L18-L18
updated: '2026-12-09'
---

# Order Detail Page: “Cancel order” (click)

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Element:** `<button>` “Cancel order”
- **Event:** `click`
- **Handler:** `cancel`
- **Runs:** `OrderDetailPage.cancel`

**Relationships**

- Part of: [OrderDetailPage](../components/CMP-order-detail-page.md), [Orders](../../business/modules/MOD-orders.md)
- Calls: [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md)

```mermaid
flowchart LR
  ACT_order_detail_page_click_cancel_order["Order Detail Page: “Cancel order” (click)"]
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  ENT_order[("Order")]
  ACT_order_detail_page_click_cancel_order -->|calls| API_delete_api_orders_by_id
  API_delete_api_orders_by_id -->|writes| ENT_order
```

**Evidence**

- `frontend/src/pages/OrderDetailPage.tsx#L11-L11`
- `frontend/src/pages/OrderDetailPage.tsx#L18-L18`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **thread**: shows the user nothing when the API call fails (no error message or navigation in an error branch)
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L18-L18` exists
- ✅ **thread**: thread complete: Order Detail Page: “Cancel order” (click) → DELETE /api/orders/:param → Order
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
