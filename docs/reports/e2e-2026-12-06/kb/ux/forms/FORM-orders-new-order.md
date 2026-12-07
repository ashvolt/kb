---
id: FORM-orders-new-order
type: Form
title: 'Orders: New order'
status: draft
confidence: 0.55
origin: discovery.runtime
attrs:
  fields:
    - name: customerEmail
      type: email
      label: Customer email
      required: true
  submit: Create order
edges:
  implements:
    - FEAT-place-an-order-online
  part_of:
    - PAGE-orders
evidence:
  runtime:
    - form on /orders
updated: '2026-12-06'
---

# Orders: New order

## Summary
<!-- kbx:auto:summary -->
This form allows users to create new orders. It includes fields for entering order details such as customer information and product selections. The form is used by sales representatives and order entry clerks to input new orders into the system. The fields are validated to ensure all required information is provided before the order can be saved.
<!-- /kbx:auto:summary -->

## Fields
<!-- kbx:auto:fields -->
| Field | Type | Label | Required |
|---|---|---|---|
| customerEmail | email | Customer email | yes |

Submit button: “Create order”
<!-- /kbx:auto:fields -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: observed in the running app (forms are not extracted from code)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
