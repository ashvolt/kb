---
id: ENT-order
type: Entity
title: Order
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - data
  - mongoose
attrs:
  fields:
    - name: customerEmail
      type: String
    - name: items
      type: array
    - name: total
      type: Number
    - name: status
      type: String
    - name: createdAt
      type: Date
  framework: mongoose
edges:
  part_of:
    - MOD-orders
evidence:
  code:
    - backend/src/models/order.ts#L11-L11
updated: '2026-12-05'
---

# Order

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| customerEmail | `String` |
| items | `array` |
| total | `Number` |
| status | `String` |
| createdAt | `Date` |

**Relationships**

- Part of: [Orders](../../business/modules/MOD-orders.md)
- Used by: [GET /api/orders](../../api/API-get-api-orders.md), [GET /api/orders/:param](../../api/API-get-api-orders-by-id.md), [POST /api/orders](../../api/API-post-api-orders.md), [DELETE /api/orders/:param](../../api/API-delete-api-orders-by-id.md), [GET /api/orders/export/csv](../../api/API-get-api-orders-export-csv.md)

**Evidence**

- `backend/src/models/order.ts#L11-L11`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `backend/src/models/order.ts#L11-L11` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
