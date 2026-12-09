---
id: API-get-api-orders-by-id
type: Endpoint
title: 'GET /api/orders/:param'
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - api
  - express
attrs:
  dataAccess:
    - entity: Order
      op: read
      call: Order.findById
      ref: backend/src/routes/orders.ts#L13-L13
  framework: express
  handlerChain:
    - 'GET /:id'
  method: GET
  path: '/api/orders/:param'
  rawPath: '/api/orders/:id'
  request:
    path:
      - id
  responses:
    - 200
    - 404
edges:
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L12-L16
  runtime:
    - 'called from /orders/:param'
updated: '2026-12-09'
---

# GET /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/:param` | express | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `200`, `404`

**In the code**

- **Data:** reads Order via `Order.findById`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Reads: [Order](../data/entities/ENT-order.md)
- Used by: [OrderDetailPage](../ux/components/CMP-order-detail-page.md)

```mermaid
flowchart LR
  API_get_api_orders_by_id(["GET /api/orders/:param"])
  ENT_order[("Order")]
  API_get_api_orders_by_id -->|reads| ENT_order
```

**Evidence**

- `backend/src/routes/orders.ts#L12-L16`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `backend/src/routes/orders.ts#L12-L16` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
