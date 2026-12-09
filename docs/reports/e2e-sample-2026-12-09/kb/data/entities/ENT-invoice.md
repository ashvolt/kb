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
updated: '2026-12-05'
---

# Invoice

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
- ✅ **code**: `billing-py/main.py#L10-L15` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
