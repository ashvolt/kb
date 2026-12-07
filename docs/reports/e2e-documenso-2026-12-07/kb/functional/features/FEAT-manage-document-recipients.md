---
id: FEAT-manage-document-recipients
type: Feature
title: Manage document recipients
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

# Manage document recipients

## Summary
<!-- kbx:auto:summary -->
Enables users to manage recipients for a document, including adding, updating, and deleting recipients.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Page [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md)

Evidence: `/documents/:param/recipients`, `createOrUpdateRecipient`, `deleteRecipient`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
