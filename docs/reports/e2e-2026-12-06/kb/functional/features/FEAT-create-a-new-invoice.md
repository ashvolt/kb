---
id: FEAT-create-a-new-invoice
type: Feature
title: Create a new invoice
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-billing
updated: '2026-12-06'
---

# Create a new invoice

## Summary
<!-- kbx:auto:summary -->
Generate a new invoice record
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /billing/invoices](../../api/API-post-billing-invoices.md)

Evidence: `POST /billing/invoices`, `ENT-invoice (Invoice)`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
