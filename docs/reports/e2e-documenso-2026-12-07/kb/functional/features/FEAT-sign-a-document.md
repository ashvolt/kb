---
id: FEAT-sign-a-document
type: Feature
title: Sign a document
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

# Sign a document

## Summary
<!-- kbx:auto:summary -->
Mark a document as signed.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents/:param/sign](../../api/API-post-api-documents-by-id-sign.md)
- Component [SignPage](../../ux/components/CMP-sign-page.md)
- Page [Sign Page](../../ux/pages/PAGE-documents-detail-sign.md)

Evidence: `POST /api/documents/:param/sign`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
