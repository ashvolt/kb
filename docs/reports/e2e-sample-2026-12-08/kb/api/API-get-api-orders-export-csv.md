---
id: API-get-api-orders-export-csv
type: Endpoint
title: GET /api/orders/export/csv
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - express
attrs:
  auth:
    - requireRole("manager")
  framework: express
  method: GET
  path: /api/orders/export/csv
  rawPath: /api/orders/export/csv
  responses:
    - 200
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
updated: '2026-12-07'
---

# GET /api/orders/export/csv

## Summary
<!-- kbx:auto:summary -->
This endpoint allows managers to export orders as a CSV file. When accessed via a GET request to `/api/orders/export/csv`, it checks the user's role and, if the user is a manager, retrieves all orders and sends them as a CSV response. The response includes order IDs, customer emails, and totals.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/export/csv` | express | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`
- **Access check:** `requireRole("manager")`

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
- ✅ **code**: `backend/src/routes/orders.ts#L28-L31` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
