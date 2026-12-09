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
  part_of:
    - PAGE-orders
evidence:
  runtime:
    - form on /orders
updated: '2026-12-05'
---

# Orders: New order

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
