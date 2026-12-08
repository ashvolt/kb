---
id: FEAT-create-a-new-document
type: Feature
title: Create a new document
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

# Create a new document

## Summary
<!-- kbx:auto:summary -->
Add a new document to the system.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [POST /api/documents](../../api/API-post-api-documents.md)

Evidence: `POST /api/documents`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=c4a2f6993714af47 out=2e01d2c36eb6ac33 -->
- **Actor:** User
- **Goal:** Create a new document in the system
- **Preconditions:** The user is authenticated; The user is subscribed
- **Trigger:** The user wants to add a new document

**Main flow**

1. The user navigates to the document upload page
2. The user selects a file to upload
3. The user clicks the 'Upload' button
4. The system sends a POST request to /api/documents with the selected file
5. The system checks if the user is authenticated and subscribed
6. If the user is authenticated and subscribed, the system creates a new document and returns a 201 status code
7. The system writes the new document to the database

**Outcome:** A new document is successfully created and stored in the system

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
