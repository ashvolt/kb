---
id: ACT-new-order-form-submit-create-order
type: Interaction
title: 'New Order Form: “Create order” (submit)'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
  - interaction
  - react
attrs:
  chain:
    - NewOrderForm.submit
  component: NewOrderForm
  element:
    tag: form
    label: Create order
  event: submit
  framework: react
  handler: '(e) => { e.preventDefault(); submit(); }'
edges:
  calls:
    - API-post-api-orders
  part_of:
    - CMP-new-order-form
    - MOD-orders
evidence:
  code:
    - frontend/src/components/NewOrderForm.tsx#L11-L11
    - frontend/src/components/NewOrderForm.tsx#L7-L7
updated: '2026-12-09'
---

# New Order Form: “Create order” (submit)

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Element:** `<form>` “Create order”
- **Event:** `submit`
- **Handler:** `(e) => { e.preventDefault(); submit(); }`
- **Runs:** `NewOrderForm.submit`

**Relationships**

- Part of: [NewOrderForm](../components/CMP-new-order-form.md), [Orders](../../business/modules/MOD-orders.md)
- Calls: [POST /api/orders](../../api/API-post-api-orders.md)

```mermaid
flowchart LR
  ACT_new_order_form_submit_create_order["New Order Form: “Create order” (submit)"]
  API_post_api_orders(["POST /api/orders"])
  ENT_order[("Order")]
  ACT_new_order_form_submit_create_order -->|calls| API_post_api_orders
  API_post_api_orders -->|writes| ENT_order
```

**Evidence**

- `frontend/src/components/NewOrderForm.tsx#L11-L11`
- `frontend/src/components/NewOrderForm.tsx#L7-L7`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **thread**: shows the user nothing when the API call fails (no error message or navigation in an error branch)
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L11-L11` exists
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L7-L7` exists
- ✅ **thread**: thread complete: New Order Form: “Create order” (submit) → POST /api/orders → Order
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
