---
id: CMP-new-order-form
type: Component
title: NewOrderForm
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  calls:
    - API-post-api-orders
  implements:
    - FEAT-place-an-order-online
evidence:
  code:
    - frontend/src/components/NewOrderForm.tsx#L4-L16
    - frontend/src/components/NewOrderForm.tsx#L7-L7
updated: '2026-12-07'
---

# NewOrderForm

## Summary
<!-- kbx:auto:summary -->
NewOrderForm is a component used to create new orders. It collects a customer's email and submits an empty list of items, then calls the `/api/orders` endpoint to create the order. The form does not validate the input or check for any specific permissions before submitting the order.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Calls: [POST /api/orders](../../api/API-post-api-orders.md)
- Used by: [OrdersPage](CMP-orders-page.md)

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The summary states that NewOrderForm submits an empty list of items, which is shown in the code, but it also claims there is no validation or permission check, which is correct but goes beyond what was asked to check.
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L4-L16` exists
- ✅ **code**: `frontend/src/components/NewOrderForm.tsx#L7-L7` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
