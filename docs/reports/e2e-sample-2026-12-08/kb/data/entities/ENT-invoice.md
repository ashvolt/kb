---
id: ENT-invoice
type: Entity
title: Invoice
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - data
  - sqlalchemy
attrs:
  fields:
    - name: id
      type: Integer
    - name: order_id
      type: String
    - name: amount
      type: Numeric
    - name: status
      type: String
  framework: sqlalchemy
edges:
  part_of:
    - MOD-billing
evidence:
  code:
    - billing-py/main.py#L10-L15
updated: '2026-12-07'
---

# Invoice

## Summary
<!-- kbx:auto:summary -->
The Invoice entity tracks billing information for orders. It includes fields for the invoice ID, order ID, amount, and status. Business analysts and developers use this entity to manage invoices through API endpoints. The code defines the Invoice class with these fields but does not include any validation or permission checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Integer` |
| order_id | `String` |
| amount | `Numeric` |
| status | `String` |

**Relationships**

- Part of: [Billing](../../business/modules/MOD-billing.md)
- Used by: [GET /billing/invoices/:param](../../api/API-get-billing-invoices-by-id.md), [POST /billing/invoices](../../api/API-post-billing-invoices.md)

**Evidence**

- `billing-py/main.py#L10-L15`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Business analysts and developers use this entity to manage invoices through API endpoints.
- ✅ **code**: `billing-py/main.py#L10-L15` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
