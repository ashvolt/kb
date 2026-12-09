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
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10
updated: '2026-12-09'
---

# GET /inventory/stock/:param

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **thread**: no screen or action in the scanned UI calls it (other clients, jobs, or unused?)
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L9-L10` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
