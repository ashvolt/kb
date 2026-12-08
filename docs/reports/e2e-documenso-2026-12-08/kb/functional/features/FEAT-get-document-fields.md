---
id: FEAT-get-document-fields
type: Feature
title: Get document fields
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

# Get document fields

## Summary
<!-- kbx:auto:summary -->
Retrieve all fields associated with a specific document.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /api/documents/:param/fields](../../api/API-get-api-documents-by-id-fields.md)

Evidence: `GET /api/documents/:param/fields`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=361d74a2698ee2d7 out=5b65eeffb803432f -->
- **Actor:** User
- **Goal:** Retrieve all fields associated with a specific document
- **Preconditions:** The user has access to the document
- **Trigger:** The user needs to view the fields of a document

**Main flow**

1. The user sends a GET request to the API endpoint /api/documents/[id]/fields
2. The API endpoint requires the documentId as a parameter
3. The API performs validation to ensure the documentId is present and the user has access
4. If the validation passes, the API returns a 200 OK response with the fields and their recipients
5. If the validation fails, the API returns a 400 Bad Request response

**Alternative and error flows**

- If the user does not have access to the document, the API returns a 400 Bad Request response

**Outcome:** The user receives a list of fields associated with the specific document

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
