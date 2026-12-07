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
  framework: express
  method: GET
  path: '/api/orders/:param'
  rawPath: '/api/orders/:id'
edges:
  implements:
    - FEAT-view-order-details
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L12-L16
  runtime:
    - 'called from /orders/:param'
updated: '2026-12-06'
---

# GET /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a specific order by its ID. When a GET request is made to `/api/orders/:id`, the system checks if an order with the provided ID exists. If the order is found, it is returned in JSON format; otherwise, a 404 status is returned. This endpoint is used by the OrderDetailPage to display detailed information about a particular order.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/:param` | express | inline |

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: GET /api/orders/:param is not exactly the same as /api/orders/:id
- ✅ **code**: `backend/src/routes/orders.ts#L12-L16` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
