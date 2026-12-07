---
id: FEAT-manage-documents
type: Feature
title: Manage documents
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

# Manage documents

## Summary
<!-- kbx:auto:summary -->
Enables users to upload, delete, and filter documents.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Page [Documents Page](../../ux/pages/PAGE-documents.md)

Evidence: `import { uploadDocument } from "@documenso/features";`, `const [documents, setDocuments]: any[] = useState([]);`
<!-- /kbx:auto:inferred -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
