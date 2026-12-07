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
edges:
  implements:
    - FEAT-view-inventory-stock
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10
updated: '2026-12-06'
---

# GET /inventory/stock/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves stock information for a specific SKU. When a GET request is made to `/inventory/stock/{sku}`, the `StockController.get` method is called with the SKU as a path variable. The method currently returns `null`, indicating that stock retrieval is not fully implemented.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/inventory/stock/:param` | spring | `StockController.get` |

**Relationships**

- Part of: [Inventory](../business/modules/MOD-inventory.md)

**Evidence**

- `inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: GET request is made to /inventory/stock/{sku}
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
