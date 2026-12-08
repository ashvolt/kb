---
id: API-delete-api-orders-by-id
type: Endpoint
title: 'DELETE /api/orders/:param'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  auth:
    - requireRole("admin")
  framework: express
  method: DELETE
  path: '/api/orders/:param'
  rawPath: '/api/orders/:id'
  request:
    path:
      - id
  responses:
    - 204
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
updated: '2026-12-07'
---

# DELETE /api/orders/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the deletion of an order by its ID. Only users with the "admin" role can perform this action. When called successfully, it returns a `204 No Content` response. The endpoint is part of the Orders module and interacts with the Order entity.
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
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
