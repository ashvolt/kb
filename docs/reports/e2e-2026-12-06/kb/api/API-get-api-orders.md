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
  framework: express
  method: GET
  path: /api/orders
  rawPath: /api/orders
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
updated: '2026-12-06'
---

# GET /api/orders

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves orders from the system via the `/api/orders` URL using the `GET` method. It reads order data from the database based on a provided status query parameter. If no status is specified, it returns all orders. The endpoint is part of the Orders module and is used by the OrdersPage component.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders` | express | inline |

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The endpoint does not validate the status query parameter.
- ✅ **code**: `backend/src/routes/orders.ts#L7-L10` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
