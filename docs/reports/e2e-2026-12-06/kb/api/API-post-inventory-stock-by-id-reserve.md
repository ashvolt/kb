---
id: API-post-inventory-stock-by-id-reserve
type: Endpoint
title: 'POST /inventory/stock/:param/reserve'
status: draft
confidence: 0.55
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
edges:
  implements:
    - FEAT-reserve-inventory
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13
updated: '2026-12-06'
---

# POST /inventory/stock/:param/reserve

## Summary
<!-- kbx:auto:summary -->
This endpoint allows reserving a specific quantity of stock for a given SKU. Users can make a POST request to `/inventory/stock/{sku}/reserve` with the SKU and the quantity to reserve. The method is part of the Inventory module and is handled by the `StockController.reserve` method. Note that the method signature does not include any validation or permission checks, which might be present in a more complete implementation.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/inventory/stock/:param/reserve` | spring | `StockController.reserve` |

**Relationships**

- Part of: [Inventory](../business/modules/MOD-inventory.md)

**Evidence**

- `inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: Users can make a POST request to `/inventory/stock/{sku}/reserve`
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
