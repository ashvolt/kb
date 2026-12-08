---
id: FEAT-get-a-document-by-id
type: Feature
title: Get a document by ID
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

# Get a document by ID

## Summary
<!-- kbx:auto:summary -->
Retrieve a specific document by its ID.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/documents/:param](../../api/API-get-api-documents-by-id.md)

Evidence: `GET /api/documents/:param`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=f693e57e7ce21e8d out=c5ae3f804dc1e1c7 -->
- **Actor:** User
- **Goal:** Retrieve a specific document by its ID
- **Preconditions:** The user is authenticated; The document ID is known
- **Trigger:** The user needs to access a specific document

**Main flow**

1. Enter the document ID in the URL
2. Send a GET request to the API endpoint `/api/documents/[id]`
3. If the document exists and the user is authenticated, the API returns the document details with a 200 status code
4. If the document ID is invalid or the user is not authenticated, the API returns an appropriate error message with a 400, 401, or 404 status code

**Outcome:** The user receives the document details or an error message based on the API response

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
