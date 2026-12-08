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
updated: '2026-12-07'
---

# StockItem

## Summary
<!-- kbx:auto:summary -->
The `StockItem` entity represents a product in inventory, tracking its SKU, the number of items currently on hand, and the number of items reserved. This entity is part of the Stock Items module and is used to manage inventory levels. The code does not include any validation, permissions, or side effects.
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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: This entity is part of the Stock Items module and is used to manage inventory levels.
- ✅ **code**: `inventory-java/src/main/java/com/acme/inventory/StockItem.java#L5-L11` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
