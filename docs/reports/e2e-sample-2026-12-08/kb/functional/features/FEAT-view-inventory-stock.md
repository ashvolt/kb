---
id: FEAT-view-inventory-stock
type: Feature
title: View inventory stock
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-inventory
updated: '2026-12-07'
---

# View inventory stock

## Summary
<!-- kbx:auto:summary -->
Retrieve the current stock level of an item.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /inventory/stock/:param](../../api/API-get-inventory-stock-by-id.md)

Evidence: `GET /inventory/stock/:param`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=967ea470e42188e8 out=a4669b85f88e76ec -->
- **Actor:** User
- **Goal:** Check the stock level of a specific item
- **Preconditions:** none shown in the code
- **Trigger:** The user needs to verify the stock level of an item

**Main flow**

1. Enter the SKU of the item in the URL bar or API client
2. Send a GET request to the endpoint `/inventory/stock/{sku}`
3. Review the response to see the current stock level of the item

**Outcome:** The user receives a response with the stock level of the specified item, if the request is successful (HTTP 200 status code).

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
