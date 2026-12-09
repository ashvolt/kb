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
  auth:
    - requireRole("manager")
  dataAccess:
    - entity: Order
      op: read
      call: Order.find
      ref: backend/src/routes/orders.ts#L29-L29
  framework: express
  handlerChain:
    - GET /export/csv
  method: GET
  path: /api/orders/export/csv
  rawPath: /api/orders/export/csv
  responses:
    - 200
edges:
  part_of:
    - MOD-orders
  reads:
    - ENT-order
evidence:
  code:
    - backend/src/routes/orders.ts#L28-L31
  runtime:
    - called by “Export CSV” on /orders
updated: '2026-12-09'
---

# GET /api/orders/export/csv

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/api/orders/export/csv` | express | inline |

**Interface** (as the handler's code shows it)

- **Responses:** `200`
- **Access check:** `requireRole("manager")`

**In the code**

- **Data:** reads Order via `Order.find`

**Relationships**

- Part of: [Orders](../business/modules/MOD-orders.md)
- Reads: [Order](../data/entities/ENT-order.md)
- Used by: [OrdersPage](../ux/components/CMP-orders-page.md), [Orders Page: “Export CSV” (click)](../ux/interactions/ACT-orders-page-click-export-csv.md)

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
- ✅ **corroboration**: found in code and observed in the running app
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
