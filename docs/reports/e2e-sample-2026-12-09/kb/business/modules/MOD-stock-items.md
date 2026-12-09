---
id: MOD-stock-items
type: Module
title: Stock Items
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: stock-items
edges:
  part_of:
    - PRD-sample-app
updated: '2026-12-05'
---

# Stock Items

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Sample App](../products/PRD-sample-app.md)
- Used by: [StockItem](../../data/entities/ENT-stock-item.md)

```mermaid
flowchart LR
  MOD_stock_items{{"Stock Items"}}
  ENT_stock_item[("StockItem")]
  ENT_stock_item -.->|part of| MOD_stock_items
```

**Evidence**
<!-- /kbx:auto:details -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
