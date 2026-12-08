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
updated: '2026-12-07'
---

# Order

## Summary
<!-- kbx:auto:summary -->
The Order entity stores information about customer orders, including the customer's email, items ordered, total amount, status, and creation date. It is used in various API endpoints for creating, retrieving, updating, and deleting orders, as well as exporting orders to CSV. The code indicates that the Order entity is managed using Mongoose and a predefined schema.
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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: updating is not shown in the relationships
- ✅ **code**: `backend/src/models/order.ts#L11-L11` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
