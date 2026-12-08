---
id: API-post-api-orders
type: Endpoint
title: POST /api/orders
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: POST
  path: /api/orders
  rawPath: /api/orders
  request:
    body:
      - items
    bodyPassThrough: true
  responses:
    - 201
    - 400
edges:
  implements:
    - FEAT-place-an-order-online
  part_of:
    - MOD-orders
  writes:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L18-L21
updated: '2026-12-07'
---

# POST /api/orders

## Summary
<!-- kbx:auto:summary -->
This endpoint handles the creation of new orders via POST requests to `/api/orders`. The request body must contain an `items` field, which is required to have at least one item. Upon receiving a valid request, the endpoint creates a new order with a pending status and returns a `201 Created` response. If the request body is missing the `items` field or if `items` is empty, the endpoint returns a `400 Bad Request` response.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/orders` | express | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `items`; the whole body is passed on (fields not listed in the handler)
- **Responses:** `201`, `400`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Writes: [Order](../data/entities/ENT-order.md)
- Used by: [NewOrderForm](../ux/components/CMP-new-order-form.md)

```mermaid
flowchart LR
  API_post_api_orders(["POST /api/orders"])
  ENT_order[("Order")]
  API_post_api_orders -->|writes| ENT_order
```

**Evidence**

- `backend/src/routes/orders.ts#L18-L21`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `backend/src/routes/orders.ts#L18-L21` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
