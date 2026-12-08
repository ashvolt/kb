---
id: API-get-api-orders
type: Endpoint
title: GET /api/orders
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: GET
  path: /api/orders
  rawPath: /api/orders
  request:
    query:
      - status
  responses:
    - 200
edges:
  implements:
    - FEAT-view-orders
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L7-L10
updated: '2026-12-07'
---

# GET /api/orders

## Summary
<!-- kbx:auto:summary -->
The GET /api/orders endpoint retrieves a list of orders based on the provided status query parameter. This endpoint is used by the OrdersPage to fetch orders and is part of the Orders module. It reads from the Order entity and returns a JSON response with HTTP status code 200. The code checks for a `status` query parameter and uses it to filter the orders before sending the response.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders` | express | inline |

**Interface** (as the handler's code shows it)

- **Query parameters:** `status`
- **Responses:** `200`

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
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
