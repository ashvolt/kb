---
id: API-delete-api-orders-by-id
type: Endpoint
title: 'DELETE /api/orders/:param'
status: draft
confidence: 0.9
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: DELETE
  path: '/api/orders/:param'
  rawPath: '/api/orders/:id'
edges:
  implements:
    - FEAT-cancel-an-order
  part_of:
    - MOD-orders
  writes:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L23-L26
  runtime:
    - 'called by “Cancel order” on /orders/:param'
updated: '2026-12-06'
---

# DELETE /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the deletion of an order by its ID. It is accessible only to users with the "admin" role. When called, it deletes the specified order from the database and returns a 204 No Content response. The endpoint is part of the Orders module and is used by the OrderDetailPage for managing order deletions.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `DELETE` | `/api/orders/:param` | express | inline |

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Writes: [Order](../data/entities/ENT-order.md)
- Used by: [OrderDetailPage](../ux/components/CMP-order-detail-page.md)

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
- ✅ **critique**: summary is supported by the code (local)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
