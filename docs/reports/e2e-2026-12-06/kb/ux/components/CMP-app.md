---
id: CMP-app
type: Component
title: App
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-order-detail-page
    - CMP-orders-page
    - CMP-users-page
evidence:
  code:
    - frontend/src/App.tsx#L6-L16
updated: '2026-12-06'
---

# App

## Summary
<!-- kbx:auto:summary -->
The App component renders different pages based on the URL path. It displays the OrdersPage for `/orders`, the OrderDetailPage for `/orders/:id`, and the UsersPage for `/admin/users`. This setup allows users to navigate between order and user management pages.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [OrderDetailPage](CMP-order-detail-page.md), [OrdersPage](CMP-orders-page.md), [UsersPage](CMP-users-page.md)

```mermaid
flowchart LR
  CMP_app["App"]
  CMP_order_detail_page["OrderDetailPage"]
  API_delete_api_orders_by_id(["DELETE /api/orders/:param"])
  ENT_order[("Order")]
  API_get_api_orders_by_id(["GET /api/orders/:param"])
  CMP_orders_page["OrdersPage"]
  CMP_new_order_form["NewOrderForm"]
  API_post_api_orders(["POST /api/orders"])
  CMP_order_table["OrderTable"]
  API_get_api_orders(["GET /api/orders"])
  CMP_users_page["UsersPage"]
  API_get_api_users(["GET /api/users"])
  ENT_user[("User")]
  API_patch_api_users_by_id(["PATCH /api/users/:param"])
  CMP_app -->|renders| CMP_order_detail_page
  CMP_order_detail_page -->|calls| API_delete_api_orders_by_id
  API_delete_api_orders_by_id -->|writes| ENT_order
  CMP_order_detail_page -->|calls| API_get_api_orders_by_id
  API_get_api_orders_by_id -->|reads| ENT_order
  CMP_app -->|renders| CMP_orders_page
  CMP_orders_page -->|renders| CMP_new_order_form
  CMP_new_order_form -->|calls| API_post_api_orders
  CMP_orders_page -->|renders| CMP_order_table
  CMP_orders_page -->|calls| API_get_api_orders
  API_get_api_orders -->|reads| ENT_order
  CMP_app -->|renders| CMP_users_page
  CMP_users_page -->|calls| API_get_api_users
  API_get_api_users -->|reads| ENT_user
  CMP_users_page -->|calls| API_patch_api_users_by_id
  API_patch_api_users_by_id -->|writes| ENT_user
```

**Evidence**

- `frontend/src/App.tsx#L6-L16`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The App component does not display the UsersPage for /admin/users.
- ✅ **code**: `frontend/src/App.tsx#L6-L16` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
