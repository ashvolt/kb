---
id: API-get-api-orders-export-csv
type: Endpoint
title: GET /api/orders/export/csv
status: draft
confidence: 0.8
origin: discovery.static
tags:
  - api
  - express
attrs:
  framework: express
  method: GET
  path: /api/orders/export/csv
  rawPath: /api/orders/export/csv
edges:
  implements:
    - FEAT-export-orders-to-csv
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L28-L31
  runtime:
    - called by “Export CSV” on /orders
updated: '2026-12-06'
---

# GET /api/orders/export/csv

## Summary
<!-- kbx:auto:summary -->
This endpoint allows managers to export orders as a CSV file. When accessed via a GET request to `/api/orders/export/csv`, it reads all order data and returns it in a CSV format, listing each order's ID, customer email, and total. The endpoint requires the user to have the "manager" role for access.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/export/csv` | express | inline |

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Reads: [Order](../data/entities/ENT-order.md)

```mermaid
flowchart LR
  API_get_api_orders_export_csv(["GET /api/orders/export/csv"])
  ENT_order[("Order")]
  API_get_api_orders_export_csv -->|reads| ENT_order
```

**Evidence**

- `backend/src/routes/orders.ts#L28-L31`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Reads: Order data is read, but 'Order' is not a defined entity in the summary.
- ✅ **code**: `backend/src/routes/orders.ts#L28-L31` exists
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
