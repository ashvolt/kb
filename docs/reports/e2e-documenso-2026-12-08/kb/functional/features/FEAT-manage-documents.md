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

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=9e30afebcfc42612 out=6adb3bc35bbfab8c -->
- **Actor:** User
- **Goal:** Manage documents by uploading, deleting, and filtering them
- **Preconditions:** none shown in the code
- **Trigger:** The user navigates to the Documents Page

**Main flow**

1. The user sees a list of documents with options to filter by status and creation date
2. The user selects a document to delete from the list and clicks the 'Delete' button
3. The user uses the select box to change the filter criteria and updates the document list accordingly

**Outcome:** The user successfully manages documents by uploading, deleting, and filtering them on the Documents Page

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
