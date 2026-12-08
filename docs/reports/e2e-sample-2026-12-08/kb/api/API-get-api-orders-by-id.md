---
id: API-get-api-orders-by-id
type: Endpoint
title: 'GET /api/orders/:param'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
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
  implements:
    - FEAT-view-orders
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L12-L16
updated: '2026-12-07'
---

# GET /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a specific order by its ID. When a GET request is made to `/api/orders/:id`, the system checks if an order with the given ID exists. If the order is found, it is returned in the response; otherwise, a 404 status is returned. This endpoint is used by the OrderDetailPage to fetch order details.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/:param` | express | inline |

**Interface** (as the handler's code shows it)

- **Path parameters:** `id`
- **Responses:** `200`, `404`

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
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
