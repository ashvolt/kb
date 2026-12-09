---
id: API-get-api-orders
type: Endpoint
title: GET /api/orders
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
      call: Order.find
      ref: backend/src/routes/orders.ts#L9-L9
  framework: express
  handlerChain:
    - GET /
  method: GET
  path: /api/orders
  rawPath: /api/orders
  request:
    query:
      - status
  responses:
    - 200
edges:
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L7-L10
  runtime:
    - called from /orders
updated: '2026-12-09'
---

# GET /api/orders

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders` | express | inline |

**Interface** (as the handler's code shows it)

- **Query parameters:** `status`
- **Responses:** `200`

**In the code**

- **Data:** reads Order via `Order.find`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Reads: [Order](../data/entities/ENT-order.md)
- Used by: [OrdersPage](../ux/components/CMP-orders-page.md)

```mermaid
flowchart LR
  API_get_api_orders(["GET /api/orders"])
  ENT_order[("Order")]
  API_get_api_orders -->|reads| ENT_order
```

**Evidence**

- `backend/src/routes/orders.ts#L7-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `backend/src/routes/orders.ts#L7-L10` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
