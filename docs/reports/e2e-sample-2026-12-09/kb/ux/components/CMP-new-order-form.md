---
id: CMP-new-order-form
type: Component
title: NewOrderForm
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
  - react
attrs:
  framework: react
  isPage: false
edges:
  calls:
    - API-post-api-orders
evidence:
  code:
    - frontend/src/components/NewOrderForm.tsx#L4-L16
    - frontend/src/components/NewOrderForm.tsx#L7-L7
updated: '2026-12-09'
---

# NewOrderForm

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**What the user can do**

- “Create order” (submit): sends [POST /api/orders](../../api/API-post-api-orders.md); _no message when it fails_.

**Events**

| Element | Event | Handler | Runs | API | After |
|---|---|---|---|---|---|
| `<form>` “Create order” | `submit` | `(e) => { e.preventDefault(); submit(); }` | `NewOrderForm.submit` | [POST /api/orders](../../api/API-post-api-orders.md) |  |

**Relationships**

- Calls: [POST /api/orders](../../api/API-post-api-orders.md)
- Used by: [OrdersPage](CMP-orders-page.md), [New Order Form: “Create order” (submit)](../interactions/ACT-new-order-form-submit-create-order.md)

```mermaid
flowchart LR
  CMP_new_order_form["NewOrderForm"]
  API_post_api_orders(["POST /api/orders"])
  ENT_order[("Order")]
  CMP_new_order_form -->|calls| API_post_api_orders
  API_post_api_orders -->|writes| ENT_order
```

**Evidence**

- `frontend/src/components/NewOrderForm.tsx#L4-L16`
- `frontend/src/components/NewOrderForm.tsx#L7-L7`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L4-L16` exists
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L7-L7` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
