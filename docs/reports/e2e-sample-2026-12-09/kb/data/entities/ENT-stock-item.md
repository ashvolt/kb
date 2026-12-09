---
id: ENT-stock-item
type: Entity
title: StockItem
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - data
  - jpa
attrs:
  fields:
    - name: sku
      type: String
    - name: onHand
      type: int
    - name: reserved
      type: int
  framework: jpa
edges:
  part_of:
    - MOD-stock-items
evidence:
  code:
    - inventory-java/src/main/java/com/acme/inventory/StockItem.java#L5-L11
updated: '2026-12-09'
---

# StockItem

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| sku | `String` |
| onHand | `int` |
| reserved | `int` |

**Relationships**

- Part of: [Stock Items](../../business/modules/MOD-stock-items.md)

**Evidence**

- `inventory-java/src/main/java/com/acme/inventory/StockItem.java#L5-L11`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **thread**: no endpoint reads or writes it
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockItem.java#L5-L11` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
