---
id: API-post-api-orders
type: Endpoint
title: POST /api/orders
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - express
attrs:
  dataAccess:
    - entity: Order
      op: write
      call: Order.create
      ref: backend/src/routes/orders.ts#L20-L20
  framework: express
  handlerChain:
    - POST /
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
  validation:
    - field: items
      rule: notEmpty
      message: Order needs at least one item
      status: '400'
      in: body
      source: handler
edges:
  part_of:
    - MOD-orders
  writes:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L18-L21
updated: '2026-12-09'
---

# POST /api/orders

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/api/orders` | express | inline |

**Interface** (as the handler's code shows it)

- **Request body:** `items`; the whole body is passed on (fields not listed in the handler)
- **Responses:** `201`, `400`

**Checked by the server**

| Field | Rule | Message | Status | Checked by |
|---|---|---|---|---|
| items | notEmpty | Order needs at least one item | 400 | handler |

**In the code**

- **Data:** writes Order via `Order.create`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Writes: [Order](../data/entities/ENT-order.md)
- Used by: [NewOrderForm](../ux/components/CMP-new-order-form.md), [New Order Form: “Create order” (submit)](../ux/interactions/ACT-new-order-form-submit-create-order.md)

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
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
