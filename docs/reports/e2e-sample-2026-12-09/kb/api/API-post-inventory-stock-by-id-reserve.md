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
  request:
    path:
      - sku
    query:
      - qty
  responses:
    - 200
edges:
  part_of:
    - MOD-inventory
evidence:
  code:
    - >-
      inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13
updated: '2026-12-09'
---

# POST /inventory/stock/:param/reserve

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **thread**: no screen or action in the scanned UI calls it (other clients, jobs, or unused?)
- ℹ️ **thread**: POST but no data write was found in the handler's code (another service, a queue, or a gap in discovery)
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockController.java#L12-L13` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
