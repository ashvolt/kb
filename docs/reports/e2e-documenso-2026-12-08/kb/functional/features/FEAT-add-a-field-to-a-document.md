---
id: FEAT-add-a-field-to-a-document
type: Feature
title: Add a field to a document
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

# Add a field to a document

## Summary
<!-- kbx:auto:summary -->
Add a new field to an existing document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents/:param/fields](../../api/API-post-api-documents-by-id-fields.md)

Evidence: `POST /api/documents/:param/fields`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=2d8011cceeb09b9b out=f63c81d807811121 -->
- **Actor:** User
- **Goal:** Add a new field to an existing document
- **Preconditions:** The user has a valid token and access to the document
- **Trigger:** The user decides to add a new field to a document

**Main flow**

1. The user navigates to the document they wish to modify
2. The user makes a POST request to the API endpoint `/api/documents/[id]/fields` with the document ID and field details in the request body
3. The API creates or updates the field within the document
4. The system returns a 201 status code indicating the field has been successfully added

**Outcome:** The new field is added to the document, and the user is notified of the successful addition

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
