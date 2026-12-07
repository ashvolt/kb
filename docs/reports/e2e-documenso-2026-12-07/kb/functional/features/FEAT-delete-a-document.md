---
id: FEAT-delete-a-document
type: Feature
title: Delete a document
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-documents
updated: '2026-12-07'
---

# Delete a document

## Summary
<!-- kbx:auto:summary -->
Permanently remove a document from the system.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [DELETE /api/documents/:param](../../api/API-delete-api-documents-by-id.md)
- Endpoint [DELETE /api/documents/:param/fields/:param](../../api/API-delete-api-documents-by-id-fields-by-id.md)
- Endpoint [DELETE /api/documents/:param/recipients/:param](../../api/API-delete-api-documents-by-id-recipients-by-id.md)

Evidence: `DELETE /api/documents/:param`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
