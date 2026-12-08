---
id: API-post-inventory-stock-by-id-reserve
type: Endpoint
title: 'POST /inventory/stock/:param/reserve'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - spring
attrs:
  framework: spring
  handler: StockController.reserve
  method: POST
  path: '/inventory/stock/:param/reserve'
  rawPath: '/inventory/stock/{sku}/reserve'
  request:
    path:
      - sku
    query:
      - qty
  responses:
    - 200
edges:
  implements:
    - FEAT-reserve-inventory-stock
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13
updated: '2026-12-07'
---

# POST /inventory/stock/:param/reserve

## Summary
<!-- kbx:auto:summary -->
This endpoint allows reserving a specific quantity of stock for a given SKU. Users can make a POST request to `/inventory/stock/{sku}/reserve` with the SKU and quantity as parameters. The endpoint returns a 200 status code upon successful reservation. Note that the implementation does not include any validation or permission checks.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/inventory/stock/:param/reserve` | spring | `StockController.reserve` |

**Interface** (as the handler's code shows it)

- **Path parameters:** `sku`
- **Query parameters:** `qty`
- **Responses:** `200`

**Relationships**

- Part of: [Inventory](../business/modules/MOD-inventory.md)

**Evidence**

- `inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
