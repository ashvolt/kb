---
id: CMP-order-detail-page
type: Component
title: OrderDetailPage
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
    - API-delete-api-orders-by-id
    - API-get-api-orders-by-id
evidence:
  code:
    - frontend/src/pages/OrderDetailPage.tsx#L11-L11
    - frontend/src/pages/OrderDetailPage.tsx#L4-L21
    - frontend/src/pages/OrderDetailPage.tsx#L8-L8
updated: '2026-12-09'
---

# OrderDetailPage

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**What the user can do**

- “Cancel order” (click): sends [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md); _no message when it fails_.

**Events**

| Element | Event | Handler | Runs | API | After |
|---|---|---|---|---|---|
| `<button>` “Cancel order” | `click` | `cancel` | `OrderDetailPage.cancel` | [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md) |  |

**Relationships**

- Calls: [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md), [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md)
- Used by: [App](CMP-app.md), [Order Detail Page](../pages/PAGE-orders-detail.md), [Order Detail Page: “Cancel order” (click)](../interactions/ACT-order-detail-page-click-cancel-order.md)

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
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L4-L21` exists
- ✅ **code**: `frontend/src/pages/OrderDetailPage.tsx#L8-L8` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
