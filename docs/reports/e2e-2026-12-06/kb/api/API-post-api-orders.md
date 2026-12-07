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
updated: '2026-12-06'
---

# POST /api/orders

## Summary
<!-- kbx:auto:summary -->
This endpoint handles creating new orders. When a POST request is made to `/api/orders`, it expects a JSON body containing order items. If the request does not include any items, it returns a 400 Bad Request response with an error message. Otherwise, it creates a new order with a pending status and returns a 201 Created response. Developers and QA engineers use this endpoint to test and integrate order creation functionality.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/orders` | express | inline |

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
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ✅ **code**: `backend/src/routes/orders.ts#L18-L21` exists
- ✅ **critique**: summary is supported by the code (local)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
