---
id: API-delete-api-orders-by-id
type: Endpoint
title: 'DELETE /api/orders/:param'
status: changed
confidence: 0.8
origin: discovery.static
tags:
  - api
  - express
attrs:
  auth:
    - requireRole("admin")
  dataAccess:
    - entity: Order
      op: write
      call: Order.findByIdAndDelete
      ref: backend/src/routes/orders.ts#L24-L24
  framework: express
  handlerChain:
    - 'DELETE /:id'
  method: DELETE
  path: '/api/orders/:param'
  rawPath: '/api/orders/:id'
  request:
    path:
      - id
  responses:
    - 204
edges:
  part_of:
    - MOD-orders
  writes:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L23-L26
  runtime:
    - 'called by “Cancel order” on /orders/:param'
updated: '2026-12-09'
---

# DELETE /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `DELETE` | `/api/orders/:param` | express | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `204`
- **Access check:** `requireRole("admin")`

**In the code**

- **Data:** writes Order via `Order.findByIdAndDelete`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Writes: [Order](../data/entities/ENT-order.md)
- Used by: [OrderDetailPage](../ux/components/CMP-order-detail-page.md), [Order Detail Page: “Cancel order” (click)](../ux/interactions/ACT-order-detail-page-click-cancel-order.md)

```mermaid
flowchart LR
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  ENT_order[("Order")]
  API_delete_api_orders_by_id -->|writes| ENT_order
```

**Evidence**

- `backend/src/routes/orders.ts#L23-L26`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `backend/src/routes/orders.ts#L23-L26` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes

Checked by QA.
<!-- Free text for everyone. Tools never write here. -->
