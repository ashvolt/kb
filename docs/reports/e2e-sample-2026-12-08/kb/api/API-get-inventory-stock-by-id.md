---
id: API-get-inventory-stock-by-id
type: Endpoint
title: 'GET /inventory/stock/:param'
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - spring
attrs:
  framework: spring
  handler: StockController.get
  method: GET
  path: '/inventory/stock/:param'
  rawPath: '/inventory/stock/{sku}'
  request:
    path:
      - sku
  responses:
    - 200
edges:
  implements:
    - FEAT-view-inventory-stock
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10
updated: '2026-12-07'
---

# GET /inventory/stock/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves stock information for a specific SKU. When a GET request is made to `/inventory/stock/{sku}`, it returns a `200` response with stock details. The `sku` is passed as a path parameter. Note that the handler currently returns `null`, indicating that the implementation is incomplete or not fully developed.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/inventory/stock/:param` | spring | `StockController.get` |

**Interface** (as the handler's code shows it)

- **Path parameters:** `sku`
- **Responses:** `200`

**Relationships**

- Part of: [Inventory](../business/modules/MOD-inventory.md)

**Evidence**

- `inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code returns null, not a 200 response with stock details.
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
